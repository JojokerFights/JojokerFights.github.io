// End-to-end check of role marks, profile pages, the team's Readers panel and the FAQ.
// Run from tests/: npm run test:people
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
const PORT = 8768;
const BASE = `http://127.0.0.1:${PORT}/`;
const PROJECT = "demo-jojo";

// A copy of the site whose CSP also lets the pages reach the local emulators.
const SERVED = path.join(os.tmpdir(), "jojoing-test-topics");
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
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "ru-RU", ...opts });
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
async function makeAdmin(uid, role) {
  await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/admins/${uid}`, {
    method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields: role ? { role: { stringValue: role } } : {} })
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
async function reader(name, email) {
  const p = await newPage();
  await p.goto(BASE + "clubs.html");
  await p.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
  await signUp(p, name, email, "secret123");
  await verifyEmail(email);
  await p.locator(".modal [type=submit]").click({ timeout: 3000 }).catch(() => {});
  await p.waitForSelector(".modal", { state: "hidden" });
  await until(async () => !!(await uidOf(name)), name + " profile");
  await p.reload();
  await p.waitForSelector("[data-account] .account-btn");
  return p;
}

try {
  /* ---------- A visitor ---------- */
  const guest = await newPage();
  await check("a visitor sees the club's topics block, empty, and is asked to sign in for a new topic", async () => {
    await guest.goto(BASE + "club.html#club-epic");
    await guest.waitForSelector("[data-topics] .c-empty:has-text('Тем пока нет')", { timeout: 15000 });
    assert(await guest.isVisible("[data-topic-open]"), "new topic button");
    assert(await guest.isHidden("[data-topic]"), "no topic view on the club page");
    await guest.click("[data-topic-open]");
    await guest.waitForSelector(".modal [data-form=signin]");
    await guest.keyboard.press("Escape");
    assert(await guest.isHidden("#comments"), "no general talk on the club page");
  });

  /* ---------- Readers open a topic and reply ---------- */
  const anna = await reader("Анна", "anna@example.com");
  const boris = await reader("Борис", "boris@example.com");
  const annaUid = await uidOf("Анна"), borisUid = await uidOf("Борис");
  let topicId = "";

  await check("a reader opens a topic and lands on it", async () => {
    await anna.goto(BASE + "club.html#club-epic");
    await anna.waitForSelector("[data-account] .account-btn");
    await anna.click("[data-topic-open]");
    await anna.fill("[data-topic-form=new] input[name=title]", "Hi");
    await anna.fill("[data-topic-form=new] textarea", "Коротко");
    await anna.click("[data-topic-form=new] [type=submit]");
    await anna.waitForSelector("[data-topic-error]:has-text('от 3 до 120')");
    await anna.fill("[data-topic-form=new] input[name=title]", "С какой саги начать?");
    await anna.fill("[data-topic-form=new] textarea", "Хочу начать читать эпическое фэнтези.\nПосоветуйте первую книгу.");
    await anna.click("[data-topic-form=new] [type=submit]");
    await anna.waitForURL(/club\.html#topic-[A-Za-z0-9]{20}$/);
    topicId = anna.url().split("#topic-")[1];
    await anna.waitForSelector("[data-topic-body] h1:text('С какой саги начать?')");
    assert((await anna.$$("[data-topic-body] .topic-text p")).length === 2, "two paragraphs");
    await anna.waitForSelector("[data-topic-back]:text('Клуб эпического фэнтези')");
    assert(await anna.isHidden("[data-topics]"), "the list is not on the topic page");
    assert((await anna.innerText("#comments-title")).trim() === "Ответы", "replies title");
    const d = await getDoc("topics/" + topicId);
    assert(d.club.stringValue === "epic" && d.uid.stringValue === annaUid && d.count.integerValue === "0", JSON.stringify(d));
    await shot(anna, "topics-01-topic");
  });
  await check("a second topic within a minute is refused with a wait", async () => {
    await anna.goto(BASE + "club.html#club-epic");
    await anna.waitForSelector(`[data-topics] a[href="club.html#topic-${topicId}"]`);
    await anna.click("[data-topic-open]");
    await anna.fill("[data-topic-form=new] input[name=title]", "Ещё одна тема");
    await anna.fill("[data-topic-form=new] textarea", "Текст");
    await anna.click("[data-topic-form=new] [type=submit]");
    await anna.waitForSelector("[data-topic-error]:has-text('через')");
    await anna.click("[data-topic-cancel]");
  });
  await check("another reader replies; the topic moves and counts it; the author is notified", async () => {
    await boris.goto(BASE + "club.html#club-epic");
    await boris.click(`[data-topics] a[href="club.html#topic-${topicId}"]`);
    await boris.waitForSelector("[data-topic-body] h1:text('С какой саги начать?')");
    await comment(boris, "Начните с «Властелина колец»!");
    await until(async () => { const d = await getDoc("topics/" + topicId); return d.count.integerValue === "1"; }, "count 1");
    let c;
    await until(async () => (c = (await listComments()).find((x) => x.text === "Начните с «Властелина колец»!")), "comment saved");
    assert(c.thread === "topic-" + topicId && c.to === annaUid, JSON.stringify(c));
    await anna.goto(BASE + "club.html#club-epic");
    await anna.waitForSelector("[data-topics] .topic-meta:has-text('1 ответ')");
    await anna.waitForSelector("[data-account] .bell-badge:text('1')");
    assert((await anna.getAttribute("[data-account] .bell-btn", "aria-label")).includes("новых: 1"), "bell label");
  });
  await check("the bell lists the reply and opening it marks it read", async () => {
    await anna.click("[data-account] .bell-btn");
    await anna.waitForSelector(".modal .bell-item.is-new:has-text('Борис')");
    await anna.waitForSelector(".modal .bell-item:has-text('ответ в вашей теме')");
    await anna.waitForSelector(".modal .bell-item a:text('С какой саги начать?')");
    await shot(anna, "topics-02-bell");
    await anna.waitForSelector("[data-account] .bell-badge", { state: "detached" });
    await anna.click(".modal .bell-item a[data-focus]");
    await anna.waitForURL(new RegExp("club\\.html#topic-" + topicId + "$"));
    await anna.waitForSelector("#thread .c-item.c-flash");
    await anna.reload();
    await anna.waitForSelector("[data-account] .bell-btn");
    await anna.waitForTimeout(1500);
    assert(!(await anna.$("[data-account] .bell-badge")), "stays read after a reload");
    await until(async () => { const s = await getDoc("seen/" + annaUid); return s && s.replies && +s.replies.integerValue > 0; }, "seen.replies saved");
  });
  await check("a reply to a comment notifies its author, not oneself", async () => {
    await anna.click("#thread .c-list > .c-item > .c-body [data-c=reply]");
    await anna.fill("#thread .c-reply-form textarea", "Спасибо, уже читаю!");
    await anna.click("#thread .c-reply-form [type=submit]");
    await anna.waitForSelector("#thread .c-replies .c-text:text('Спасибо, уже читаю!')");
    let c;
    await until(async () => (c = (await listComments()).find((x) => x.text === "Спасибо, уже читаю!")), "reply saved");
    assert(c.to === borisUid, "to " + c.to);
    await boris.waitForSelector("[data-account] .bell-badge:text('1')");
    await boris.click("[data-account] .bell-btn");
    await boris.waitForSelector(".modal .bell-item:has-text('ответ на ваш комментарий')");
    await boris.keyboard.press("Escape");
    await anna.waitForTimeout(500);
    assert(!(await anna.$("[data-account] .bell-badge")), "no bell for one's own reply");
  });
  await check("the author edits the topic; a stranger has no edit button", async () => {
    assert(!(await boris.$("[data-topic-act=edit]")), "no edit for Boris");
    await anna.click("[data-topic-act=edit]");
    await anna.fill("[data-topic-form=edit] input[name=title]", "С какой саги начать эпику?");
    await anna.click("[data-topic-form=edit] [type=submit]");
    await anna.waitForSelector("[data-topic-body] h1:text('С какой саги начать эпику?')");
    await boris.waitForSelector("[data-topic-body] h1:text('С какой саги начать эпику?')");
    await boris.waitForSelector("[data-topic-body] .topic-when:has-text('изменено')");
  });

  /* ---------- Moderation ---------- */
  await makeAdmin(borisUid);
  await check("a moderator pins the topic; it leads the list", async () => {
    await boris.reload();
    await boris.waitForSelector("[data-topic-act=pin]");
    await boris.click("[data-topic-act=pin]");
    await boris.waitForSelector("[data-topic-body] h1 .topic-flag:text('Закреплена')");
    await anna.goto(BASE + "club.html#club-epic");
    await anna.waitForSelector("[data-topics] .topic-item.is-pinned");
  });
  await check("a hidden topic: readers see a note and cannot reply, the team still sees it", async () => {
    await boris.click("[data-topic-act=hide]");
    await boris.waitForSelector("[data-topic-body] .topic-note");
    await anna.goto(BASE + "club.html#topic-" + topicId);
    await anna.waitForSelector("[data-topic-body] h1:text('Тема скрыта')");
    assert(await anna.isHidden("#thread .c-new"), "no composer in a hidden topic");
    await anna.goto(BASE + "club.html#club-epic");
    await anna.waitForSelector("[data-topics] .c-empty");
    await boris.click("[data-topic-act=hide]");
    await boris.waitForSelector("[data-topic-body] .topic-note", { state: "detached" });
  });
  await check("a closed topic is read but takes no replies", async () => {
    await boris.click("[data-topic-act=lock]");
    await boris.waitForSelector("[data-topic-body] h1 .topic-flag:text('Закрыта')");
    await anna.goto(BASE + "club.html#topic-" + topicId);
    await anna.waitForSelector("#thread .c-new:has-text('Модератор закрыл это обсуждение')");
    await anna.waitForSelector("#thread .c-text");
    assert(!(await anna.$("#thread [data-c=reply]")), "no reply buttons");
    await anna.screenshot({ path: `${SHOTS}/topic-closed.png` });
    await boris.click("[data-topic-act=lock]");
    await anna.waitForSelector("#thread .c-composer textarea");
    const log = await listDocs("teamLog");
    assert(["lock", "unlock", "topichide", "topicshow"].every((a) => log.some((x) => x.action === a)), "logged: " + log.map((x) => x.action));
  });
  await check("the author deletes the topic; the replies stay readable", async () => {
    await anna.goto(BASE + "club.html#topic-" + topicId);
    await anna.waitForSelector("[data-topic-act=delete]");
    await anna.click("[data-topic-act=delete]");
    await anna.click("[data-topic-body] .c-confirm .btn-danger");
    await anna.waitForSelector("[data-topic-body] h1:text('Тема удалена')");
    await anna.waitForSelector("#thread .c-text:text('Начните с «Властелина колец»!')");
    const d = await getDoc("topics/" + topicId);
    assert(d.deleted.booleanValue === true && d.title.stringValue === "" && d.text.stringValue === "", "wiped");
  });
  await check("only the administrator removes it for good", async () => {
    await boris.reload();
    await boris.waitForSelector("[data-topic-body] h1:text('Тема удалена')");
    assert(!(await boris.$("[data-topic-act=remove]")), "not for a moderator");
    await makeAdmin(borisUid, "owner");
    await boris.reload();
    await boris.click("[data-topic-act=remove]");
    await boris.click("[data-topic-body] .c-confirm .btn-danger");
    await boris.waitForURL(/club\.html#club-epic$/);
    await until(async () => !(await getDoc("topics/" + topicId)), "removed");
  });

  /* ---------- Story authors and the phone ---------- */
  await check("a comment on a reader's story notifies its author", async () => {
    const TALE = "TaleOfAnnaTaleOfAn01";
    await put("tales/" + TALE, { uid: annaUid, authorName: "Анна", lang: "ru", genre: "myth", title: "Сказка Анны", summary: "Короткая сказка Анны для проверки.", body: "Жила-была ".repeat(60), sourceType: "own", sourceNote: "", ai: false, place: "", publishedAt: new Date(), updatedAt: new Date(), from: "x" });
    await boris.goto(BASE + "story.html#tale-" + TALE);
    await boris.waitForSelector("[data-reader] h1:text('Сказка Анны')", { timeout: 15000 });
    await boris.waitForTimeout(16000); // the comment pace
    await comment(boris, "Хорошая сказка!");
    let c;
    await until(async () => (c = (await listComments()).find((x) => x.text === "Хорошая сказка!")), "comment saved");
    assert(c.to === annaUid, "to " + c.to);
    await anna.goto(BASE + "rules.html");
    await anna.waitForSelector("[data-account] .bell-badge:text('1')");
  });
  await check("the bell fits the phone header", async () => {
    const phone = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.goto(BASE + "rules.html");
    await phone.click("[data-account] [data-act=signin]");
    await phone.fill(".modal #f-email", "anna@example.com");
    await phone.fill(".modal #f-password", "secret123");
    await phone.click(".modal [type=submit]");
    await phone.waitForSelector("[data-account] .bell-btn");
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert(!overflow, "no sideways scroll");
    await shot(phone, "topics-03-phone");
  });

  console.log(consoleErrors.length ? "console errors:\n  " + [...new Set(consoleErrors)].join("\n  ") : "no console errors");
  if (consoleErrors.length) failed++;
} finally {
  await browser.close();
  server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
