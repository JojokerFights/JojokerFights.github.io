// End-to-end check of private messages: writing, the automatic check, reports, blocks and the team's view.
// Run from tests/: npm run test:messages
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
const PORT = 8772;
const BASE = `http://127.0.0.1:${PORT}/`;
const PROJECT = "demo-jojo";

// A copy of the site whose CSP also lets the pages reach the local emulators.
const SERVED = path.join(os.tmpdir(), "jojoing-test-messages");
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

const config = fs.readFileSync(path.join(SITE, "js/config.js"), "utf8")
  .replace(/firebase: \{[\s\S]*?\n  \}/, `firebase: { apiKey: "demo-key", authDomain: "${PROJECT}.firebaseapp.com", projectId: "${PROJECT}", appId: "1:1:web:1", emulator: true }`);

const browser = await chromium.launch();
const consoleErrors = [];
async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, locale: "ru-RU", ...opts });
  await ctx.route(/\/js\/config\.js(\?.*)?$/, (r) => r.fulfill({ contentType: "text/javascript", body: config }));
  await ctx.route(`https://www.gstatic.com/firebasejs/${SDK_VERSION}/*`, (r) => {
    const file = path.join(FB, new URL(r.request().url()).pathname.split("/").pop());
    r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(file) });
  });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  // The "wrong password" check makes the auth emulator answer 400 on purpose
  // (INVALID_LOGIN_CREDENTIALS) and Chrome logs it; that one is expected.
  const expected400 = (m) => /status of 400/.test(m.text()) && (/accounts:signInWithPassword/.test((m.location() || {}).url || "")
    // a reader deleting their account: requests still open on their own page are refused with 400
    || page.leaving);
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

// the pages redraw often: shoot the area the element covers, not the element itself
async function shot(page, name, sel = ".dm") {
  await pause(800);
  await page.evaluate((q) => { const el = document.querySelector(q); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80); }, sel);
  await pause(300);
  const box = await page.locator(sel).first().boundingBox();
  await page.screenshot({ path: `${SHOTS}/${name}.png`, clip: { x: box.x - 8, y: Math.max(0, box.y - 8), width: box.width + 16, height: Math.min(box.height + 16, 900) } });
}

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
const twoDaysAgo = () => new Date(Date.now() - 2 * 86400e3);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function join(name, email) {
  const p = await newPage();
  await p.goto(BASE + "about.html");
  await p.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
  await signUp(p, name, email, "secret123");
  await verifyEmail(email);
  await p.locator(".modal [type=submit]").click({ timeout: 3000 }).catch(() => {});
  await p.waitForSelector(".modal", { state: "hidden" });
  await until(async () => !!(await uidOf(name)), name + " profile");
  return [p, await uidOf(name)];
}
async function say(page, text) {
  await page.fill("[data-dm-text]", text);
  await page.press("[data-dm-text]", "Enter");
}


try {
  const [owner, ownerUid] = await join("Хозяин", "owner@example.com");
  await put("admins/" + ownerUid, { role: "owner" });
  const [vera, veraUid] = await join("Вера", "vera@example.com");
  const [gleb, glebUid] = await join("Глеб", "gleb@example.com");
  // readers start conversations a day after signing up: these two signed up "two days ago"
  for (const uid of [veraUid, glebUid]) {
    const u = await getDoc("users/" + uid);
    await put("users/" + uid, { name: u.name.stringValue, avatar: u.avatar.stringValue, photoURL: null, createdAt: twoDaysAgo() });
  }
  const chat = [veraUid, glebUid].sort().join("_");

  await check("the profile has “Написать сообщение”", async () => {
    await vera.goto(BASE + "profile.html#" + glebUid);
    await vera.waitForSelector("a.dm-write");
    await shot(vera, "dm-00-profile", ".profile-head");
    await vera.click("a.dm-write:text('Написать сообщение')");
    await vera.waitForURL(/messages\.html#with-/);
    await vera.waitForSelector(".dm-start:has-text('Глеб')");
  });
  await check("the first message starts the conversation", async () => {
    await say(vera, "Привет! Мне очень понравилась твоя история про дракона.");
    await vera.waitForSelector(".dm-msg.is-mine:has-text('про дракона')");
    await vera.waitForSelector(".dm-chats .dm-chat-link.is-current:has-text('Глеб')");
    assert(await getDoc("dms/" + chat), "no conversation");
  });
  await check("the receiver sees a count in the header and the unread conversation", async () => {
    await gleb.goto(BASE + "index.html");
    await gleb.waitForSelector("[data-account] .dm-btn .bell-badge:text('1')");
    await gleb.click("[data-account] .dm-btn");
    await gleb.waitForSelector(".dm-chat-link.is-unread:has-text('Вера')");
    await shot(gleb, "dm-01-list");
    await gleb.click(".dm-chat-link:has-text('Вера')");
    await gleb.waitForSelector(".dm-msg:not(.is-mine):has-text('про дракона')");
    await until(async () => !(await gleb.$("[data-account] .dm-btn .bell-badge")), "badge gone after reading");
  });
  await check("an ordinary answer goes without warnings", async () => {
    await say(gleb, "Спасибо! Вторая глава будет на следующей неделе.");
    await gleb.waitForSelector(".dm-msg.is-mine:has-text('Вторая глава')");
    assert(!(await gleb.$(".dm-warn")), "warned for nothing");
  });
  await check("a rude message: the sender is warned first", async () => {
    await pause(2200);
    await say(gleb, "Ты тупой урод, отстань");
    await gleb.waitForSelector(".dm-warn:has-text('оскорбления')");
    assert(!(await gleb.$(".dm-msg:has-text('отстань')")), "sent before the warning");
    await shot(gleb, "dm-02-warning");
  });
  await check("sent anyway: it carries the flag and reaches the team", async () => {
    await gleb.click("[data-dm-act=anyway]");
    await gleb.waitForSelector(".dm-msg.is-mine:has-text('отстань') .dm-flagnote");
    await until(async () => (await listDocs("dmFlags")).some((f) => f.text === "Ты тупой урод, отстань" && f.by === glebUid), "sender flag");
  });
  await check("the receiver sees it hidden, and may show it", async () => {
    await vera.waitForSelector(".dm-msg.is-rude .dm-hidden");
    await shot(vera, "dm-03-hidden");
    await vera.click("[data-dm-act=show]");
    await vera.waitForSelector(".dm-msg.is-rude:has-text('отстань')");
  });
  await check("a message from a changed browser is caught by the receiver", async () => {
    // written past the site (no flags), as a tampered page would
    await put(`dms/${chat}/msgs/SneakyMsgAaaaaaaaaaa`, { uid: glebUid, text: "сдохни уже", createdAt: new Date(), flags: [], expireAt: new Date(Date.now() + 30 * 86400e3) });
    await vera.waitForSelector(".dm-msg.is-rude .dm-hidden");
    await until(async () => (await listDocs("dmFlags")).some((f) => f.msg === "SneakyMsgAaaaaaaaaaa" && f.by === veraUid), "receiver flag");
  });
  await check("messages older than 30 days are not shown and get deleted", async () => {
    const old = new Date(Date.now() - 31 * 86400e3);
    await put(`dms/${chat}/msgs/AncientMsgAaaaaaaaaa`, { uid: glebUid, text: "Очень старое сообщение", createdAt: old, flags: [], expireAt: old });
    // the browser cleans up once a day: forget the earlier clean-up
    await vera.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("jojo-dm-clean")).forEach((k) => localStorage.removeItem(k)));
    await vera.reload();
    await vera.waitForSelector(".dm-msg:has-text('Вторая глава')");
    assert(!(await vera.$(".dm-msg:has-text('Очень старое')")), "an old message is shown");
    await until(async () => !(await listDocs(`dms/${chat}/msgs`)).some((x) => x.id === "AncientMsgAaaaaaaaaa"), "old message deleted");
  });
  await check("the receiver reports a message by hand", async () => {
    await vera.click(".dm-msg:has-text('Вторая глава') [data-dm-act=report]");
    await vera.check(".dm-report input[value=spam]");
    await vera.fill(".dm-report input[name=note]", "Зовёт читать куда-то");
    await shot(vera, "dm-04-report");
    await vera.click(".dm-report [type=submit]");
    await until(async () => (await listDocs("dmFlags")).some((f) => f.source === "report" && /^spam: /.test(f.reason)), "report");
  });
  await check("the team sees the flags in “Жалобы читателей”, threats first", async () => {
    await owner.goto(BASE + "add.html#reports");
    await owner.waitForSelector("[data-reports] .report-dm:has-text('Глеб → Вера')");
    const first = await owner.textContent("[data-reports] .report-item");
    assert(/сдохни/.test(first), "the threat is not first: " + first);
    await owner.waitForSelector("[data-account] .account-badge");
    await owner.locator("#reports").scrollIntoViewIfNeeded();
    await shot(owner, "dm-05-reports", "#reports .wrap");
  });
  await check("the team opens the conversation and clears a message", async () => {
    await owner.click("[data-reports] .report-dm:has-text('Вторая глава') a:text('Открыть переписку')");
    await owner.waitForSelector(".dm-team-note");
    await owner.waitForSelector(".dm-msg.is-flagged:has-text('сдохни')");
    await shot(owner, "dm-06-team");
    await owner.click(".dm-msg:has-text('Вторая глава') [data-dm-act=fine]");
    await until(async () => !(await listDocs("dmFlags")).some((f) => f.source === "report"), "report gone");
    const m = (await listDocs(`dms/${chat}/msgs`)).find((x) => /Вторая глава/.test(x.text));
    assert(m.cleared === true, "not cleared");
  });
  await check("the team deletes a message and closes the case", async () => {
    await owner.click(".dm-msg:has-text('сдохни') [data-dm-act=remove]");
    await until(async () => !(await listDocs(`dms/${chat}/msgs`)).some((x) => x.id === "SneakyMsgAaaaaaaaaaa"), "deleted");
    await owner.click("[data-dm-act=close]");
    await owner.waitForURL(/add\.html#reports/);
    await until(async () => (await listDocs("dmFlags")).length === 0 && !(await getDoc("dmCases/" + chat)), "case closed");
  });
  await check("blocked: the other cannot write any more", async () => {
    await vera.click("[data-dm-act=block]");
    await vera.waitForSelector(".dm-note:has-text('заблокировали')");
    await pause(2200);
    await say(gleb, "Ну ответь");
    await gleb.waitForSelector("[data-dm-error]:has-text('ограничил')");
    await vera.click("[data-dm-act=block]");
    await vera.waitForSelector("[data-dm-text]");
  });
  await check("a new message pops up on any other page", async () => {
    await gleb.goto(BASE + "stories.html");
    await gleb.waitForSelector("[data-account] .dm-btn");
    await pause(2200);
    await say(vera, "Как продвигается вторая глава?");
    await vera.waitForSelector(".dm-msg.is-mine:has-text('вторая глава')");
    // a page without live updates reads again when the reader comes back to it
    await gleb.goto(BASE + "index.html");
    await gleb.waitForSelector(".toast.show:has-text('Вера пишет вам')");
    await gleb.waitForSelector("[data-account] .dm-btn .bell-badge");
    await gleb.screenshot({ path: `${SHOTS}/dm-09-toast.png` });
  });
  await check("messages only from followed authors", async () => {
    await gleb.goto(BASE + "messages.html");
    await gleb.check("[data-dm-only]");
    await gleb.waitForSelector(".toast.show:has-text('только авторы')");
    await until(async () => { const u = await getDoc("users/" + glebUid); return u && u.dmFollowsOnly && u.dmFollowsOnly.booleanValue === true; }, "setting saved");
    await shot(gleb, "dm-10-setting", ".dm-list");
    await vera.reload();
    await vera.waitForSelector(".dm-team-note:has-text('только от тех')");
    await pause(2200);
    await say(vera, "Ау?");
    await vera.waitForSelector("[data-dm-error]:has-text('только от тех')");
    await gleb.uncheck("[data-dm-only]");
    await until(async () => { const u = await getDoc("users/" + glebUid); return u.dmFollowsOnly.booleanValue === false; }, "setting off");
  });
  await check("the FAQ answers questions about messages", async () => {
    await vera.goto(BASE + "faq.html#messages");
    await vera.waitForSelector("#messages:text('Личные сообщения')");
    await vera.click("#messages-who summary");
    await vera.waitForSelector("#messages-who p:has-text('Только вы и собеседник')");
    await vera.click(".lang-switch [data-lang=uk]");
    await vera.waitForSelector("#messages:text('Особисті повідомлення')");
    await vera.click(".lang-switch [data-lang=ru]");
    await vera.goto(BASE + "messages.html#with-" + glebUid);
  });
  await check("phone: one pane at a time, with a way back", async () => {
    const phone = await newPage({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
    await phone.goto(BASE + "about.html");
    await phone.waitForSelector("[data-account] [data-act=signin]");
    await phone.click("[data-account] [data-act=signin]");
    await phone.fill(".modal input[type=email]", "vera@example.com");
    await phone.fill(".modal input[type=password]", "secret123");
    await phone.click(".modal [type=submit]");
    await phone.waitForSelector(".modal", { state: "hidden" });
    await phone.goto(BASE + "messages.html#with-" + glebUid);
    await phone.waitForSelector(".dm-msg:has-text('Вторая глава')");
    assert(!(await phone.isVisible(".dm-list")), "the list shows next to the conversation");
    await phone.evaluate(() => window.scrollTo(0, document.querySelector(".dm").offsetTop - 70));
    await phone.screenshot({ path: `${SHOTS}/dm-07-phone.png` });
    await phone.click(".dm-back");
    await phone.waitForSelector(".dm-list .dm-chat-link");
  });
  await check("Hebrew and Ukrainian", async () => {
    await vera.click(".lang-switch [data-lang=he]");
    await vera.waitForSelector(".dm-list h2:text('שיחות')");
    await shot(vera, "dm-08-hebrew");
    await vera.click(".lang-switch [data-lang=uk]");
    await vera.waitForSelector(".dm-list h2:text('Листування')");
    await vera.click(".lang-switch [data-lang=ru]");
  });

  await check("deleting an account takes one's own messages and blocks at once", async () => {
    await put("dmBlocks/" + glebUid, { uids: { [ownerUid]: true } });
    await gleb.goto(BASE + "messages.html#with-" + veraUid);
    await gleb.waitForSelector("[data-dm-text]");
    await pause(2200);
    await say(gleb, "Прощайте, ухожу");
    await gleb.waitForSelector(".dm-msg.is-mine:has-text('ухожу')");
    await until(async () => ((await getDoc("dms/" + chat)) || {}).last?.stringValue === "Прощайте, ухожу", "preview");
    gleb.leaving = true;
    await gleb.click("[data-account] .account-btn");
    await gleb.click(".modal [data-go=delete]");
    await gleb.fill("#f-password", "secret123");
    await gleb.click(".modal [type=submit]");
    await gleb.waitForSelector("[data-account] [data-act=signin]", { timeout: 20000 });
    const msgs = await listDocs(`dms/${chat}/msgs`);
    assert(!msgs.some((m) => m.uid === glebUid), "his messages gone: " + JSON.stringify(msgs.filter((m) => m.uid === glebUid)));
    assert(msgs.some((m) => m.uid === veraUid), "hers stay with her");
    assert(((await getDoc("dms/" + chat)) || {}).last?.stringValue === "", "the preview no longer quotes him");
    assert(!(await getDoc("dmBlocks/" + glebUid)), "his blocks gone");
    await vera.goto(BASE + "messages.html#with-" + glebUid);
    await vera.waitForSelector(".dm-msg.is-mine:has-text('вторая глава')");
    assert(!(await vera.$(".dm-msg:has-text('ухожу')")), "she no longer sees his message");
  });

  console.log(consoleErrors.length ? "console errors:\n  " + [...new Set(consoleErrors)].join("\n  ") : "no console errors");
  if (consoleErrors.length) failed++;
} finally {
  await browser.close();
  server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
