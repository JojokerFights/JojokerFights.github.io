// End-to-end check of recorded voices: voice messages and stories read by their authors.
// The browser's microphone is a made-up one that beeps. The pages talk to the real Worker
// (cloudflare/voice-worker.js), run here with a stand-in for R2; the emulators' sign-in
// tokens are not signed, so only the check of signatures is replaced. Firestore is asked
// with the reader's own token, so its rules decide here as on the live site.
// Run from tests/: npm run test:voice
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
const PORT = 8779;
const BASE = `http://127.0.0.1:${PORT}/`;
const PROJECT = "demo-jojo";

// A copy of the site whose CSP also lets the pages reach the local emulators.
const SERVED = path.join(os.tmpdir(), "jojoing-test-voice");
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
const VOICE = {
  async put(k, v, o = {}) { store.set(k, { bytes: new Uint8Array(await new Response(v).arrayBuffer()), meta: o.httpMetadata }); },
  async get(k, o = {}) {
    const x = store.get(k);
    if (!x) return null;
    let r = o.range;
    if (r instanceof Headers) {
      const m = /^bytes=(\d+)-(\d*)$/.exec(r.get("range") || "");
      r = m ? { offset: +m[1], length: Math.min(x.bytes.length - 1, m[2] === "" ? Infinity : +m[2]) - m[1] + 1 } : undefined;
    }
    const part = r ? x.bytes.slice(r.offset, r.offset + r.length) : x.bytes;
    return { size: x.bytes.length, range: r, httpMetadata: x.meta, body: new Response(part).body, arrayBuffer: async () => part.slice().buffer };
  },
  async head(k) { return store.has(k) ? {} : null; },
  async delete(ks) { [].concat(ks).forEach((k) => store.delete(k)); },
  async list({ prefix }) { return { objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; }
};
const paused = new Map();
globalThis.caches = { default: { match: async (r) => paused.get(r.url), put: async (r, v) => { paused.set(r.url, v); } } };
globalThis.readerStandIn = (request) => {
  const claims = JSON.parse(Buffer.from((request.headers.get("authorization") || ".").split(".")[1] || "", "base64url").toString() || "{}");
  if (!claims.user_id) return null;
  return { uid: claims.user_id, verified: claims.email_verified === true, ask: async (p) => {
    const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/${p}`, { headers: { Authorization: request.headers.get("authorization") } });
    if (res.status === 404) return null;
    if (res.status === 403) throw Object.assign(new Error("403"), { refused: true });
    return (await res.json()).fields || {};
  } };
};
const workerSource = fs.readFileSync(path.join(SITE, "cloudflare/voice-worker.js"), "utf8")
  .replace("async function reader(request) {", "const reader = async (request) => globalThis.readerStandIn(request);\nasync function signedReader(request) {");
const worker = (await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"))).default;
async function toWorker(route) {
  if (workerDown) return route.fulfill({ status: 502, contentType: "application/json", body: '{"error":"down"}' });
  const r = route.request(), headers = await r.allHeaders();
  const keep = Object.fromEntries(["authorization", "content-type", "content-length", "range"].filter((h) => headers[h]).map((h) => [h, headers[h]]));
  const body = r.method() === "POST" ? r.postDataBuffer() : undefined;
  if (body) keep["content-length"] = String(body.length); // Playwright does not name it for a Blob
  const res = await worker.fetch(new Request("https://jojoing.com" + new URL(r.url()).pathname, { method: r.method(), headers: { ...keep, origin: "https://jojoing.com" }, body }), { VOICE });
  await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
}

const config = fs.readFileSync(path.join(SITE, "js/config.js"), "utf8")
  .replace(/firebase: \{[\s\S]*?\n  \}/, `firebase: { apiKey: "demo-key", authDomain: "${PROJECT}.firebaseapp.com", projectId: "${PROJECT}", appId: "1:1:web:1", emulator: true }`);

const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const consoleErrors = [];
async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "ru-RU", ...opts });
  await ctx.route(/\/js\/config\.js(\?.*)?$/, (r) => r.fulfill({ contentType: "text/javascript", body: config }));
  await ctx.route(`https://www.gstatic.com/firebasejs/${SDK_VERSION}/*`, (r) => {
    const file = path.join(FB, new URL(r.request().url()).pathname.split("/").pop());
    r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(file) });
  });
  await ctx.route(/\/api\/voice/, toWorker);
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
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const ago = (days) => new Date(Date.now() - days * 86400e3);
const files = (start) => [...store.keys()].filter((k) => k.startsWith(start));
const has = (p) => getDoc(p).then((d) => !!d);
const sounding = (page, sel) => page.waitForFunction((s) => { const a = document.querySelector(s); return a && parseFloat(a.style.getPropertyValue("--at")) > 5; }, sel);

// a small MP3-like or WAV file is not enough here: the browser must be able to play it
async function oggOrWebm(page, secs) {
  const b64 = await page.evaluate(async (ms) => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" }), parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.start();
    await new Promise((r) => setTimeout(r, ms));
    await new Promise((r) => { rec.onstop = r; rec.stop(); });
    stream.getTracks().forEach((t) => t.stop());
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    let s = ""; bytes.forEach((b) => { s += String.fromCharCode(b); });
    return btoa(s);
  }, secs * 1000);
  return Buffer.from(b64, "base64");
}

try {
  const [{ page: owner, uid: ownerUid }, { page: vera, uid: veraUid }, { page: gleb, uid: glebUid }] = [
    await enter("Хозяин", "owner@example.com"), await enter("Вера", "vera@example.com"), await enter("Глеб", "gleb@example.com")];
  await put("admins/" + ownerUid, { role: "owner" });
  for (const [uid, name] of [[veraUid, "Вера"], [glebUid, "Глеб"]]) await put("users/" + uid, { name, avatar: "sigil-1", photoURL: null, createdAt: ago(3) });
  const chat = [veraUid, glebUid].sort().join("_");
  const TALE = "VoicedTaleAaaaaaaaaa";
  const tale = { uid: veraUid, authorName: "Вера", lang: "ru", genre: "fairy", title: "Фонарщик и метель", summary: "Сказка о фонарщике, который зажигал огни даже в метель.", sourceType: "own", sourceNote: "", ai: false, place: "", publishedAt: ago(2), updatedAt: ago(2) };
  await put("tales/" + TALE, { ...tale, from: TALE, body: Array(12).fill("Каждый вечер старый фонарщик выходил на улицу и зажигал огни, даже когда мела метель и никто не ждал его у окон.").join("\n\n") });
  await put("catalog/tales", { items: { [TALE]: { ...tale, words: 250 } }, last: TALE });

  /* ---- Voice messages ---- */
  const rec = (p) => p.click("[data-dm-act=rec]");
  await check("a voice message needs both to follow each other, and says so before recording", async () => {
    await vera.goto(BASE + "messages.html#with-" + glebUid);
    await rec(vera);
    await vera.waitForSelector("[data-dm-error]:has-text('подписаны друг на друга')");
    assert(!(await vera.$(".dm-rec")), "recording started");
    await put("follows/" + veraUid, { authors: { [glebUid]: 1 } });
    await put("follows/" + glebUid, { authors: { [veraUid]: 1 } });
  });
  await check("recording, listening to it and throwing it away", async () => {
    await rec(vera);
    await vera.waitForSelector(".dm-rec .rec-dot");
    await vera.waitForSelector("[data-rec-at]:text-matches('0:01 / 1:00')");
    await shot(vera, "voice-01-recording");
    await vera.click("[data-dm-act=recStop]");
    await vera.click(".dm-rec [data-dm-act=sound]");
    await sounding(vera, ".dm-rec .vm-bar");
    await vera.click("[data-dm-act=recDrop]");
    await vera.waitForSelector("[data-dm-text]");
    assert(store.size === 0, "something was sent");
  });
  await check("a voice message starts the conversation and is kept privately", async () => {
    await rec(vera);
    await vera.waitForSelector("[data-rec-at]:text-matches('0:02 / 1:00')");
    await vera.click("[data-dm-act=recStop]");
    await vera.click("[data-dm-act=recSend]");
    await vera.waitForSelector(".dm-msg.is-mine .vm");
    await vera.waitForSelector(".dm-chat-last:has-text('🎤 0:02')");
    assert(files(`dm/${veraUid}/${chat}/`).length === 1, [...store.keys()].join());
    const m = (await listDocs(`dms/${chat}/msgs`))[0];
    assert(m.text === "" && m.voice === "2" && files(`dm/`)[0].endsWith(m.id), JSON.stringify(m));
  });
  await check("the other reader plays it; it goes on when the page is drawn again", async () => {
    await gleb.goto(BASE + "messages.html#with-" + veraUid);
    await gleb.click(".dm-msg:not(.is-mine) [data-dm-act=sound]");
    await sounding(gleb, ".dm-msg .vm-bar");
    await gleb.evaluate(() => document.dispatchEvent(new CustomEvent("jojo:lang")));
    assert(await gleb.$(".vm.is-on"), "stopped");
    await gleb.waitForSelector(".vm:not(.is-on)");
    await shot(gleb, "voice-02-message");
  });
  await check("a reported voice message: the team listens and deletes it with its file", async () => {
    await gleb.click(".dm-msg [data-dm-act=report]");
    await gleb.click(".dm-report [type=submit]");
    await until(async () => (await listDocs("dmFlags")).length === 1, "flag");
    await owner.goto(BASE + "add.html#reports");
    await owner.waitForSelector(".report-dm:has-text('Голосовое сообщение')");
    await owner.click(".report-dm a:text('Открыть переписку')");
    await owner.click(".dm-msg.is-flagged [data-dm-act=sound]");
    await sounding(owner, ".dm-msg .vm-bar");
    await owner.click("[data-dm-act=remove]");
    await until(async () => files("dm/").length === 0 && (await listDocs(`dms/${chat}/msgs`)).length === 0, "deleted");
    await owner.waitForURL(/messages/);
  });
  await check("the Worker is down: nothing is sent and the recording is not lost", async () => {
    paused.clear(); workerDown = true;
    await rec(vera);
    await vera.waitForSelector("[data-rec-at]:text-matches('0:01 / 1:00')");
    await vera.click("[data-dm-act=recStop]");
    await vera.click("[data-dm-act=recSend]");
    await vera.waitForSelector("[data-dm-error]:has-text('не отвечает')");
    workerDown = false; paused.clear();
    await pause(2200);
    await vera.click("[data-dm-act=recSend]");
    await vera.waitForSelector(".dm-msg.is-mine .vm");
  });

  /* ---- A story read by its author ---- */
  const story = BASE + "story.html#tale-" + TALE;
  await check("other readers see no panel, only the device's voice", async () => {
    await gleb.goto(story);
    await gleb.waitForSelector("[data-listen]:has-text('Слушать')");
    await pause(1200);
    assert(!(await gleb.isVisible("[data-voice-panel]")), "panel");
    assert(!/автора/.test(await gleb.textContent("[data-listen-label]")), "author's voice");
  });
  await check("the author records on the story page, with a pause", async () => {
    await vera.goto(BASE + "add.html");
    await vera.click(".tale-item a:text('Озвучить')");
    await vera.waitForSelector("[data-voice-panel] h2");
    await shot(vera, "voice-03-panel");
    await vera.click("[data-voice-act=record]");
    await vera.waitForSelector(".rec-bar .player-at:text('0:02')");
    await vera.click("[data-voice-act=pause]");
    const at = await vera.textContent(".rec-bar .player-at");
    await pause(1500);
    assert(at === await vera.textContent(".rec-bar .player-at"), "the clock runs in a pause");
    await vera.click("[data-voice-act=pause]");
    await vera.waitForSelector(".rec-bar .player-at:text('0:06')", { timeout: 9000 });
    await shot(vera, "voice-04-recording");
    await vera.click("[data-voice-act=done]");
    await vera.waitForSelector("[data-voice-panel] audio");
    await shot(vera, "voice-05-draft");
    await vera.click("[data-voice-act=send]");
    await vera.waitForSelector("[data-voice-says=wait]");
    assert(files(`wait/${veraUid}/${TALE}/`).length === 1, "file");
    assert(!(await has("voices/" + TALE)), "public too early");
  });
  await check("the team refuses it, and the author learns why", async () => {
    await owner.goto(BASE + "add.html#voices");
    await owner.waitForSelector("[data-account] .account-badge");
    await owner.click("[data-vq=ask]");
    await owner.selectOption("[data-vq-refuse] select", "quality");
    await owner.click("[data-vq-refuse] [type=submit]");
    await owner.waitForSelector("[data-voices] .lede:has-text('Новых записей нет')");
    await vera.waitForSelector("[data-voice-says=no]:has-text('плохо слышно')");
    assert(files("wait/").length === 0, "file stays");
  });
  const again = async () => {
    paused.clear();
    const d = await getDoc("voiceSends/" + TALE);
    if (d) await put("voiceSends/" + TALE, { uid: veraUid, id: d.id.stringValue, secs: 6, status: d.status.stringValue, reason: d.reason.stringValue, by: d.by.stringValue, at: ago(1) });
  };
  await check("a wrong file is explained, a good one is taken", async () => {
    await again();
    await vera.setInputFiles("[data-voice-file]", { name: "a.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("<html>это не звук</html>".repeat(20)) });
    await vera.waitForSelector(".toast.show:has-text('Файл не подошёл')");
    await vera.setInputFiles("[data-voice-file]", { name: "story.webm", mimeType: "audio/webm", buffer: await oggOrWebm(vera, 7) });
    await vera.waitForSelector("[data-voice-panel] audio");
    await vera.click("[data-voice-act=send]");
    await vera.waitForSelector("[data-voice-says=wait]");
  });
  await check("the team listens and approves", async () => {
    await owner.reload();
    await owner.waitForSelector(".voice-item:has-text('Фонарщик и метель')");
    assert(!(await owner.$("[data-vq=approve]")), "approval without listening");
    await owner.click("[data-vq=load]");
    await owner.waitForSelector(".voice-item audio");
    await owner.locator("#voices").scrollIntoViewIfNeeded();
    await shot(owner, "voice-06-queue");
    await owner.click("[data-vq=approve]");
    await until(() => has("voices/" + TALE), "voices");
    assert(files("show/").length === 1 && files("wait/").length === 0, [...store.keys()].join());
    await vera.waitForSelector("[data-voice-says=ok]");
  });
  await check("everyone hears the author; skipping, speed, pause", async () => {
    await gleb.goto(BASE + "index.html");
    await gleb.goto(story);
    await gleb.waitForSelector("[data-listen-label]:text('Слушать автора')");
    await gleb.click("[data-listen]");
    await gleb.waitForFunction(() => /^0:0[1-9] \/ 0:0\d$/.test(document.querySelector(".player-at").textContent));
    await shot(gleb, "voice-07-listening");
    await gleb.click('.player [data-do="rate"]');
    await gleb.click('.player [data-do="back"]');
    await gleb.waitForSelector(".player-at:text-matches('^0:00')");
    await gleb.click('.player [data-do="toggle"]');
    await gleb.waitForSelector("[data-listen-label]:text('Дальше')");
    await gleb.click('.player [data-do="next"]');
    await gleb.click('.player [data-do="toggle"]');
    await gleb.waitForSelector(".player", { state: "hidden" }); // played to the end
  });
  const card = `.card[href="tale-${TALE}.html"]`;
  await check("the story's card says that its author reads it", async () => {
    await gleb.goto(BASE + "stories.html");
    await gleb.waitForSelector(card + " .card-voice:has-text('Читает автор')");
    await gleb.evaluate((c) => document.querySelector(c).scrollIntoView({ block: "center" }), card); // in one step: the cards are drawn again as data comes
    await shot(gleb, "voice-11-card");
    const phone = await newPage({ viewport: { width: 360, height: 740 }, isMobile: true });
    await phone.goto(BASE + "stories.html?lang=he");
    await phone.waitForSelector(card + " .card-voice:has-text('בקול הכותב')");
    await phone.evaluate((c) => document.querySelector(c).scrollIntoView({ block: "center" }), card); // in one step: the cards are drawn again as data comes
    await shot(phone, "voice-12-phone-card");
    await phone.context().close();
    // a mark that was lost comes back when a moderator opens the queue
    await put("catalog/tales", { items: { [TALE]: { ...tale, words: 250 } }, last: TALE });
    const marked = async () => "voice" in (await getDoc("catalog/tales")).items.mapValue.fields[TALE].mapValue.fields;
    assert(!(await marked()), "the mark is not lost");
    await owner.goto(BASE + "index.html");
    await owner.goto(BASE + "add.html#voices");
    await until(marked, "the mark is back");
    await gleb.goto(story);
  });
  await check("the recording is gone: the device's voice takes over", async () => {
    workerDown = true;
    try {
      await gleb.goto(BASE + "index.html");
      await gleb.goto(story);
      await gleb.waitForSelector("[data-listen-label]:text('Слушать автора')");
      await gleb.click("[data-listen]");
      await gleb.waitForSelector(".listen-note.is-problem:has-text('не открылась')");
      assert(await gleb.textContent("[data-listen-label]") === "Слушать", "label");
    } finally { workerDown = false; }
  });
  await check("a moderator takes it down with a reason", async () => {
    await owner.goto(story);
    await owner.click("[data-voice-act=down]");
    await owner.selectOption("[data-voice-down] select", "rights");
    await owner.click("[data-voice-down] [type=submit]");
    await until(async () => !(await has("voices/" + TALE)) && files("show/").length === 0, "gone");
    await owner.waitForSelector("[data-listen-label]:text-is('Слушать')");
    await vera.waitForSelector("[data-voice-says=off]:has-text('чужая запись')");
    assert(!("voice" in (await getDoc("catalog/tales")).items.mapValue.fields[TALE].mapValue.fields), "the card still has the mark");
  });
  await check("phone, Hebrew: the panel, the recording bar and the microphone fit", async () => {
    await again();
    const state = await vera.context().storageState({ indexedDB: true });
    const phone = await newPage({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, storageState: state });
    const fits = async (what) => { const over = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert(over <= 0, what + ": wider by " + over); };
    await phone.goto(BASE + "story.html?lang=he#tale-" + TALE);
    await phone.waitForSelector("[data-voice-panel] h2:has-text('בקולכם')");
    await fits("panel");
    await shot(phone, "voice-08-phone-panel");
    await phone.click("[data-voice-act=record]");
    await phone.waitForSelector(".rec-bar .player-at:text('0:01')");
    await fits("bar");
    const bar = await phone.locator(".rec-bar").boundingBox();
    assert(bar.x >= 0 && bar.x + bar.width <= 360 && bar.height < 80, JSON.stringify(bar));
    await shot(phone, "voice-09-phone-recording");
    await phone.click("[data-voice-act=cancel]");
    await phone.goto(BASE + "messages.html#with-" + glebUid);
    await phone.waitForSelector(".dm-mic");
    await phone.waitForSelector(".vm");
    await fits("messages");
    await phone.evaluate(() => window.scrollTo(0, document.querySelector(".dm").offsetTop - 70));
    await shot(phone, "voice-10-phone-messages");
    await phone.context().close();
  });
  await check("the author's story goes with its recording", async () => {
    await put("voiceSends/" + TALE, { uid: veraUid, id: "ReadingOneAaaaaaaaaa", secs: 6, status: "ok", reason: "", by: ownerUid, at: ago(1) });
    await put("voices/" + TALE, { uid: veraUid, id: "ReadingOneAaaaaaaaaa", secs: 6, at: ago(1) });
    store.set(`show/${veraUid}/${TALE}/ReadingOneAaaaaaaaaa`, { bytes: new Uint8Array(20), meta: { contentType: "audio/webm" } });
    vera.on("dialog", (d) => d.accept());
    await vera.goto(BASE + "add.html");
    await vera.click("[data-tale-act=takedown]");
    await until(async () => !(await has("tales/" + TALE)), "story gone");
    assert(!(await has("voices/" + TALE)) && !(await has("voiceSends/" + TALE)) && files("show/").length === 0, "recording stays");
  });
  await check("deleting the account deletes its voice messages' files", async () => {
    assert(files("dm/" + veraUid).length === 1, "nothing to delete");
    await vera.click("[data-account] .account-btn");
    await vera.click(".modal [data-go=delete]");
    await vera.fill("#f-password", "secret123");
    // a minute has not passed since the last new conversation: told to wait, and nothing is lost
    const profile = { name: "Вера", avatar: "sigil-1", photoURL: null, createdAt: ago(3) };
    await put("users/" + veraUid, { ...profile, lastChatAt: new Date() });
    await vera.click(".modal [type=submit]");
    await vera.waitForFunction(() => document.querySelector(".modal [data-error]").textContent.trim());
    assert(files("dm/" + veraUid).length === 1, "files went although the account stayed");
    await put("users/" + veraUid, { ...profile, lastChatAt: ago(1) });
    await vera.click(".modal [type=submit]");
    await vera.waitForSelector("[data-account] [data-act=signin]", { timeout: 20000 });
    assert(files("dm/").length === 0, "files stay");
    assert(!(await listDocs(`dms/${chat}/msgs`)).length, "messages stay");
  });

  const real = [...new Set(consoleErrors)].filter((e) => !/status of (403|502|400)/.test(e));
  console.log(real.length ? "console errors:\n  " + real.join("\n  ") : "no console errors");
  if (real.length) failed++;
} finally {
  await browser.close();
  server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
