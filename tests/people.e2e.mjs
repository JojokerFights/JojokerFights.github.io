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
const PORT = 8767;
const BASE = `http://127.0.0.1:${PORT}/`;
const PROJECT = "demo-jojo";

// A copy of the site whose CSP also lets the pages reach the local emulators.
const SERVED = path.join(os.tmpdir(), "jojoing-test-people");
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
const TALE = "TaleOfVeraTaleOfVe01";

try {
  /* ---------- The owner and a reader ---------- */
  const owner = await newPage();
  await owner.goto(BASE + "about.html");
  await owner.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
  await signUp(owner, "Хозяин", "owner@example.com", "secret123");
  await verifyEmail("owner@example.com");
  // the page may notice the confirmation by itself and close the dialog first
  await owner.locator(".modal [type=submit]").click({ timeout: 3000 }).catch(() => {});
  await owner.waitForSelector(".modal", { state: "hidden" });
  await until(async () => !!(await uidOf("Хозяин")), "owner profile");
  const ownerUid = await uidOf("Хозяин");
  await put("admins/" + ownerUid, { role: "owner" });
  await owner.reload();

  await check("the owner's visit puts their mark in roles/team", async () => {
    await until(async () => { const d = await getDoc("roles/team"); return d && d.members.mapValue.fields[ownerUid].stringValue === "owner"; }, "owner mark");
  });
  await check("the owner's comment carries “Администратор”", async () => {
    await owner.waitForSelector("#thread .c-composer textarea");
    await comment(owner, "Добро пожаловать!");
    await owner.waitForSelector("#thread .c-meta .role-owner:text('Администратор')");
  });

  const vera = await newPage();
  await vera.goto(BASE + "about.html");
  await vera.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
  await signUp(vera, "Вера", "vera@example.com", "secret123");
  await verifyEmail("vera@example.com");
  // the page may notice the confirmation by itself and close the dialog first
  await vera.locator(".modal [type=submit]").click({ timeout: 3000 }).catch(() => {});
  await vera.waitForSelector(".modal", { state: "hidden" });
  await until(async () => !!(await uidOf("Вера")), "reader profile");
  const veraUid = await uidOf("Вера");

  await check("a new reader is marked “Читатель”, the owner “Администратор”", async () => {
    await vera.waitForSelector("#thread .c-composer textarea");
    await comment(vera, "Привет от Веры");
    await vera.waitForSelector("#thread .c-body:has-text('Привет от Веры') .role-reader:text('Читатель')");
    await vera.waitForSelector("#thread .c-body:has-text('Добро пожаловать') .role-owner");
  });
  await check("a name leads to the profile page", async () => {
    const href = await vera.getAttribute("#thread .c-body:has-text('Привет от Веры') a.c-name", "href");
    assert(href === "profile.html#" + veraUid, href);
  });
  await check("a reader does not see the Readers panel and cannot list readers", async () => {
    await vera.goto(BASE + "add.html#users");
    await vera.waitForSelector("[data-account] .account-btn");
    await vera.waitForTimeout(800);
    assert(await vera.$eval("#users", (el) => el.hidden), "panel hidden");
  });

  /* ---------- A published story makes a writer ---------- */
  const now = new Date();
  const body = "Жила-была история, длинная и терпеливая. ".repeat(12);
  await put("tales/" + TALE, { lang: "ru", genre: "fairy", title: "Сказка Веры", summary: "Короткая сказка о терпении и дороге домой.", body, sourceType: "own", sourceNote: "", uid: veraUid, authorName: "Вера", publishedAt: now, updatedAt: now, from: TALE, ai: false, place: "oaks" });
  await put("catalog/tales", { last: TALE, items: { [TALE]: { lang: "ru", genre: "fairy", title: "Сказка Веры", summary: "Короткая сказка о терпении и дороге домой.", uid: veraUid, authorName: "Вера", words: 60, publishedAt: now, updatedAt: now, ai: false, place: "oaks" } } });

  await check("the story page links the author's profile, marked “Писатель”", async () => {
    await vera.goto(BASE + "story.html#tale-" + TALE);
    await vera.waitForSelector(`.reader .meta .author a[href='profile.html#${veraUid}']:text('Вера')`, { timeout: 15000 });
    await vera.waitForSelector(".reader .meta .author .role-writer:text('Писатель')");
    await vera.locator(".reader .meta").first().screenshot({ path: `${SHOTS}/people-01-story-author.png` });
  });

  /* ---------- Profile pages ---------- */
  await check("someone else's profile: name, role, story, comments, no passport", async () => {
    await owner.goto(BASE + "profile.html#" + veraUid);
    await owner.waitForSelector("[data-profile-head] h1:text('Вера')", { timeout: 15000 });
    await owner.waitForSelector("[data-profile-head] .role-writer");
    await owner.waitForSelector("[data-profile] .card:has-text('Сказка Веры')");
    await owner.waitForSelector("[data-profile] .profile-comments .recent-text:text('Привет от Веры')");
    await owner.waitForSelector("[data-profile-head] a[href*='#users']"); // the team's link to the panel
    assert(!(await owner.$("#pp-stamps")), "passport hidden by default");
    assert(/Вера — JoJo ING/.test(await owner.title()), await owner.title());
    await owner.screenshot({ path: `${SHOTS}/people-02-profile.png`, fullPage: true });
  });
  await check("one's own page: “это вы”, edit button, passport only for them", async () => {
    await vera.evaluate(() => localStorage.setItem("jojo-stamps", JSON.stringify(["oaks"])));
    await vera.goto(BASE + "profile.html");
    await vera.waitForSelector("[data-profile-head] h1:has-text('Вера') .c-you", { timeout: 15000 });
    await vera.waitForSelector("[data-profile-head] [data-p=edit]");
    await vera.waitForSelector("#pp-stamps");
    await vera.waitForSelector(".profile-stamps .map-st.got");
    await vera.waitForSelector("[data-p=stamps]:text('Показывать всем')");
  });
  await check("the reader shows the stamps; others then see them", async () => {
    await vera.click("[data-p=stamps]");
    await vera.waitForSelector("[data-p=stamps]:text('Скрыть')");
    const u = await getDoc("users/" + veraUid), p = await getDoc("passport/" + veraUid);
    assert(u.showStamps.booleanValue === true && p && p.places.arrayValue.values[0].stringValue === "oaks", JSON.stringify([u, p]));
    await owner.reload();
    await owner.waitForSelector("#pp-stamps", { timeout: 15000 });
    await owner.waitForSelector(".profile-stamps .map-st.got");
  });
  await check("the edit button opens the profile dialog with “Моя страница”", async () => {
    await vera.click("[data-p=edit]");
    await vera.waitForSelector(".modal[open] #f-name");
    await vera.waitForSelector(".modal .profile-links a:text('Моя страница')");
    await vera.keyboard.press("Escape");
  });
  await check("an unknown reader's page says so", async () => {
    const p = await newPage();
    await p.goto(BASE + "profile.html#NoSuchReader0000000000");
    await p.waitForSelector("[data-profile] .profile-empty", { timeout: 15000 });
  });

  /* ---------- The Readers panel ---------- */
  await check("the panel lists readers with their marks and the total", async () => {
    await owner.goto(BASE + "add.html#users");
    await owner.waitForSelector("#users:not([hidden]) .user-row", { timeout: 15000 });
    await owner.waitForSelector("[data-users-total]:text('Всего зарегистрировано: 2')");
    assert((await owner.$$("#users .user-row")).length === 2, "two rows");
    await owner.waitForSelector("#users .user-row:has-text('Вера') .role-writer");
    await owner.waitForSelector("#users .user-row:has-text('Хозяин') .role-owner");
    assert(!(await owner.$("#users .user-row:has-text('Хозяин') [data-u]")), "no actions on oneself");
  });
  await check("search by the start of a name, any case", async () => {
    await owner.fill("#users-q", "вер");
    await owner.click("[data-users-go]");
    await owner.waitForSelector("#users .form-note:text('Результаты поиска «вер»')");
    assert((await owner.$$("#users .user-row")).length === 1, "one found");
  });
  await check("close comments from the panel, then open them again", async () => {
    await owner.click("#users .user-row:has-text('Вера') [data-u=mute]");
    await owner.fill("#users .user-form input[name=reason]", "Флуд в обсуждении");
    await owner.click("#users .user-form [type=submit]");
    await until(async () => !!(await getDoc("mutes/" + veraUid)), "mute written");
    await owner.waitForSelector("#users .user-row:has-text('Вера') .user-flag:has-text('Комментарии закрыты')");
    await owner.locator("#users").screenshot({ path: `${SHOTS}/people-03-panel.png` });
    await owner.click("#users .user-row:has-text('Вера') [data-u=unmute]");
    await until(async () => !(await getDoc("mutes/" + veraUid)), "mute lifted");
  });
  await check("a short reason is refused", async () => {
    await owner.click("#users .user-row:has-text('Вера') [data-u=ban]");
    await owner.fill("#users .user-form input[name=reason]", "x");
    await owner.click("#users .user-form [type=submit]");
    await owner.waitForSelector(".toast:has-text('причину')");
    assert(!(await getDoc("bans/" + veraUid)), "no ban");
    await owner.click("#users .user-form [data-u=cancel]");
  });
  await check("make a moderator from the panel: admins and the mark change together", async () => {
    await owner.click("#users .user-row:has-text('Вера') [data-u=makemod]");
    await owner.click("#users .user-form [type=submit]");
    await until(async () => !!(await getDoc("admins/" + veraUid)), "admin written");
    const r = await getDoc("roles/team");
    assert(r.members.mapValue.fields[veraUid].stringValue === "moderator", JSON.stringify(r));
    await owner.waitForSelector("#users .user-row:has-text('Вера') .role-moderator");
  });
  await check("the Team filter shows both", async () => {
    await owner.click("#users [data-filter=team]");
    await until(async () => (await owner.$$("#users .user-row")).length === 2, "two on the team");
  });
  await check("the new moderator's comments are marked “Модератор”", async () => {
    await vera.goto(BASE + "about.html");
    await vera.waitForSelector("#thread .c-body:has-text('Привет от Веры') .role-moderator:text('Модератор')", { timeout: 15000 });
    await vera.waitForSelector("#thread .c-body:has-text('Добро пожаловать') .role-owner:text('Администратор')");
    await vera.locator("#discussion").screenshot({ path: `${SHOTS}/people-04-marks.png` });
  });
  // counted from before the removal: the page must not try to put the lost mark back
  let markTries = 0;
  vera.on("console", (m) => { if (/role marks/.test(m.text())) markTries++; });
  await check("removing the moderator takes the mark off", async () => {
    await owner.click("#users .user-row:has-text('Вера') [data-u=removemod]");
    await owner.click("#users .user-form [type=submit]");
    await until(async () => !(await getDoc("admins/" + veraUid)), "admin removed");
    const r = await getDoc("roles/team");
    assert(!r.members.mapValue.fields[veraUid], JSON.stringify(r));
  });
  await check("the removed moderator's open page loses the team's tools and stops writing the marks", async () => {
    await vera.waitForSelector("#thread .c-body:has-text('Добро пожаловать') [data-c=hide]", { state: "detached" });
    await vera.waitForTimeout(3000);
    assert(markTries === 0, "refused writes: " + markTries);
    await vera.waitForSelector("#thread .c-composer textarea"); // still a reader, may write
  });

  /* ---------- Supporters ---------- */
  await check("without a Ko-fi page the support page waits and nothing links to it", async () => {
    const p = await newPage();
    const off = config.replace(/kofi: "[^"]*"/, 'kofi: ""');
    await p.context().route(/\/js\/config\.js(\?.*)?$/, (r) => r.fulfill({ contentType: "text/javascript", body: off }));
    await p.goto(BASE + "support.html");
    await p.waitForSelector("[data-kofi=monthly][aria-disabled=true]:text('Скоро откроется')");
    assert(!(await p.$("[data-kofi][href]")), "no payment links");
    assert(!(await p.isVisible("[data-support-book]")), "no book");
    assert(!(await p.$("footer a[href='support.html']")), "no footer link");
    await p.waitForSelector("[data-supporters-none]:not([hidden])");
    await p.goto(BASE + "story.html#story-101");
    await p.waitForSelector("[data-support-line]", { state: "attached" });
    assert(!(await p.isVisible("[data-support-line]")), "no line under stories");
    assert(!(await p.isVisible("[data-book]")), "no book under stories");
    await p.goto(BASE + "index.html");
    assert(!(await p.$("main a[href='support.html']")), "no request for support on the home page");
  });
  await check("with a Ko-fi page the buttons, footer and stories lead there", async () => {
    const p = await newPage();
    const on = config.replace(/kofi: "[^"]*"/, 'kofi: "https://ko-fi.com/jojotest/"').replace(/books: \{[^}]*\}/, 'books: { ru: "", en: "https://ko-fi.com/s/abc123", he: "" }');
    await p.context().route(/\/js\/config\.js(\?.*)?$/, (r) => r.fulfill({ contentType: "text/javascript", body: on }));
    await p.goto(BASE + "support.html");
    await p.waitForSelector("footer a[href='support.html']");
    assert(await p.getAttribute("[data-kofi=monthly]", "href") === "https://ko-fi.com/jojotest/tiers", "monthly");
    assert(await p.getAttribute("[data-kofi=once]", "href") === "https://ko-fi.com/jojotest", "once");
    await shot(p, "support-01-page");
    await p.click(".lang-switch [data-lang=he]");
    await p.waitForSelector("[data-kofi=monthly]:text('לתמיכה חודשית')");
    await p.waitForSelector("[data-support-book] [data-book-buy][href='https://ko-fi.com/jojotest/shop']:text('לרכישה')");
    assert(await p.getAttribute("[data-support-book] [data-book-cover]", "src") === "images/book/cover-he.jpg", "the Hebrew cover");
    await shot(p, "support-04-he");
    await p.click(".lang-switch [data-lang=ru]");
    await p.goto(BASE + "story.html#story-101");
    await p.waitForSelector("[data-support-line] a:text('Поддержать сайт')");
    // the book under a classic: the shop, or the product of the reader's language once config.js has it
    const buy = "[data-book-buy]:visible";
    assert(await p.getAttribute(buy, "href") === "https://ko-fi.com/jojotest/shop", "the shop");
    await shot(p, "book-01-ru");
    await p.click(".lang-switch [data-lang=en]");
    await p.waitForSelector(buy + ":text('Buy on Ko-fi')");
    assert(await p.getAttribute(buy, "href") === "https://ko-fi.com/s/abc123", "the English product");
    assert(await p.getAttribute("[data-book-cover]", "src") === "images/book/cover-en.jpg", "the English cover");
    await p.click(".lang-switch [data-lang=ru]");
    // classics added after the book are not in it
    await p.goto(BASE + "story.html#story-109");
    await p.waitForSelector("h1:text('Снежная женщина')");
    await p.waitForSelector("[data-support-line] a:text('Поддержать сайт')");
    assert(!(await p.isVisible("[data-book]")), "no book under a story the book does not hold");
    await p.goto(BASE + "index.html");
    await p.click("footer a[href='support.html']");
    await p.waitForURL(/support\.html/);
  });
  await check("the owner gives the mark for a month, then prolongs it", async () => {
    const end = async () => new Date((await getDoc("supporters/list")).members.mapValue.fields[veraUid].mapValue.fields.until.timestampValue);
    await owner.reload(); // the page is already add.html#users, on the Team filter
    await owner.click("#users .user-row:has-text('Вера') [data-u=support]", { timeout: 15000 });
    await owner.click("#users .user-form [type=submit]");
    await owner.waitForSelector("#users .user-row:has-text('Вера') .role-supporter:text('Хранитель')");
    const days = (await end() - Date.now()) / 86400e3;
    assert(days > 27 && days < 32, "about a month: " + days);
    await owner.click("#users .user-row:has-text('Вера') [data-u=support]:text('Продлить')");
    await owner.selectOption("#users .user-form select", "3");
    await owner.locator("#users").screenshot({ path: `${SHOTS}/support-03-panel.png` });
    await owner.click("#users .user-form [type=submit]");
    await until(async () => (await end() - Date.now()) / 86400e3 > 115, "four months");
    await owner.click("#users [data-filter=supporters]");
    await until(async () => (await owner.$$("#users .user-row")).length === 1, "one keeper");
  });
  await check("the mark, the ring and the thank-you list are seen by everyone", async () => {
    const p = await newPage();
    await p.goto(BASE + "support.html");
    await p.waitForSelector(`[data-supporters] a[href='profile.html#${veraUid}']:has-text('Вера') .is-supporter`, { timeout: 15000 });
    assert(!(await p.isVisible("[data-supporters-none]")), "the empty line is gone");
    await p.locator("#thanks").screenshot({ path: `${SHOTS}/support-06-thanks.png` });
    await p.goto(BASE + "profile.html#" + veraUid);
    await p.waitForSelector(".profile-head.is-supporter .avatar-lg.is-supporter", { timeout: 15000 });
    await p.waitForSelector(".profile-meta .role-supporter");
    await shot(p, "support-02-profile");
    await p.goto(BASE + "about.html");
    await p.waitForSelector("#thread .c-body:has-text('Привет от Веры') .role-supporter", { timeout: 15000 });
    assert(!(await p.$("#thread .c-body:has-text('Добро пожаловать') .role-supporter")), "only the keeper");
    await p.locator("#discussion").screenshot({ path: `${SHOTS}/support-05-comments.png` });
  });
  await check("the mark goes out by itself when its term is over", async () => {
    const f = (await getDoc("supporters/list")).members.mapValue.fields[veraUid].mapValue.fields;
    await put("supporters/list", { last: veraUid, members: { [veraUid]: { since: new Date(f.since.timestampValue), until: new Date(Date.now() - 60e3) } } });
    const p = await newPage();
    await p.goto(BASE + "profile.html#" + veraUid);
    await p.waitForSelector(".profile-meta .role-writer", { timeout: 15000 });
    await p.waitForTimeout(500);
    assert(!(await p.$(".role-supporter, .is-supporter")), "no mark");
    await owner.reload();
    await owner.click("#users [data-filter=supporters]");
    await owner.waitForSelector("#users .user-row:has-text('Вера') .user-sub:has-text('значок погас')");
  });
  await check("the owner takes the mark off", async () => {
    await owner.click("#users .user-row:has-text('Вера') [data-u=unsupport]");
    await owner.click("#users .user-form [type=submit]");
    await until(async () => !((await getDoc("supporters/list")).members.mapValue.fields || {})[veraUid], "mark removed");
    await owner.waitForSelector("#users .lede:text('Здесь пока никого нет.')");
  });

  /* ---------- One name, one reader ---------- */
  await check("a taken name in other letters is refused at sign-up", async () => {
    const n = await getDoc("names/вера");
    assert(n && n.uid.stringValue === veraUid, "Вера holds her name: " + JSON.stringify(n));
    const p = await newPage();
    await p.goto(BASE + "about.html");
    await p.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
    await p.click("[data-account] [data-act=signin]");
    await p.click(".modal [data-go=signup]");
    await p.fill("#f-name", "ВЕРА");
    await p.fill("#f-email", "vera2@example.com");
    await p.fill("#f-password", "secret123");
    await p.check(".modal input[name=agree]");
    await p.click(".modal [type=submit]");
    await p.waitForSelector(".modal [data-error]:has-text('уже занято')");
  });
  await check("renaming to a taken name is refused; a free one moves the name", async () => {
    await vera.goto(BASE + "about.html");
    await vera.waitForSelector("[data-account] .account-btn", { timeout: 15000 });
    await vera.click("[data-account] .account-btn");
    await vera.fill(".modal #f-name", "хозяин");
    await vera.click(".modal [type=submit]");
    await vera.waitForSelector(".modal [data-error]:has-text('уже занято')");
    await vera.fill(".modal #f-name", "Вера Лесная");
    await vera.click(".modal [type=submit]");
    await vera.waitForSelector(".modal [data-note]:has-text('Сохранено')");
    await until(async () => !(await getDoc("names/вера")) && !!(await getDoc("names/вера лесная")), "name moved");
    await vera.keyboard.press("Escape");
  });
  await check("shared names from before: the first reader gets it, the panel shows them", async () => {
    const early = new Date(Date.now() - 86400e3), later = new Date(Date.now() - 3600e3);
    await put("users/OldTwinOneAaaaaaaaaaaaaa", { name: "Близнец", avatar: "sigil-2", photoURL: null, createdAt: early });
    await put("users/OldTwinTwoBbbbbbbbbbbbbb", { name: "близнец", avatar: "sigil-3", photoURL: null, createdAt: later });
    await owner.evaluate(() => sessionStorage.setItem("jojo-names-claimed", ""));
    await owner.reload(); // the page is already add.html#users: reload it
    await until(async () => { const n = await getDoc("names/близнец"); return n && n.uid.stringValue === "OldTwinOneAaaaaaaaaaaaaa"; }, "the first one holds it", 15000);
    await owner.click("#users [data-filter=dupes]");
    await owner.waitForSelector("#users .user-row:has-text('близнец') .user-flag:has-text('Имя закреплено за другим')");
    await owner.waitForSelector("#users .user-row:has-text('Близнец') .user-sub:has-text('имя закреплено за ним')");
    assert((await owner.$$("#users .user-row")).length === 2, "two rows");
    await owner.locator("#users").screenshot({ path: `${SHOTS}/people-06-same-names.png` });
  });

  /* ---------- FAQ ---------- */
  await check("the team resets a name that breaks the rules; the reader picks another", async () => {
    await owner.goto(BASE + "add.html?user=" + veraUid + "#users");
    await owner.click("#users .user-row [data-u=resetname]");
    await owner.click("#users .user-form [type=submit]");
    await until(async () => /^Читатель \d{4}/.test((await getDoc("users/" + veraUid)).name.stringValue), "a neutral name");
    await until(async () => (await getDoc("names/" + encodeURIComponent("вера лесная"))).uid.stringValue === "off", "the old name is nobody's");
    await owner.waitForSelector("#users .user-row:has-text('Имя сброшено командой')");
    await vera.goto(BASE + "about.html");
    await vera.waitForSelector("#thread .c-body:has-text('Привет от Веры') .c-name:text-matches('^Читатель')");
    await vera.click("[data-account] .account-btn");
    await vera.waitForSelector(".modal .name-clash:has-text('сбросил ваше прежнее имя')");
    await vera.screenshot({ path: `${SHOTS}/people-name-reset.png` });
    await vera.fill(".modal #f-name", "Вера Лесная");
    await vera.click(".modal [data-form=profile] [type=submit]");
    await vera.waitForSelector(".modal [data-error]:not(:empty)");
    await vera.fill(".modal #f-name", "Верочка");
    await vera.click(".modal [data-form=profile] [type=submit]");
    await until(async () => { const u = await getDoc("users/" + veraUid); return u.name.stringValue === "Верочка" && !u.nameOff; }, "a new name, no notice");
  });
  await check("the FAQ opens and switches language", async () => {
    const p = await newPage();
    await p.goto(BASE + "faq.html");
    assert((await p.$$(".faq-item")).length >= 15, "questions");
    await p.click(".faq-item#marks summary");
    await p.waitForSelector(".faq-item#marks[open] p:has-text('Писатель')");
    await shot(p, "people-05-faq");
    await p.click(".lang-switch [data-lang=he]");
    await p.waitForSelector("h1:text('שאלות נפוצות')");
    await p.click(".lang-switch [data-lang=en]");
    await p.waitForSelector("h1:text('Frequently asked questions')");
    await p.waitForSelector("footer a[href='faq.html']:text('FAQ')");
  });

  console.log(consoleErrors.length ? "console errors:\n  " + [...new Set(consoleErrors)].join("\n  ") : "no console errors");
  if (consoleErrors.length) failed++;
} finally {
  await browser.close();
  server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
