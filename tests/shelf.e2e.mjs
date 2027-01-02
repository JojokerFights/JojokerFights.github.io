// End-to-end check of bookmarks, "continue reading", following authors, and chapters and formatting in stories.
// Run from tests/: npm run test:shelf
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
const PORT = 8769;
const BASE = `http://127.0.0.1:${PORT}/`;
const PROJECT = "demo-jojo";

// A copy of the site whose CSP also lets the pages reach the local emulators.
const SERVED = path.join(os.tmpdir(), "jojoing-test-shelf");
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
  /* ---------- A visitor: bookmarks and progress live in the browser ---------- */
  const guest = await newPage();
  await check("a visitor bookmarks a classic story and finds it in the catalog's bookmarks", async () => {
    await guest.goto(BASE + "story.html#story-101");
    await guest.waitForSelector("[data-bookmark-slot] [data-bookmark='story-101']", { timeout: 15000 });
    await guest.click("[data-bookmark-slot] [data-bookmark]");
    await guest.waitForSelector("[data-bookmark-slot] .bookmark.is-on:has-text('В закладках')");
    const saved = await guest.evaluate(() => JSON.parse(localStorage.getItem("jojo-shelf")));
    assert(saved[0] === "story-101", "stored " + JSON.stringify(saved));
    await guest.goto(BASE + "stories.html#shelf");
    await guest.waitForSelector("[data-catalog] .card[href='story-masque-of-the-red-death.html']");
    assert(await guest.locator("[data-catalog] .card").count() === 1, "only the bookmarked story");
    await shot(guest, "shelf-01-catalog");
  });
  await check("the reader keeps the place and offers to continue; home shows 'Continue reading'", async () => {
    await guest.goto(BASE + "story.html#story-102");
    await guest.waitForSelector("[data-reader] [data-text] p", { timeout: 15000 });
    await guest.evaluate(() => { const t = document.querySelector("[data-text]").getBoundingClientRect(); window.scrollTo(0, window.scrollY + t.top + t.height * 0.4); });
    await until(async () => { const r = await guest.evaluate(() => JSON.parse(localStorage.getItem("jojo-reading") || "{}")["story-102"]); return r && r.p > 0.2 && r.p < 0.9; }, "progress saved");
    // coming back later (a fresh visit opens at the top; a reload would restore the place itself)
    await guest.goto(BASE + "rules.html");
    await guest.goto(BASE + "story.html#story-102");
    await guest.waitForSelector("[data-resume]:not([hidden]) [data-resume-btn]:has-text('Продолжить с места')");
    await shot(guest, "shelf-02-resume");
    await guest.click("[data-resume-btn]");
    await until(async () => guest.evaluate(() => window.scrollY > 600), "scrolled back to the place");
    await guest.goto(BASE + "index.html");
    await guest.waitForSelector("[data-continue]:not([hidden]) .card[href='story-the-monkeys-paw.html'] .card-progress");
    await guest.locator("[data-continue]").scrollIntoViewIfNeeded();
    await shot(guest, "shelf-03-home");
  });

  const toEnd = (page) => page.evaluate(() => document.querySelector("[data-text]").scrollIntoView({ block: "end", behavior: "instant" }));
  const readKeys = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("jojo-read") || "[]"));
  await check("a story read to the end is marked as read; jumping to its end is not reading it", async () => {
    await guest.goto(BASE + "story.html#story-103");
    await guest.waitForSelector("[data-reader] [data-text] p", { timeout: 15000 });
    await toEnd(guest);
    await until(async () => guest.evaluate(() => (JSON.parse(localStorage.getItem("jojo-reading") || "{}")["story-103"] || {}).p >= 0.95), "progress saved");
    assert(!(await readKeys(guest)).includes("story-103"), "a jump to the end marked the story");
    // story-102 was left at 40-90%: its reader comes back for the rest
    await guest.evaluate(() => { const r = JSON.parse(localStorage.getItem("jojo-reading")); r["story-102"].p = 0.7; localStorage.setItem("jojo-reading", JSON.stringify(r)); });
    await guest.goto(BASE + "rules.html");
    await guest.goto(BASE + "story.html#story-102");
    await guest.waitForSelector("[data-resume]:not([hidden])");
    await toEnd(guest);
    await until(async () => (await readKeys(guest)).includes("story-102"), "marked as read");
  });
  await check("similar stories at the end: no story itself, alike ones only", async () => {
    await guest.waitForSelector("[data-related]:not([hidden]) .card");
    const hrefs = await guest.$$eval("[data-related] .card", (a) => a.map((x) => x.getAttribute("href")));
    assert(hrefs.length >= 1 && hrefs.length <= 3, "cards: " + hrefs.length);
    assert(!hrefs.includes("story-the-monkeys-paw.html"), "the story itself is listed");
    await guest.locator("[data-related]").scrollIntoViewIfNeeded();
    await shot(guest, "set1-related");
  });
  await check("the catalog marks read stories, hides them and brings them back", async () => {
    await guest.goto(BASE + "stories.html");
    const paw = "[data-catalog] .card[href='story-the-monkeys-paw.html']";
    await guest.waitForSelector(paw + " .read-badge:text('Прочитано')");
    assert(await guest.locator("[data-catalog] .read-badge").count() === 1, "one read story");
    const all = await guest.locator("[data-catalog] .card").count();
    await guest.check("#hide-read");
    assert(await guest.locator(paw).count() === 0, "the read story is hidden");
    assert(await guest.locator("[data-catalog] .card").count() === all - 1, "only it is hidden");
    await guest.waitForSelector("[data-results]:has-text('скрыто прочитанных: 1')");
    await guest.reload();
    await guest.waitForSelector("[data-catalog] .card");
    assert(await guest.isChecked("#hide-read") && await guest.locator(paw).count() === 0, "kept after a reload");
    await shot(guest, "set1-catalog");
    await guest.fill("#story-search", "лапа");
    await guest.waitForSelector("[data-empty]:not([hidden]) h3:text('Здесь вы всё прочитали')");
    await guest.click("[data-reset]");
    await guest.waitForSelector(paw);
  });
  await check("a random story follows the catalog's filters and prefers unread ones", async () => {
    await guest.evaluate(() => localStorage.setItem("jojo-read", JSON.stringify(window.JOJO_STORIES.filter((s) => s.genre === "dark" && s.id !== 105).map((s) => "story-" + s.id))));
    const left = await guest.evaluate(() => window.JOJO_STORIES.filter((s) => s.genre === "dark" && !JSON.parse(localStorage.getItem("jojo-read")).includes("story-" + s.id)).map((s) => "story-" + s.slug + ".html"));
    await guest.goto(BASE + "rules.html");
    await guest.goto(BASE + "stories.html#genre-dark");
    await guest.waitForSelector("[data-catalog] .card");
    const dark = await guest.$$eval("[data-catalog] .card", (a) => a.map((x) => x.getAttribute("href")));
    // (the stories' own pages are written by the build, which this copy of the site has not run)
    await guest.route(/\/story-[a-z-]+\.html$/, (r) => r.fulfill({ contentType: "text/html", body: "<title>story</title>" }));
    const expected = left.length ? left : dark;
    for (let i = 0; i < 4; i++) {
      await guest.goto(BASE + "stories.html#genre-dark");
      await guest.waitForSelector("[data-catalog] .card");
      await guest.click("button[data-random]");
      await guest.waitForURL(/\/story-[a-z-]+\.html$/);
      assert(expected.includes(guest.url().split("/").pop()), guest.url() + " is not one of " + expected);
    }
    await guest.goto(BASE + "index.html");
    await guest.click(".hero-links [data-random]");
    await guest.waitForURL(/\/story-[a-z-]+\.html$/);
    await guest.unroute(/\/story-[a-z-]+\.html$/);
    await guest.goto(BASE + "rules.html");
    await guest.evaluate(() => localStorage.setItem("jojo-read", "[]"));
  });
  await check("several drafts: the old one is kept, a new one is started, switched to and deleted", async () => {
    await guest.evaluate(() => localStorage.setItem("jojo-tale-draft", JSON.stringify({ title: "Старый черновик", body: "Раз два три", lang: "ru", genre: "myth" })));
    await guest.goto(BASE + "write.html");
    await guest.waitForSelector("#tale-form:not([hidden]) [data-drafts]:not([hidden])", { timeout: 15000 });
    assert(await guest.inputValue("#tf-title") === "Старый черновик", "the draft from before is open");
    assert(await guest.evaluate(() => localStorage.getItem("jojo-tale-draft")) === null, "moved to the new place");
    assert((await guest.textContent("[data-count]")).includes("слов: 3"), "words are counted");
    await guest.click("[data-draft-new]");
    assert(await guest.inputValue("#tf-title") === "" && await guest.inputValue("#tf-body") === "", "a new draft is empty");
    await guest.fill("#tf-title", "Вторая <b>история</b>");
    await guest.waitForSelector("[data-draft].is-now b:text('Вторая <b>история</b>')");
    assert(await guest.locator("[data-draft]").count() === 2, "two drafts");
    await shot(guest, "set1-drafts");
    await guest.reload();
    await guest.waitForSelector("[data-draft].is-now", { timeout: 15000 });
    assert(await guest.inputValue("#tf-title") === "Вторая <b>история</b>", "the open draft survives a reload");
    await guest.click("[data-draft]:not(.is-now) [data-draft-open]");
    assert(await guest.inputValue("#tf-body") === "Раз два три", "back to the first one");
    guest.once("dialog", (d) => d.accept());
    await guest.click("[data-draft]:not(.is-now) [data-draft-drop]");
    await until(async () => await guest.locator("[data-draft]").count() === 1, "deleted");
    assert(await guest.inputValue("#tf-title") === "Старый черновик", "the open one stays");
    guest.once("dialog", (d) => d.accept());
    await guest.click(".is-now [data-draft-drop]");
    await guest.waitForSelector("[data-drafts]", { state: "hidden" });
    assert(await guest.inputValue("#tf-title") === "", "the form is empty");
  });
  await check("the new parts fit a phone in Hebrew", async () => {
    const phone = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.addInitScript(() => { localStorage.setItem("jojo-lang", "he"); localStorage.setItem("jojo-read", '["story-102"]'); localStorage.setItem("jojo-draft-abcdef1", JSON.stringify({ at: 1, d: { title: "סיפור", body: "א ב", lang: "he" } })); });
    for (const [url, sel] of [["story.html#story-101", "[data-related]"], ["stories.html", ".catalog-tools"], ["write.html", "[data-drafts]"], ["index.html", ".hero-links"]]) {
      if (url === "index.html") await phone.clock.setFixedTime(new Date("2027-01-20T10:00:00Z")); // the New Year card hides the links on a phone
      await phone.goto(BASE + url);
      await phone.waitForSelector(sel + ":visible", { timeout: 15000 });
      await phone.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "start", behavior: "instant" }), sel);
      await phone.waitForTimeout(300);
      assert(!(await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), "sideways scroll on " + url);
      await shot(phone, "set1-he-" + url.split(".")[0]);
    }
    await phone.context().close();
  });

  /* ---------- Signed-in readers ---------- */
  const anna = await reader("Анна", "anna@example.com");
  const boris = await reader("Борис", "boris@example.com");
  const annaUid = await uidOf("Анна"), borisUid = await uidOf("Борис");

  await check("a reader's bookmarks are kept in shelf/{uid} and come back in another browser", async () => {
    await anna.goto(BASE + "story.html#story-103");
    await anna.waitForSelector("[data-bookmark-slot] [data-bookmark='story-103']", { timeout: 15000 });
    await anna.waitForSelector("[data-account] .account-btn");
    await anna.click("[data-bookmark-slot] [data-bookmark]");
    await until(async () => { const d = await getDoc("shelf/" + annaUid); return d && JSON.stringify(d).includes("story-103"); }, "shelf saved");
    const other = await newPage();
    await other.goto(BASE + "stories.html");
    await other.click("[data-account] [data-act=signin]");
    await other.fill(".modal #f-email", "anna@example.com");
    await other.fill(".modal #f-password", "secret123");
    await other.click(".modal [type=submit]");
    await other.waitForSelector("[data-account] .account-btn");
    await other.goto(BASE + "stories.html#shelf");
    await other.waitForSelector("[data-catalog] .card[href='story-vasilisa-the-beautiful.html']");
    await other.context().close();
  });

  const TALE = "TaleOfAnnaTaleOfAn01", TALE2 = "TaleOfAnnaTaleOfAn02";
  const tale = (title, at) => ({ uid: annaUid, authorName: "Анна", lang: "ru", genre: "myth", title, summary: "Короткая сказка Анны для проверки.", body: "Жила-была ".repeat(60), sourceType: "own", sourceNote: "", ai: false, place: "", publishedAt: at, updatedAt: at, from: "x" });
  const entry = (title, at) => ({ lang: "ru", genre: "myth", title, summary: "Короткая сказка Анны для проверки.", uid: annaUid, authorName: "Анна", words: 60, publishedAt: at, updatedAt: at, ai: false, place: "" });
  const first = new Date(Date.now() - 3600e3);

  await check("a reader follows an author from the story page and from the profile", async () => {
    await put("tales/" + TALE, tale("Сказка Анны", first));
    await put("catalog/tales", { last: TALE, items: { [TALE]: entry("Сказка Анны", first) } });
    await boris.goto(BASE + "story.html#tale-" + TALE);
    await boris.waitForSelector("[data-reader] h1:text('Сказка Анны')", { timeout: 15000 });
    await boris.click(`[data-follow='${annaUid}']`);
    await boris.waitForSelector(`[data-follow='${annaUid}'].is-on:has-text('Вы подписаны')`);
    await until(async () => { const d = await getDoc("follows/" + borisUid); return d && JSON.stringify(d).includes(annaUid); }, "follow saved");
    await boris.goto(BASE + "profile.html#" + annaUid);
    await boris.waitForSelector(`.profile-follow [data-follow='${annaUid}'].is-on`, { timeout: 15000 });
    await shot(boris, "shelf-04-profile");
    await anna.goto(BASE + "profile.html");
    await anna.waitForSelector("[data-profile-head] h1:has-text('Анна')", { timeout: 15000 });
    assert(await anna.locator("[data-follow]").count() === 0, "no follow button on one's own profile");
  });
  await check("a followed author's new story rings the bell", async () => {
    const now = new Date();
    await put("tales/" + TALE2, tale("Вторая сказка Анны", now));
    await put("catalog/tales", { last: TALE2, items: { [TALE]: entry("Сказка Анны", first), [TALE2]: entry("Вторая сказка Анны", now) } });
    await boris.goto(BASE + "rules.html");
    await boris.waitForSelector("[data-account] .bell-badge:text('1')", { timeout: 15000 });
    await boris.click("[data-account] .bell-btn");
    await boris.waitForSelector(`.modal .bell-item a[href='tale-${TALE2}.html']`);
    assert(!(await boris.isVisible(`.modal .bell-item a[href='tale-${TALE}.html']`)), "the story from before the follow is not news");
    await shot(boris, "shelf-05-bell");
    await boris.keyboard.press("Escape");
  });
  /* ---------- Chapters and formatting ---------- */
  const TALE3 = "TaleOfAnnaChapters03";
  await check("a story with chapters gets a table of contents, quotes, breaks and safe inline marks", async () => {
    const body = ["## Глава первая", "Жила-была **смелая** девочка и *тихий* кот. " + "Слова ".repeat(40), "> Письмо из-за моря.", "> Вторая строка письма.", "* * *",
      "Текст <img src=x onerror=alert(1)> и *курсив <b>не тег</b>*.", "## Глава вторая", "Конец ".repeat(400), "## Глава третья", "Эпилог."].join("\n");
    const at = new Date(Date.now() - 1800e3);
    await put("tales/" + TALE3, Object.assign(tale("Сказка с главами", at), { body }));
    await boris.goto(BASE + "story.html#tale-" + TALE3);
    await boris.waitForSelector("[data-toc]:not([hidden]) [data-go-chapter='2']", { timeout: 15000 });
    assert(await boris.locator("[data-toc] li").count() === 3, "three chapters");
    assert((await boris.innerText("[data-toc] li:first-child")).trim() === "Глава первая", "chapter title");
    assert(await boris.locator("[data-text] strong:text('смелая')").count() === 1, "bold");
    assert(await boris.locator("[data-text] em:text('тихий')").count() === 1, "italic");
    assert(await boris.locator("[data-text] blockquote p").count() === 2, "a quote of two lines");
    assert(await boris.locator("[data-text] hr.story-break").count() === 1, "scene break");
    assert(await boris.locator("[data-text] img, [data-text] b").count() === 0, "no HTML from the text");
    assert((await boris.innerText("[data-text]")).includes("<img src=x"), "tags shown as text");
    await shot(boris, "format-01-toc");
    await boris.evaluate(() => window.scrollBy(0, 560));
    await shot(boris, "format-03-text");
    await boris.click("[data-go-chapter='2']");
    await until(async () => boris.evaluate(() => { const r = document.querySelector("[data-chapter='2']").getBoundingClientRect(); return r.top >= 0 && r.top < 200; }), "scrolled to chapter 3");
    await boris.goto(BASE + "story.html#tale-" + TALE);
    await boris.waitForSelector("[data-reader] h1:text('Сказка Анны')");
    assert(await boris.isHidden("[data-toc]"), "no contents for a story without chapters");
    await boris.goto(BASE + "story.html#story-102");
    await boris.waitForSelector("[data-text] hr.story-break", { timeout: 15000 });
  });
  await check("the form's buttons type the markup and the preview shows it", async () => {
    await anna.goto(BASE + "write.html");
    await anna.waitForSelector("#tf-body:not([disabled])", { timeout: 15000 });
    await anna.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("jojo-draft-")).forEach((k) => localStorage.removeItem(k)));
    await anna.fill("#tf-body", "");
    await anna.click("[data-fmt=chapter]");
    await anna.keyboard.type("Жили-были старик со старухой.");
    // select "старик" and make it bold, then the same word italic with Ctrl+I after undoing bold
    await anna.evaluate(() => { const f = document.querySelector("#tf-body"); const i = f.value.indexOf("старик"); f.setSelectionRange(i, i + 6); });
    await anna.click("[data-fmt=bold]");
    let v = await anna.inputValue("#tf-body");
    assert(v === "## Глава 1\nЖили-были **старик** со старухой.", "bold: " + JSON.stringify(v));
    await anna.click("[data-fmt=bold]");
    v = await anna.inputValue("#tf-body");
    assert(v === "## Глава 1\nЖили-были старик со старухой.", "bold undone: " + JSON.stringify(v));
    await anna.press("#tf-body", "Control+i");
    v = await anna.inputValue("#tf-body");
    assert(v.includes("*старик*"), "italic: " + JSON.stringify(v));
    await anna.evaluate(() => { const f = document.querySelector("#tf-body"); f.setSelectionRange(f.value.length, f.value.length); });
    await anna.click("[data-fmt=break]");
    await anna.keyboard.type("Другая сцена.");
    await anna.click("[data-fmt=quote]");
    v = await anna.inputValue("#tf-body");
    assert(/\n\* \* \*\n> Другая сцена\.$/.test(v), "break and quote: " + JSON.stringify(v));
    await anna.click("[data-preview-open]");
    await anna.waitForSelector("[data-preview-body] .story-chapter:text('Глава 1')");
    assert(await anna.locator("[data-preview-body] em:text('старик')").count() === 1, "italic in the preview");
    assert(await anna.locator("[data-preview-body] blockquote").count() === 1, "quote in the preview");
    await anna.locator(".fmt-bar").scrollIntoViewIfNeeded();
    await anna.click(".fmt-help summary");
    await shot(anna, "format-02-form");
  });

  /* ---------- Series, tags and warnings, "about me" ---------- */
  const vera = await reader("Вера", "vera@example.com"), veraUid = await uidOf("Вера");
  const SERIES = "Хроники <b>Анны</b>";
  let part3 = "";
  await check("the form offers the author's series and the next part number, and keeps tags and warnings", async () => {
    const two = new Date(Date.now() - 1200e3);
    await put("tales/" + TALE, Object.assign(tale("Сказка Анны", first), { series: SERIES, part: 1, tags: ["magic"] }));
    await put("tales/" + TALE2, Object.assign(tale("Вторая сказка Анны", two), { series: SERIES, part: 2 }));
    await put("catalog/tales", { last: TALE2, items: { [TALE]: Object.assign(entry("Сказка Анны", first), { series: SERIES, part: 1, tags: ["magic"] }), [TALE2]: Object.assign(entry("Вторая сказка Анны", two), { series: SERIES, part: 2 }) } });
    await put("admins/" + veraUid, { role: "moderator" });
    await anna.goto(BASE + "write.html");
    await anna.waitForSelector("#tf-series-list option", { state: "attached", timeout: 15000 });
    await anna.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("jojo-draft-")).forEach((k) => localStorage.removeItem(k)));
    await anna.reload();
    await anna.waitForSelector("#tf-series-list option", { state: "attached", timeout: 15000 });
    await anna.fill("#tf-series", SERIES.toLowerCase());
    await anna.press("#tf-series", "Tab");
    assert(await anna.inputValue("#tf-part") === "3", "the next part is offered: " + await anna.inputValue("#tf-part"));
    await anna.fill("#tf-series", SERIES);
    await anna.fill("#tf-part", "2");
    await anna.fill("#tf-title", "Третья сказка Анны");
    await anna.fill("#tf-summary", "Третья часть хроник для проверки цикла.");
    await anna.fill("#tf-body", "Долго ли, коротко ли шла Анна. ".repeat(20));
    await anna.check("input[name=sourceType][value=own]", { force: true });
    await anna.check("input[name=ai][value=no]", { force: true });
    await anna.check("input[name=rights]");
    for (const x of ["dragons", "road", "winter", "magic", "love"]) await anna.check(`[data-pick=tags] input[value=${x}]`);
    assert(await anna.isDisabled("[data-pick=tags] input[value=humor]"), "no sixth tag");
    await anna.uncheck("[data-pick=tags] input[value=love]");
    assert(await anna.isEnabled("[data-pick=tags] input[value=humor]"), "room for another tag");
    await anna.check("[data-pick=warns] input[value=death]");
    await anna.locator("[data-pick=tags]").scrollIntoViewIfNeeded();
    await shot(anna, "series-01-form");
    await anna.click("[data-send]");
    await anna.waitForSelector("[data-error]:has-text('уже есть часть 2')");
    await anna.fill("#tf-part", "3");
    await anna.reload(); // the draft keeps it all
    await anna.waitForSelector("#tf-series-list option", { state: "attached", timeout: 15000 });
    assert(await anna.inputValue("#tf-part") === "3" && await anna.isChecked("[data-pick=warns] input[value=death]"), "the draft keeps the part and the warning");
    await anna.click("[data-preview-open]");
    await anna.waitForSelector("[data-preview-body] .story-warns:has-text('смерть близких')");
    await anna.click("[data-send]");
    await until(async () => (await listDocs("submissions")).length === 1, "submission saved");
    const sub = (await listDocs("submissions"))[0];
    part3 = sub.id;
    assert(sub.series === SERIES && sub.part === "3" && sub.tags.join() === "dragons,magic,road,winter" && sub.warns.join() === "death", JSON.stringify(sub));
  });
  await check("published: the list of parts, the way to the next one, tags lead to the catalog, the series name is text", async () => {
    await vera.goto(BASE + "add.html#queue");
    await vera.waitForSelector(`[data-queue] [data-sub='${part3}']:has-text('часть 3'):has-text('смерть близких') .tag:text('Драконы')`, { timeout: 15000 });
    await vera.click(`[data-queue] [data-tale-act=publish][data-id='${part3}']`);
    await until(async () => { const d = await getDoc("tales/" + part3); return d && d.part.integerValue === "3"; }, "published with its part");
    await boris.goto(BASE + "story.html#tale-" + TALE);
    await boris.waitForSelector("[data-series] summary:has-text('часть 1 из 3')", { timeout: 15000 });
    await boris.click("[data-series] summary");
    assert(await boris.locator("[data-series] li").count() === 3 && await boris.locator("[data-series] [aria-current=page]:text('Сказка Анны')").count() === 1, "three parts, this one marked");
    assert(await boris.locator("[data-series] b b").count() === 0 && (await boris.innerText("[data-series] summary")).includes("<b>Анны</b>"), "no HTML from the series name");
    await shot(boris, "series-02-story");
    assert((await boris.getAttribute("[data-next-part] a", "href")) === `tale-${TALE2}.html`, "the next part after the text");
    assert((await boris.innerText("[data-pager] .next .dir")).toLowerCase() === "следующая часть", "and in the pager");
    assert(await boris.locator("[data-related] .card-series").count() === 0, "the other parts are not among the similar ones");
    await boris.goto(BASE + "story.html#tale-" + part3);
    await boris.waitForSelector("[data-warns]:has-text('смерть близких')", { timeout: 15000 });
    assert(await boris.isHidden("[data-next-part]"), "the last part has no next one");
    await boris.click("[data-tags] a:text('Драконы')");
    await boris.waitForSelector(`[data-catalog] .card[href='tale-${part3}.html'] .card-series:has-text('часть 3')`, { timeout: 15000 });
    assert(await boris.inputValue("#story-tag") === "dragons" && await boris.locator("[data-catalog] .card").count() === 2, "the part and the classic about a dragon");
    await boris.locator(".catalog-tools").scrollIntoViewIfNeeded();
    await shot(boris, "series-03-catalog");
    await boris.selectOption("#story-tag", "all");
    await until(async () => !boris.url().includes("tag-"), "the address drops the tag");
  });
  await check("a moderator corrects the tags, not the series", async () => {
    await vera.goto(BASE + "write.html#fix-" + part3);
    await vera.waitForSelector("[data-pick=tags] input[value=dragons]:checked", { timeout: 15000, state: "attached" });
    assert(await vera.evaluate(() => document.querySelector("#tf-series").readOnly && document.querySelector("#tf-part").readOnly), "the series is read-only");
    await vera.uncheck("[data-pick=tags] input[value=winter]");
    await vera.uncheck("[data-pick=warns] input[value=death]");
    await vera.fill("#tf-fix", "Это не зимняя история");
    await vera.click("[data-send]");
    await vera.waitForURL(/story\.html/);
    const d = await getDoc("tales/" + part3), c = (await getDoc("catalog/tales")).items.mapValue.fields[part3].mapValue.fields;
    assert(!("warns" in d) && !("warns" in c) && d.tags.arrayValue.values.length === 3 && c.tags.arrayValue.values.length === 3, "corrected in the story and the catalog");
  });
  await check("about me: written in the profile, reported, cleared by the team, the reader is told", async () => {
    await anna.goto(BASE + "profile.html");
    await anna.click("[data-p=edit]");
    await anna.fill("#f-about", "Пишу сказки <i>на ночь</i>.\nЧитаю всё подряд.");
    await anna.click(".modal [data-form=profile] [type=submit]");
    await anna.waitForSelector(".modal [data-note]:has-text('Сохранено')");
    await anna.keyboard.press("Escape");
    await anna.waitForSelector(".profile-about:has-text('<i>на ночь</i>')");
    await shot(anna, "about-01-profile");
    await boris.goto(BASE + "profile.html#" + annaUid);
    await boris.click("[data-act=aboutReport]", { timeout: 15000 });
    await boris.check(".modal input[value=spam]");
    await boris.click(".modal [type=submit]");
    await boris.waitForSelector(".profile-about .photo-reported");
    await vera.goto(BASE + "add.html#reports");
    await vera.waitForSelector("#reports .report-item:has-text('Анна'):has-text('Читаю всё подряд')", { timeout: 15000 });
    vera.once("dialog", (d) => d.accept());
    await vera.click("#reports [data-act=aboutClear]");
    await until(async () => !("about" in (await getDoc("users/" + annaUid))) && !(await listDocs("aboutReports")).length, "the text and the report are gone");
    await vera.waitForSelector("[data-team-log] .log-item:has-text('Пишу сказки')");
    await anna.reload();
    await anna.click("[data-p=edit]");
    await anna.waitForSelector("#f-about-hint:has-text('нарушал правила')");
    await anna.fill("#f-about", "Пишу сказки.");
    await anna.click(".modal [data-form=profile] [type=submit]");
    await until(async () => { const u = await getDoc("users/" + annaUid); return u.about && !u.aboutOff; }, "a new text, no notice");
    await anna.keyboard.press("Escape");
  });
  await check("series, tags and the form fit a phone in Hebrew", async () => {
    const phone = await newPage({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true });
    for (const url of ["story.html?lang=he#tale-" + TALE, "write.html?lang=he", "stories.html?lang=he#tag-magic", "profile.html?lang=he#" + annaUid]) {
      await phone.goto(BASE + url);
      await phone.waitForSelector(url[1] === "t" && url.startsWith("story.") ? "[data-series] summary" : url.startsWith("write") ? ".tf-pick" : url.startsWith("stories") ? ".card-series" : ".profile-about", { timeout: 15000 });
      if (url.startsWith("story.")) await phone.click("[data-series] summary");
      assert(!(await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), "no sideways scroll: " + url);
      if (url.startsWith("write")) await phone.locator("[data-pick=tags]").scrollIntoViewIfNeeded();
      await shot(phone, "series-phone-" + url.split(/[.?]/)[0]);
    }
    await phone.context().close();
  });

  await check("unfollowing works and the bookmark fits the phone", async () => {
    await boris.goto(BASE + "profile.html#" + annaUid);
    await boris.click(`.profile-follow [data-follow='${annaUid}']`);
    await boris.waitForSelector(`.profile-follow [data-follow='${annaUid}']:not(.is-on)`);
    await until(async () => { const d = await getDoc("follows/" + borisUid); return d && !JSON.stringify(d).includes(annaUid); }, "unfollow saved");
    const phone = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.goto(BASE + "story.html#story-101");
    await phone.waitForSelector("[data-bookmark-slot] [data-bookmark]", { timeout: 15000 });
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert(!overflow, "no sideways scroll");
    await shot(phone, "shelf-06-phone");
  });

  console.log(consoleErrors.length ? "console errors:\n  " + [...new Set(consoleErrors)].join("\n  ") : "no console errors");
  if (consoleErrors.length) failed++;
} finally {
  await browser.close();
  server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
