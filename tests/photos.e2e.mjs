// End-to-end check of profile photos: drawn avatars, sending a photo, the team's queue,
// reports, taking a photo down. The pages talk to the real Worker
// (cloudflare/photos-worker.js), run here with a stand-in for R2; the emulators' sign-in
// tokens are not signed, so only the check of signatures is replaced.
// Run from tests/: npm run test:photos
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { serve } from "./serve.cjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const HERE = path.dirname(fileURLToPath(import.meta.url));
// The site is the folder above tests/; SITE=... overrides it.
const SITE = path.resolve(process.env.SITE || path.join(HERE, ".."));
const FB = path.join(HERE, "node_modules/firebase");
// The pages load Firebase from gstatic.com; the tests serve the same files from
// node_modules, so both must be the same version (the files import each other
// by versioned URLs).
const SDK_VERSION = (fs.readFileSync(path.join(SITE, "js/community.js"), "utf8").match(/firebasejs\/([\d.]+)\//) || [])[1];
const FB_VERSION = JSON.parse(fs.readFileSync(path.join(FB, "package.json"), "utf8")).version;
if (SDK_VERSION !== FB_VERSION) {
  console.error(`The site loads Firebase ${SDK_VERSION} (js/community.js), but tests/ has ${FB_VERSION} installed: make them the same.`);
  process.exit(1);
}
const SHOTS = path.join(HERE, "shots");
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 8778;
const BASE = `http://127.0.0.1:${PORT}/`;
const PROJECT = "demo-jojo";

// A copy of the site whose CSP also lets the pages reach the local emulators.
const SERVED = path.join(os.tmpdir(), "jojoing-test-photos");
fs.rmSync(SERVED, { recursive: true, force: true });
fs.cpSync(SITE, SERVED, { recursive: true, filter: (f) => !/[\\/](\.git|node_modules)([\\/]|$)/.test(f) && path.resolve(f) !== HERE });
for (const f of fs.readdirSync(SERVED).filter((n) => n.endsWith(".html"))) {
  const file = path.join(SERVED, f);
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:8080 http://127.0.0.1:9099"));
}
const server = await serve(SERVED, PORT);
await new Promise((r) => setTimeout(r, 800));

let passed = 0, failed = 0;
const recent = [];
async function check(name, fn) {
  recent.length = 0;
  try { await fn(); passed++; console.log("ok   " + name); }
  catch (e) { failed++; if (globalThis.dumpPage) try { console.log("     dump: " + (await globalThis.dumpPage.evaluate(() => (document.querySelector("#thread .c-composer") || {}).outerHTML + " | modal=" + !!document.querySelector(".modal:not([hidden])") + " | list=" + (document.querySelector("#thread .c-list") || {}).innerHTML)).slice(0, 1500)); } catch (x) {} console.log(recent.splice(0).map((l) => "     | " + l).join("\n")); console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 14).join("\n     ")); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

/* ---- The Worker ---- */
const store = new Map();
let workerDown = false;
const PHOTOS = {
  async put(k, v) { store.set(k, new Uint8Array(v)); },
  async get(k) { const v = store.get(k); return v ? { body: v, arrayBuffer: async () => v.slice().buffer } : null; },
  async head(k) { return store.has(k) ? {} : null; },
  async delete(ks) { [].concat(ks).forEach((k) => store.delete(k)); },
  async list({ prefix }) { return { objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; }
};
const paused = new Map();
globalThis.caches = { default: { match: async (r) => paused.get(r.url), put: async (r, v) => { paused.set(r.url, v); } } };
globalThis.readerStandIn = (request) => {
  const claims = JSON.parse(Buffer.from((request.headers.get("authorization") || ".").split(".")[1] || "", "base64url").toString() || "{}");
  if (!claims.user_id) return null;
  return { uid: claims.user_id, verified: claims.email_verified === true, ask: (p) => getDoc(p).then((d) => d || null) };
};
const workerSource = fs.readFileSync(path.join(SITE, "cloudflare/photos-worker.js"), "utf8")
  .replace("async function reader(request) {", "const reader = async (request) => globalThis.readerStandIn(request);\nasync function signedReader(request) {");
const worker = (await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"))).default;
async function toWorker(route) {
  if (workerDown) return route.fulfill({ status: 502, contentType: "application/json", body: '{"error":"down"}' });
  const r = route.request(), headers = await r.allHeaders();
  const keep = Object.fromEntries(["authorization", "content-type"].filter((h) => headers[h]).map((h) => [h, headers[h]]));
  const body = r.method() === "POST" ? r.postDataBuffer() : undefined;
  const res = await worker.fetch(new Request("https://jojoing.com" + new URL(r.url()).pathname, { method: r.method(), headers: { ...keep, origin: "https://jojoing.com" }, body }), { PHOTOS });
  await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
}

const config = fs.readFileSync(path.join(SITE, "js/config.js"), "utf8")
  .replace(/firebase: \{[\s\S]*?\n  \}/, `firebase: { apiKey: "demo-key", authDomain: "${PROJECT}.firebaseapp.com", projectId: "${PROJECT}", appId: "1:1:web:1", emulator: true }`);

const browser = await chromium.launch();
const consoleErrors = [];
async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "ru-RU", ...opts });
  await ctx.route(/\/js\/config\.js(\?.*)?$/, (r) => r.fulfill({ contentType: "text/javascript", body: config }));
  await ctx.route(`https://www.gstatic.com/firebasejs/${SDK_VERSION}/*`, (r) => {
    const file = path.join(FB, new URL(r.request().url()).pathname.split("/").pop());
    r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(file) });
  });
  await ctx.route(/\/api\/photos/, toWorker);
  await ctx.route(/googleusercontent\.com/, (r) => r.abort());
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  // The "wrong password" check makes the auth emulator answer 400 on purpose
  // (INVALID_LOGIN_CREDENTIALS) and Chrome logs it; that one is expected.
  const expected400 = (m) => /status of 400/.test(m.text()) && /accounts:signInWithPassword/.test((m.location() || {}).url || "");
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED/.test(m.text()) && !expected400(m)) consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "warning" || m.type() === "error") recent.push(m.type() + ": " + m.text().slice(0, 300)); });
  page.on("response", (r) => { if (r.status() >= 400 && !/fonts/.test(r.url())) recent.push("http " + r.status() + " " + r.url().slice(0, 160)); });
  return page;
}

async function oobLink(email, type) {
  const res = await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/oobCodes`);
  const { oobCodes } = await res.json();
  const code = oobCodes.filter((c) => c.email === email && c.requestType === type).pop();
  return code && code.oobLink;
}
async function verifyEmail(email) {
  const link = await oobLink(email, "VERIFY_EMAIL");
  assert(link, "no verification email for " + email);
  await fetch(link.replace("&continueUrl", "&x"));
}
async function uidOf(name) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/users`, { headers: { Authorization: "Bearer owner" } });
  const { documents = [] } = await res.json();
  const doc = documents.find((d) => d.fields.name.stringValue === name);
  return doc && doc.name.split("/").pop();
}
async function makeAdmin(uid) {
  await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/admins/${uid}`, {
    method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields: {} })
  });
}
async function getDoc(p) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/${p}`, { headers: { Authorization: "Bearer owner" } });
  return res.ok ? (await res.json()).fields : null;
}
async function listDocs(coll) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/${coll}`, { headers: { Authorization: "Bearer owner" } });
  const plain = (v) => (v.arrayValue ? (v.arrayValue.values || []).map(plain) : Object.values(v)[0]);
  return ((await res.json()).documents || []).map((d) => ({ id: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, plain(v)])) }));
}
async function listComments() {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/comments`, { headers: { Authorization: "Bearer owner" } });
  return ((await res.json()).documents || []).map((d) => ({ id: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, Object.values(v)[0]])) }));
}

async function signUp(page, name, email, password) {
  await page.click("[data-account] [data-act=signin]");
  await page.click(".modal [data-go=signup]");
  await page.fill("#f-name", name);
  await page.fill("#f-email", email);
  await page.fill("#f-password", password);
  await page.check(".modal input[name=agree]");
  await page.click(".modal [type=submit]");
  await page.waitForSelector(".modal h2:text-matches('Подтвердите|Confirm')");
}

const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png` });

// Writes a document the way the console would (rules off): plain values only.
function value(v) {
  if (v === null) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, value(x)])) } };
}
async function put(p, data) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/${p}`, {
    method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: value(data).mapValue.fields })
  });
  assert(res.ok, "put " + p + ": " + res.status);
}
async function until(fn, what, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await new Promise((r) => setTimeout(r, 250)); }
  throw new Error("timed out: " + what);
}
async function comment(page, text) {
  await page.fill("#thread .c-composer textarea", text);
  await page.click("#thread .c-composer [type=submit]");
  await page.waitForSelector(`#thread .c-list .c-text:text('${text}')`);
}

async function enter(name, email) {
  const page = await newPage();
  await page.goto(BASE + "about.html");
  await page.waitForSelector("[data-account] [data-act=signin]", { timeout: 20000 });
  await signUp(page, name, email, "secret123");
  await verifyEmail(email);
  // the page may notice the confirmation by itself and close the dialog first
  await page.locator(".modal [type=submit]").click({ timeout: 3000 }).catch(() => {});
  await page.waitForSelector(".modal", { state: "hidden" });
  await until(async () => !!(await uidOf(name)), name + "'s profile");
  return { page, uid: await uidOf(name) };
}
const openProfile = async (page) => { await page.click("[data-account] .account-btn"); await page.waitForSelector(".modal .avatars"); };
const closeModal = async (page) => { await page.click(".modal-close"); await page.waitForSelector(".modal", { state: "hidden" }); };
// the one-minute pause between photos is checked by the rules' and the Worker's own tests
const rest = async (uid) => {
  paused.clear();
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/photos/${uid}?updateMask.fieldPaths=at`, {
    method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { at: value(new Date(Date.now() - 2 * 60e3)) } })
  });
  assert(res.ok, "rest " + res.status);
};
// a photo with EXIF (a made-up place) in front of a real JPEG, drawn by the browser
async function jpegFile(page, w, h, color) {
  const data = await page.evaluate(([w, h, color]) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"); g.fillStyle = color; g.fillRect(0, 0, w, h);
    g.fillStyle = "#f6d7b8"; g.beginPath(); g.arc(w / 2, h * 0.42, Math.min(w, h) * 0.24, 0, 7); g.fill();
    g.fillStyle = "#3a2a4a"; g.fillRect(w * 0.25, h * 0.7, w * 0.5, h * 0.3);
    return c.toDataURL("image/jpeg").split(",")[1];
  }, [w, h, color]);
  const raw = Buffer.from(data, "base64"), exif = Buffer.from("Exif\0\0GPS 32.08,34.78");
  return Buffer.concat([raw.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif, raw.subarray(2)]);
}
async function choose(page, buffer, name = "me.jpg", mimeType = "image/jpeg") {
  await page.setInputFiles(".modal [data-photo-file]", { name, mimeType, buffer });
}
const field = (d, k) => Object.values(d[k])[0];

try {
  const { page: owner, uid: ownerUid } = await enter("Хозяин", "owner@example.com");
  await put("admins/" + ownerUid, { role: "owner" });
  const { page: vera, uid: veraUid } = await enter("Вера", "vera@example.com");
  const { page: boris } = await enter("Борис", "boris@example.com");

  await vera.waitForSelector("#thread .c-composer textarea");
  await comment(vera, "Привет от Веры");

  await check("a drawn face is picked and shown by the name", async () => {
    await openProfile(vera);
    assert(await vera.locator(".modal .avatar-pick").count() === 16, "16 drawn avatars");
    await vera.locator('.modal input[value="face-fox"]').check({ force: true });
    await vera.click(".modal [type=submit]");
    await vera.waitForSelector(".modal [data-note]:text('Сохранено')");
    await vera.waitForSelector('#thread .c-list img.avatar[src="images/avatars/fox.svg"]');
    assert(field(await getDoc("users/" + veraUid), "avatar") === "face-fox", "saved");
  });

  await check("a file that is not a picture is refused", async () => {
    await choose(vera, Buffer.from("hello"), "x.png", "image/png");
    await vera.waitForSelector(".modal [data-error]:text('Не получилось прочитать картинку')");
    await choose(vera, await jpegFile(vera, 60, 60, "#456"));
    await vera.waitForSelector(".modal [data-error]:text('слишком маленькая')");
  });

  await check("the photo is previewed, sent and waits", async () => {
    await vera.fill("#f-name", "Вера Л");
    await choose(vera, await jpegFile(vera, 1200, 1600, "#4f7f9f"));
    await vera.waitForSelector(".modal .photo-draft img");
    assert(await vera.inputValue("#f-name") === "Вера Л", "the typed name stays");
    await shot(vera, "photo-01-preview");
    await vera.click('.modal [data-act="photoSend"]');
    await vera.waitForSelector(".modal [data-photo-says=wait]");
    const d = await getDoc("photos/" + veraUid);
    assert(field(d, "status") === "wait", "waits in the database");
    const [key, file] = [...store][0];
    assert(store.size === 1 && key === `wait/${veraUid}/${field(d, "id")}.jpg`, key);
    assert(!Buffer.from(file).includes("GPS") && file.length < 60000, "small and without the place: " + file.length);
    assert(field(await getDoc("users/" + veraUid), "avatar") === "face-fox", "the avatar has not changed");
    await shot(vera, "photo-02-waiting");
    await closeModal(vera);
  });

  await check("a photo cannot be put on without a moderator", async () => {
    const d = await getDoc("photos/" + veraUid);
    const res = await vera.evaluate((u) => fetch(u).then((r) => r.status), `/api/photos/${veraUid}/${field(d, "id")}.jpg`);
    assert(res === 404, "public address: " + res);
  });

  await check("readers do not see the queue", async () => {
    await boris.goto(BASE + "add.html#photos");
    await boris.waitForSelector("[data-account] .account-btn");
    await boris.waitForTimeout(800);
    assert(!(await boris.isVisible("#photos")), "queue hidden");
  });

  await check("a moderator does not accept it, the reader sees why", async () => {
    await owner.goto(BASE + "add.html#photos");
    await owner.waitForSelector("#photos .photo-item img.photo-big");
    await owner.waitForSelector("#photos .user-name:text('Вера')");
    await owner.locator("#photos").scrollIntoViewIfNeeded();
    await shot(owner, "photo-03-queue");
    await owner.click("#photos [data-photo-act=ask]");
    await owner.selectOption("#photos select", "rights");
    await owner.click("#photos form [type=submit]");
    await owner.waitForSelector("#photos :text('Новых фото нет')");
    assert(store.size === 0, "the file is deleted");
    // told at once on a page with live updates (the toast goes after a few seconds, its text stays)
    await vera.waitForSelector(".toast:text('чужая картинка без разрешения')", { state: "attached" });
    await openProfile(vera);
    await vera.waitForSelector(".modal [data-photo-says=no]");
  });

  await check("sent again and approved: the photo is in the profile and by the comment", async () => {
    await rest(veraUid);
    await vera.reload();
    await openProfile(vera);
    const buffer = await jpegFile(vera, 900, 700, "#7f5f9f");
    // news from the server draws the dialog again while the reader is still looking for the file
    const [chooser] = await Promise.all([vera.waitForEvent("filechooser"), vera.click(".modal .photo-pick")]);
    await vera.evaluate(() => document.querySelector(".modal .photo-pick").setAttribute("data-old", ""));
    await rest(veraUid);
    await vera.waitForSelector(".modal .photo-pick:not([data-old])");
    await chooser.setFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer });
    await vera.click('.modal [data-act="photoSend"]');
    await vera.waitForSelector(".modal [data-photo-says=wait]");
    await owner.reload();
    await owner.waitForSelector("#photos .photo-item img.photo-big");
    await owner.click("#photos [data-photo-act=approve]");
    await owner.waitForSelector("#photos :text('Новых фото нет')");
    const u = await getDoc("users/" + veraUid);
    assert(field(u, "avatar") === "photo" && field(u, "photoURL").startsWith(`/api/photos/${veraUid}/`), "profile");
    await boris.goto(BASE + "about.html");
    const sel = "#thread .c-list img.avatar[src^='/api/photos/']";
    // it loads only when near the screen, and the list may be drawn again meanwhile
    await boris.waitForFunction((q) => { const i = document.querySelector(q); if (i) i.scrollIntoView(); return i && i.naturalWidth === 320; }, sel);
    await vera.reload();
    await vera.waitForSelector(".account-btn img[src^='/api/photos/']");
  });

  await check("a sign can be put on and the photo taken again without a new check", async () => {
    await openProfile(vera);
    await vera.locator('.modal input[value="sigil-2"]').check({ force: true });
    await vera.click(".modal [type=submit]");
    await until(async () => field(await getDoc("users/" + veraUid), "avatar") === "sigil-2", "sign");
    await vera.waitForSelector(".modal [data-note]:text('Сохранено')"); // the dialog is drawn again once it is saved, and would drop a new choice
    await vera.locator('.modal input[value="own"]').check({ force: true });
    await vera.click(".modal [type=submit]");
    await until(async () => field(await getDoc("users/" + veraUid), "avatar") === "photo", "photo");
    await vera.waitForSelector(".modal [data-note]:text('Сохранено')");
    await closeModal(vera);
  });

  await check("a reader reports the photo on the profile page", async () => {
    await boris.goto(BASE + "profile.html#" + veraUid);
    await boris.click("[data-act=photoReport]");
    await boris.click(".modal [type=submit]");
    await boris.waitForSelector(".modal [data-error]:text('Выберите причину')");
    await boris.check('.modal input[value="person"]');
    await boris.fill("#f-note", "Это не Вера");
    await shot(boris, "photo-04-report");
    await boris.click(".modal [type=submit]");
    await boris.waitForSelector(".photo-reported");
    assert((await listDocs("photoReports")).length === 1, "report saved");
  });

  await check("the team sees the report and takes the photo down everywhere", async () => {
    await owner.reload();
    const item = owner.locator("#reports .photo-item");
    await item.waitFor();
    assert(/другой человек/.test(await item.innerText()) && /Это не Вера/.test(await item.innerText()), await item.innerText());
    await item.scrollIntoViewIfNeeded();
    await shot(owner, "photo-05-reports");
    await item.locator("[data-act=photoDown]").click();
    await owner.check('.modal input[value="person"]');
    await owner.click(".modal [type=submit]");
    await owner.waitForSelector(".toast:text('Фото убрано')");
    await until(async () => (await listComments()).filter((c) => c.uid === veraUid).every((c) => /^sigil-/.test(c.avatar)), "comments");
    const u = await getDoc("users/" + veraUid);
    assert(/^sigil-/.test(field(u, "avatar")) && field(u, "photoURL") === null, "profile");
    assert(store.size === 0 && !(await listDocs("photoReports")).length, "file and report gone");
    await vera.waitForSelector(".toast:text('Модератор убрал ваше фото')", { state: "attached" });
  });

  await check("the reader takes back a waiting photo", async () => {
    await rest(veraUid);
    await vera.reload();
    await openProfile(vera);
    await choose(vera, await jpegFile(vera, 500, 500, "#3f7f5f"));
    await vera.click('.modal [data-act="photoSend"]');
    await vera.click('.modal [data-act="photoWithdraw"]');
    await vera.waitForSelector(".modal [data-note]:text('отозвано')");
    assert(store.size === 0 && field(await getDoc("photos/" + veraUid), "status") === "none", "gone");
  });

  await check("a Google photo taken down cannot be put on again", async () => {
    const url = "https://lh3.googleusercontent.com/a/face";
    const boUid = await uidOf("Борис");
    const u = await getDoc("users/" + boUid);
    await put("users/" + boUid, { name: "Борис", avatar: "photo", photoURL: url, createdAt: new Date(field(u, "createdAt")) });
    await owner.goto(BASE + "profile.html#" + boUid);
    await owner.click("[data-act=photoDown]");
    await owner.check('.modal input[value="indecent"]');
    await owner.click(".modal [type=submit]");
    await owner.waitForSelector(".toast:text('Фото убрано')");
    assert(field(await getDoc("photos/" + boUid), "googleOff") === true, "marked");
    await owner.waitForSelector(".profile-head svg.avatar");
  });

  await check("the account goes with the photo, or not at all", async () => {
    await rest(veraUid);
    await vera.reload();
    await openProfile(vera);
    await choose(vera, await jpegFile(vera, 500, 500, "#9f5f3f"));
    await vera.click('.modal [data-act="photoSend"]');
    await vera.waitForSelector(".modal [data-photo-says=wait]");
    await until(async () => Date.now() - Date.parse(field(await getDoc("users/" + veraUid), "lastCommentAt")) > 17e3, "pace", 20000);
    await vera.click(".modal [data-go=delete]");
    workerDown = true;
    await vera.fill("#f-password", "secret123");
    await vera.click(".modal [type=submit]");
    await vera.waitForSelector(".modal [data-error]:text('Не удалось удалить ваше фото')");
    assert(await getDoc("users/" + veraUid), "the account is whole");
    workerDown = false;
    await vera.fill("#f-password", "secret123");
    await vera.click(".modal [type=submit]");
    await vera.waitForSelector("[data-account] [data-act=signin]", { timeout: 20000 });
    assert(store.size === 0 && !(await getDoc("photos/" + veraUid)) && !(await getDoc("users/" + veraUid)), "all gone");
  });

  await check("phone, Hebrew: the dialog fits", async () => {
    const { page } = await enter("Дана", "dana@example.com");
    await page.setViewportSize({ width: 360, height: 760 });
    await page.goto(BASE + "about.html?lang=he");
    await page.waitForSelector("html[dir=rtl]");
    await page.waitForSelector("[data-account] .account-btn");
    await openProfile(page);
    await choose(page, await jpegFile(page, 800, 800, "#4f7f9f"));
    await page.waitForSelector(".modal .photo-draft img");
    await page.locator(".modal .own-photo").scrollIntoViewIfNeeded();
    await shot(page, "photo-06-phone-he");
    const wide = await page.evaluate(() => { const m = document.querySelector(".modal"); return m.scrollWidth - m.clientWidth; });
    assert(wide <= 0, "sideways scroll " + wide);
  });
} catch (e) {
  failed++;
  console.log("FAIL the run stopped: " + (e.stack || e));
}

// refusals on purpose: the Worker down, a photo not yet public
const real = consoleErrors.filter((e) => !/status of (404|502)|googleusercontent/.test(e));
if (real.length) { failed++; console.log("FAIL console errors:\n  " + [...new Set(real)].join("\n  ")); }
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
