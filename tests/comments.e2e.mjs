// End-to-end check of accounts and comments against the Firebase emulators.
// Run from tests/: npm run test:comments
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
const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}/`;
const PROJECT = "demo-jojo";

// A copy of the site whose CSP also lets the pages reach the local emulators.
const SERVED = path.join(os.tmpdir(), "jojoing-test-comments");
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

try {
  /* ---------- A visitor ---------- */
  const alice = await newPage();
  globalThis.dumpPage = alice;
  await alice.goto(BASE + "story.html#story-101");
  await check("visitor sees a sign-in button", async () => {
    await alice.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
  });
  await check("thread loads empty with a sign-in gate", async () => {
    await alice.waitForSelector("#thread .c-gate");
    await alice.waitForSelector("#thread .c-empty:text('Пока никто не написал')");
  });
  await check("story like is a live button with 0", async () => {
    const txt = await alice.textContent("[data-like-story=story-101]");
    assert(txt.trim() === "0", "got " + txt);
  });
  await check("visitor liking opens sign-in", async () => {
    await alice.click("[data-like-story=story-101]");
    await alice.waitForSelector(".modal[open] h2:text('Вход')");
    await shot(alice, "01-signin");
    await alice.keyboard.press("Escape");
  });

  /* ---------- Sign up ---------- */
  await check("sign-up validation", async () => {
    await alice.click("[data-account] [data-act=signin]");
    await alice.click(".modal [data-go=signup]");
    await alice.click(".modal [type=submit]");
    const err = await alice.textContent(".modal [data-error]");
    assert(/2 до 40/.test(err), "error: " + err);
    await alice.fill("#f-name", "Алиса");
    await alice.fill("#f-email", "alice@example");
    await alice.click(".modal [type=submit]");
    assert(/email/.test(await alice.textContent(".modal [data-error]")), "email error");
    await alice.fill("#f-email", "alice@example.com");
    await alice.fill("#f-password", "short");
    await alice.click(".modal [type=submit]");
    assert(/8/.test(await alice.textContent(".modal [data-error]")), "password error");
    await alice.fill("#f-password", "secret123");
    await alice.click(".modal [type=submit]");
    assert(/примите/.test(await alice.textContent(".modal [data-error]")), "agree error");
    await shot(alice, "02-signup-errors");
    await alice.check(".modal input[name=agree]");
    await alice.click(".modal [type=submit]");
    await alice.waitForSelector(".modal h2:text('Подтвердите email')");
    assert((await alice.textContent(".modal .modal-email")).includes("alice@example.com"), "email shown");
    await shot(alice, "03-verify");
  });
  await check("unconfirmed: header dot and verify gate", async () => {
    await alice.waitForSelector("[data-account] .account-dot");
    await alice.waitForSelector("#thread .c-gate:has-text('Подтвердите email')");
  });
  await check("'I confirmed' before confirming says not yet", async () => {
    await alice.click(".modal [type=submit]");
    await alice.waitForSelector(".modal [data-error]:text-matches('ещё не подтверждён')");
  });
  await check("after the link, 'I confirmed' unlocks writing", async () => {
    await verifyEmail("alice@example.com");
    await alice.click(".modal [type=submit]");
    await alice.waitForSelector(".modal", { state: "hidden" });
    await alice.waitForSelector("#thread .c-composer textarea");
    assert(!(await alice.$("[data-account] .account-dot")), "dot gone");
  });

  /* ---------- Comments ---------- */
  await check("a new reader is told links come a day after sign-up", async () => {
    await alice.fill("#thread .c-composer textarea", "Смотрите https://example.com");
    await alice.click("#thread .c-composer [type=submit]");
    await alice.waitForSelector("#thread .c-composer .c-hint.c-error:text('через сутки')");
    await alice.screenshot({ path: `${SHOTS}/links-new-reader.png` });
    assert(!(await alice.$("#thread .c-list .c-text")), "the comment went out");
    await alice.fill("#thread .c-composer textarea", "");
  });
  await check("post a comment", async () => {
    await alice.fill("#thread .c-composer textarea", "Первый комментарий!\nВторая строка.");
    await alice.click("#thread .c-composer [type=submit]");
    await alice.waitForSelector("#thread .c-list .c-text:text('Первый комментарий!')");
    await alice.waitForFunction(() => document.querySelector("#thread .c-composer textarea").value === "");
    assert((await alice.textContent("#thread .c-count")) === "1 комментарий", "count");
    assert((await alice.textContent("#thread .c-name")) === "Алиса", "name");
  });
  await check("second comment right away is held back", async () => {
    await alice.fill("#thread .c-composer textarea", "Ещё один");
    await alice.click("#thread .c-composer [type=submit]");
    await alice.waitForSelector("#thread .c-composer .c-hint:text-matches('Подождите \\\\d+ с')");
  });
  await check("like and unlike a comment", async () => {
    await alice.click("#thread .c-like");
    await alice.waitForSelector("#thread .c-like[aria-pressed=true]:text('1')");
    // The button is disabled while the like is saved; click waits until it is enabled again.
    await alice.click("#thread .c-like");
    await alice.waitForSelector("#thread .c-like[aria-pressed=false]:not([disabled])");
    await alice.click("[data-like-story=story-101]");
    await alice.waitForSelector("[data-like-story=story-101][aria-pressed=true]");
    await alice.click("[data-like-story=story-101]");
    await alice.waitForSelector("[data-like-story=story-101][aria-pressed=false]:not([disabled])");
  });
  await check("like the story", async () => {
    await alice.click("[data-like-story=story-101]");
    await alice.waitForSelector("[data-like-story=story-101][aria-pressed=true]:text('1')");
    const doc = await getDoc("stories/story-101");
    assert(doc && doc.likes.integerValue === "1" && !doc.likedBy, "count stored: " + JSON.stringify(doc));
    const lists = await listDocs("likes");
    assert(lists.length === 1 && JSON.stringify(lists[0].stories) === '["story-101"]', "reader's list: " + JSON.stringify(lists));
    // who liked is private: a visitor's page reads the count, never the list
    const peek = (await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/likes/${lists[0].id}`)).status;
    assert(peek === 403, "likes list hidden from others: " + peek);
  });
  await check("edit a comment", async () => {
    await alice.click("#thread .c-act:text('Изменить')");
    await alice.fill("#thread .c-list textarea", "Первый комментарий (исправлен)");
    await alice.click("#thread .c-list [type=submit]");
    await alice.waitForSelector("#thread .c-text:text('Первый комментарий (исправлен)')");
    await alice.waitForSelector("#thread .c-edited");
  });
  await check("the draft survives a live update", async () => {
    // the unsent "Ещё один" from before is still in the composer
    assert((await alice.inputValue("#thread .c-composer textarea")) === "Ещё один", "draft kept");
  });

  /* ---------- A second reader replies ---------- */
  const bob = await newPage();
  await bob.goto(BASE + "story.html#story-101");
  await bob.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
  await check("second reader signs up and replies", async () => {
    await signUp(bob, "Боб", "bob@example.com", "secret456");
    await verifyEmail("bob@example.com");
    // The site may notice the confirmation on its own and close the dialog first.
    await bob.click(".modal [type=submit]", { timeout: 4000 }).catch(() => {});
    await bob.waitForSelector(".modal", { state: "hidden" });
    await bob.waitForSelector("#thread .c-text:text('Первый комментарий (исправлен)')");
    await bob.click("#thread .c-act:text('Ответить')");
    await bob.fill("#thread .c-reply-form textarea", "Отличное начало!");
    await bob.click("#thread .c-reply-form [type=submit]");
    await bob.waitForSelector("#thread .c-replies .c-text:text('Отличное начало!')");
  });
  await check("a comment sent before the new profile is ready waits for it", async () => {
    const vera = await newPage();
    // A slow connection: every write to the database leaves the browser 0.7 s late.
    await vera.route(/Firestore\/Write\/channel/, async (r) => { await new Promise((ok) => setTimeout(ok, 700)); await r.continue().catch(() => {}); });
    await vera.goto(BASE + "story.html#story-103");
    await vera.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
    await signUp(vera, "Вера", "vera@example.com", "secret789");
    await verifyEmail("vera@example.com");
    await vera.click(".modal [type=submit]", { timeout: 4000 }).catch(() => {});
    await vera.waitForSelector(".modal", { state: "hidden" });
    await vera.fill("#thread .c-composer textarea", "Сразу после регистрации");
    await vera.click("#thread .c-composer [type=submit]");
    await vera.waitForSelector("#thread .c-list .c-text:text('Сразу после регистрации')");
    // the comment shows at once and is saved a little later
    await vera.waitForFunction(() => document.querySelector("#thread .c-composer textarea").value === "");
    assert((await vera.textContent("#thread .c-list .c-name")) === "Вера", "the name she chose");
    assert(await uidOf("Вера"), "profile saved under the chosen name");
    await vera.context().close();
  });
  await check("a reload right after signing up keeps the chosen name", async () => {
    const gleb = await newPage();
    await gleb.goto(BASE + "add.html");
    await gleb.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
    // the page never gets to save the profile before the reload
    await gleb.route(/documents:commit/, (r) => r.abort());
    await signUp(gleb, "Глеб", "g.surname@example.com", "secret789");
    await gleb.unroute(/documents:commit/);
    await gleb.reload();
    await gleb.waitForSelector("[data-account] .account-btn[title='Глеб']");
    assert(await uidOf("Глеб"), "profile saved under the chosen name");
    await gleb.context().close();
  });
  await check("the reply appears live for the first reader", async () => {
    await alice.waitForSelector("#thread .c-replies .c-text:text('Отличное начало!')");
    assert((await alice.textContent("#thread .c-count")) === "2 комментария", "count 2");
    await shot(alice, "04-thread");
  });
  await check("other readers cannot edit or delete", async () => {
    const acts = await bob.$$eval("#thread .c-list > .c-item > .c-body .c-act", (b) => b.map((x) => x.textContent));
    assert(!acts.includes("Изменить") && !acts.includes("Удалить"), acts.join(","));
  });
  await check("story-102 has its own thread", async () => {
    await bob.click(".pager .next");
    await bob.waitForSelector("#thread .c-empty:text('Пока никто не написал')");
    await bob.goBack();
    await bob.waitForSelector("#thread .c-text:text('Отличное начало!')");
  });

  /* ---------- Moderation ---------- */
  await check("moderator hides and restores", async () => {
    await makeAdmin(await uidOf("Боб"));
    await bob.reload();
    await bob.waitForSelector("#thread .c-mod:text('Скрыть')");
    await bob.click("#thread .c-mod:text('Скрыть')");
    await alice.waitForSelector("#thread .c-gone:text('Комментарий скрыт модератором.')");
    const top = (await listComments()).find((c) => c.uid !== undefined && c.text === "" && c.hidden === true);
    assert(top, "hidden in db with text wiped");
    const log = await getDoc("modlog/" + top.id);
    assert(log && log.text.stringValue === "Первый комментарий (исправлен)", "modlog has the text");
    await shot(bob, "05-moderator");
    await bob.click("#thread .c-gone .link-btn");
    await alice.waitForSelector("#thread .c-text:text('Первый комментарий (исправлен)')");
  });
  await check("moderator silences in the comments, with a term and a reason", async () => {
    await bob.click("#thread .c-mod:text('Заблокировать')");
    const terms = await bob.$$eval("#thread form[data-sanction] select[name=term] option", (o) => o.map((x) => x.value).join());
    assert(terms === "24", "a moderator blocks for 24 hours only: " + terms);
    await bob.click("#thread .c-mod:text('Заглушить')");
    await bob.waitForSelector("#thread form[data-sanction] select[name=term]");
    await bob.click("#thread form[data-sanction] .btn-danger");
    await bob.waitForSelector("#thread form[data-sanction] .c-error:text('причину')");
    await bob.fill("#thread form[data-sanction] textarea", "Флуд в обсуждении");
    await bob.selectOption("#thread form[data-sanction] select[name=term]", "168");
    await bob.locator("#thread .c-list > .c-item > .c-body").first().screenshot({ path: `${SHOTS}/05c-silence-form.png` });
    await bob.click("#thread form[data-sanction] .btn-danger");
    await alice.waitForSelector("#thread .c-gate:has-text('Модератор закрыл вам комментарии до')");
    await alice.waitForSelector("#thread .c-gate:has-text('Причина: Флуд в обсуждении')");
    assert(!(await alice.$("#thread [data-c=reply]")), "no reply button while silenced");
    const mute = (await listDocs("mutes"))[0];
    assert(mute && mute.reason === "Флуд в обсуждении", "mutes/{uid} written");
    const days = (Date.parse(mute.until) - Date.now()) / 86400e3;
    assert(days > 6.9 && days < 7.1, "silenced for 7 days, got " + days);
    await alice.locator("#thread .c-new").screenshot({ path: `${SHOTS}/05b-silenced.png` });
  });
  await check("the panel lists the silence and lifts it, with the log", async () => {
    const panel = await bob.context().newPage();
    await panel.goto(BASE + "add.html");
    await panel.waitForSelector("#sanctions:not([hidden]) [data-sanctions] .team-item:has-text('Флуд в обсуждении')");
    await panel.waitForSelector("[data-sanction-log] .log-item:has-text('заглушил(а)')");
    await panel.locator("#sanctions").screenshot({ path: `${SHOTS}/05d-sanctions-panel.png` });
    panel.once("dialog", (d) => d.accept());
    await panel.click("[data-sanctions] [data-act=lift]");
    await panel.waitForSelector("[data-sanctions] .lede:text('никто не заблокирован')");
    await panel.waitForSelector("[data-sanction-log] .log-item:has-text('снял(а) заглушку')");
    await alice.reload();
    await alice.waitForSelector("#thread .c-composer textarea");
    await panel.close();
  });
  await check("the owner blocks and unblocks", async () => {
    await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/admins/${await uidOf("Боб")}`, {
      method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields: { role: { stringValue: "owner" } } })
    });
    await bob.reload();
    await bob.click("#thread .c-mod:text('Заблокировать')");
    await bob.selectOption("#thread form[data-sanction] select[name=term]", "0");
    await bob.fill("#thread form[data-sanction] textarea", "Оскорбления");
    await bob.click("#thread form[data-sanction] .btn-danger");
    await alice.waitForSelector("#thread .c-gate:has-text('Ваш аккаунт заблокирован')").catch(async (e) => { console.log("alice new:", await alice.innerHTML("#thread .c-new")); throw e; });
    await alice.waitForSelector("#thread .c-gate:has-text('Причина: Оскорбления')");
    await alice.click("#thread .c-replies .c-like");
    await alice.waitForSelector(".toast.show:text('ставить лайки')");
    assert(await alice.$("#thread .c-replies .c-like[aria-pressed=false]"), "like not added");
    const ban = (await listDocs("bans"))[0];
    assert(ban && ban.until === null && ban.reason === "Оскорбления", "blocked for good");
    await bob.waitForSelector("#thread .c-mod:text('Разблокировать')");
    await bob.click("#thread .c-mod:text('Разблокировать')");
    await alice.waitForSelector("#thread .c-composer textarea");
    assert((await listDocs("sanctionLog")).length === 4, "four log entries");
  });

  /* ---------- Reports ---------- */
  await check("reader reports a comment", async () => {
    assert(!(await alice.$("#thread .c-list > .c-item > .c-body [data-c=report]")), "no report button on own comment");
    await alice.click("#thread .c-replies [data-c=report]");
    await alice.click("#thread .c-report [type=submit]");
    await alice.waitForSelector("#thread .c-report .c-hint:text('Выберите причину.')");
    await alice.check("#thread .c-report input[value=spam]");
    await alice.fill("#thread .c-report textarea", "Похоже на рекламу");
    await shot(alice, "12-report-form");
    await alice.click("#thread .c-report [type=submit]");
    await alice.waitForSelector(".toast.show:text('Модератор посмотрит')");
    await alice.waitForSelector("#thread .c-replies .c-reported");
  });
  await check("moderator sees the report and dismisses it", async () => {
    await bob.waitForSelector("#thread .c-replies .c-flag:text('1 жалоба')");
    await bob.waitForSelector("[data-account] .account-badge:text('1')");
    await bob.click("[data-account] .account-btn");
    await bob.waitForSelector(".modal .report-item .report-text:text('Отличное начало!')");
    assert((await bob.textContent(".modal .report-why")) === "Спам или реклама", "reason");
    assert((await bob.textContent(".modal .report-notes")).includes("Похоже на рекламу"), "note");
    await shot(bob, "13-reports-list");
    await bob.click(".modal [data-act=dismiss]");
    await bob.waitForSelector(".modal .reports:has-text('Новых жалоб нет.')");
    await bob.keyboard.press("Escape");
    assert(!(await bob.$("[data-account] .account-badge")), "badge gone");
    await bob.waitForSelector("#thread .c-replies .c-flag", { state: "detached" });
  });
  await check("open from the list on another page, then hide clears reports", async () => {
    await bob.click("#thread .c-list > .c-item > .c-body [data-c=report]");
    await bob.check("#thread .c-report input[value=abuse]");
    await bob.click("#thread .c-report [type=submit]");
    await bob.waitForSelector(".toast.show:text('Модератор посмотрит')");
    await bob.goto(BASE + "rules.html");
    await bob.waitForSelector("[data-account] .account-badge:text('1')");
    await bob.click("[data-account] .account-btn");
    await bob.click(".modal .report-item a[data-focus]");
    await bob.waitForURL(/story\.html#story-101$/);
    await bob.waitForSelector("#thread .c-item.c-flash");
    await bob.click("#thread .c-list > .c-item > .c-body [data-c=hide]");
    await alice.waitForSelector("#thread .c-gone:text('Комментарий скрыт модератором.')");
    await bob.waitForSelector("[data-account] .account-badge", { state: "detached" });
    const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/reports`, { headers: { Authorization: "Bearer owner" } });
    assert(!((await res.json()).documents || []).length, "reports removed");
    await bob.click("#thread .c-gone .link-btn");
    await alice.waitForSelector("#thread .c-text:text('Первый комментарий (исправлен)')");
  });

  /* ---------- Profile ---------- */
  await check("profile change updates name and avatar on comments", async () => {
    await alice.click("[data-account] .account-btn");
    await alice.waitForSelector(".modal h2:text('Профиль')");
    await alice.fill("#f-name", "Алиса Лесная");
    await alice.click(".avatar-pick:has(input[value=sigil-5])");
    await shot(alice, "06-profile");
    await alice.click(".modal [type=submit]");
    await alice.waitForSelector(".modal [data-note]:text('Сохранено.')");
    await alice.keyboard.press("Escape");
    await alice.waitForSelector("#thread .c-name:text('Алиса Лесная')");
    await bob.waitForSelector("#thread .c-name:text('Алиса Лесная')");
    const mine = (await listComments()).filter((c) => c.name === "Алиса Лесная");
    assert(mine.length === 1 && mine[0].avatar === "sigil-5", JSON.stringify(mine));
  });

  /* ---------- Languages ---------- */
  await check("English", async () => {
    await alice.click(".lang-switch [data-lang=en]");
    await alice.waitForSelector("#thread .c-count:text('2 comments')");
    await alice.waitForSelector("#thread .c-act:text('Reply')");
  });
  await check("Hebrew, right to left", async () => {
    await alice.click(".lang-switch [data-lang=he]");
    await alice.waitForSelector("#thread .c-count:text('שתי תגובות')");
    await alice.evaluate(() => document.querySelector("#comments").scrollIntoView({ behavior: "instant" }));
    await shot(alice, "07-hebrew");
    await alice.click(".lang-switch [data-lang=ru]");
  });

  /* ---------- Deleting ---------- */
  await check("deleting a comment with a reply leaves a placeholder", async () => {
    await alice.waitForTimeout(16000); // past the posting pause, so the later checks can post
    await alice.click("#thread .c-list > .c-item > .c-body .c-act:text('Удалить')");
    await alice.click("#thread .c-confirm .btn-danger");
    await alice.waitForSelector("#thread .c-gone:text('Комментарий удалён автором.')");
    await alice.waitForSelector("#thread .c-replies .c-text:text('Отличное начало!')");
    assert((await alice.textContent("#thread .c-count")) === "1 комментарий", "count 1");
  });
  await check("sign out", async () => {
    await alice.click("[data-account] .account-btn");
    await alice.click(".modal [data-act=signout]");
    await alice.waitForSelector("[data-account] [data-act=signin]");
    await alice.waitForSelector("#thread .c-gate:has-text('Войдите')");
  });
  await check("wrong password, then sign in", async () => {
    await alice.click("[data-account] [data-act=signin]");
    await alice.fill("#f-email", "alice@example.com");
    await alice.fill("#f-password", "wrong-one");
    await alice.click(".modal [type=submit]");
    await alice.waitForSelector(".modal [data-error]:text('Неверный email или пароль.')");
    await alice.fill("#f-password", "secret123");
    await alice.click(".modal [type=submit]");
    await alice.waitForSelector(".modal", { state: "hidden" });
    await alice.waitForSelector("#thread .c-composer textarea");
  });
  await check("password reset sends an email", async () => {
    await alice.click("[data-account] .account-btn");
    await alice.click(".modal [data-act=signout]");
    await alice.click("[data-account] [data-act=signin]");
    await alice.click(".modal [data-go=reset]");
    await alice.fill("#f-email", "alice@example.com");
    await alice.click(".modal [type=submit]");
    await alice.waitForSelector(".modal [data-note]:text-matches('письмо уже в пути')");
    assert(await oobLink("alice@example.com", "PASSWORD_RESET"), "reset email");
    await alice.click(".modal [data-go=signin]");
    await alice.fill("#f-email", "alice@example.com");
    await alice.fill("#f-password", "secret123");
    await alice.click(".modal [type=submit]");
    await alice.waitForSelector(".modal", { state: "hidden" });
  });
  await check("delete the account", async () => {
    await alice.fill("#thread .c-composer textarea", "Последнее слово");
    await alice.click("#thread .c-composer [type=submit]");
    await alice.waitForSelector("#thread .c-text:text('Последнее слово')");
    await alice.click("[data-account] .account-btn");
    await alice.click(".modal [data-go=delete]");
    await shot(alice, "08-delete");
    await alice.fill("#f-password", "secret123");
    // right after a comment the pause is still on, and it lives in the profile
    await alice.click(".modal [type=submit]");
    await alice.waitForSelector(".modal [data-error]:text-matches('Подождите')");
    await alice.waitForTimeout(16500);
    await alice.click(".modal [type=submit]");
    await alice.waitForSelector(".modal", { state: "hidden", timeout: 15000 });
    await alice.waitForSelector("[data-account] [data-act=signin]");
    await bob.waitForSelector("#thread .c-text:text('Отличное начало!')");
    assert(!(await bob.$("#thread .c-text:text('Последнее слово')")), "comment gone for others");
    const left = (await listComments()).filter((c) => c.uid && c.text && c.name === "Алиса Лесная");
    assert(left.length === 0, "no text left: " + JSON.stringify(left));
    const like = await getDoc("stories/story-101");
    assert(like.likes.integerValue === "0", "story like removed: " + JSON.stringify(like));
    assert((await listDocs("likes")).length === 0, "like list deleted");
  });

  /* ---------- Other pages ---------- */
  await check("about page has the project thread", async () => {
    await bob.goto(BASE + "about.html#discussion");
    await bob.waitForSelector("#thread .c-composer textarea");
    await bob.waitForSelector("#thread .c-empty");
  });
  await check("catalog shows real like counts", async () => {
    await bob.goto(BASE + "stories.html");
    await bob.waitForSelector("[data-catalog] .card");
    await bob.waitForFunction(() => [...document.querySelectorAll("[data-catalog] .likes")].every((l) => l.textContent.trim() === "0"));
  });

  await check("pages without comments load Firestore Lite", async () => {
    const files = [];
    const log = (r) => { const m = r.url().match(/firebasejs\/[\d.]+\/(firebase-firestore[\w-]*)\.js/); if (m) files.push(m[1]); };
    bob.on("request", log);
    await bob.goto(BASE + "index.html");
    await bob.waitForSelector("[data-account] .account-btn");
    await bob.goto(BASE + "story.html#story-101");
    await bob.waitForSelector("#thread .c-composer");
    bob.off("request", log);
    assert(files.join(",") === "firebase-firestore-lite,firebase-firestore", files.join(","));
  });
  await check("profile works on a lite page", async () => {
    await bob.goto(BASE + "rules.html");
    await bob.click("[data-account] .account-btn");
    await bob.waitForSelector(".modal h2:text('Профиль')");
    // the dialog may open a moment before the profile arrives, and fills in when it does
    await bob.waitForFunction(() => document.querySelector("#f-name").value === "Боб");
    await bob.fill("#f-name", "Боб Лесник");
    await bob.click(".modal [type=submit]");
    await bob.waitForSelector(".modal [data-note]:text('Сохранено.')");
    await bob.keyboard.press("Escape");
    await bob.waitForSelector("[data-account] .account-btn[title='Боб Лесник']");
    const c = (await listComments()).find((x) => x.text === "Отличное начало!");
    assert(c && c.name === "Боб Лесник", "comment renamed");
  });

  /* ---------- Phone and dark theme ---------- */
  const phone = await newPage({ viewport: { width: 390, height: 844 }, colorScheme: "dark" });
  await phone.goto(BASE + "story.html#story-101");
  await check("phone header and thread", async () => {
    await phone.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
    await phone.waitForSelector("#thread .c-replies");
    await shot(phone, "09-phone-header");
    await phone.evaluate(() => document.querySelector("#comments").scrollIntoView({ behavior: "instant" }));
    await shot(phone, "10-phone-thread");
    await phone.click("[data-account] [data-act=signin]");
    await shot(phone, "11-phone-signin");
  });

  console.log(consoleErrors.length ? "console errors:\n  " + [...new Set(consoleErrors)].join("\n  ") : "no console errors");
} finally {
  await browser.close();
  server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
