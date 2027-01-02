// End-to-end check of readers' stories against the Firebase emulators.
// Run from tests/: npm run test:tales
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
const SERVED = path.join(os.tmpdir(), "jojoing-test-tales");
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
  catch (e) { failed++; console.log(recent.splice(0).map((l) => "     | " + l).join("\n")); console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 4).join("\n     ")); }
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
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED/.test(m.text())) consoleErrors.push(m.text()); });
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
// The site writes the profile a moment after sign-up: on a slow machine (CI)
// it may not be there yet, so wait for it.
async function uidOf(name) {
  for (let i = 0; i < 50; i++) {
    const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/users`, { headers: { Authorization: "Bearer owner" } });
    const { documents = [] } = await res.json();
    const doc = documents.find((d) => d.fields.name && d.fields.name.stringValue === name);
    if (doc) return doc.name.split("/").pop();
    await new Promise((r) => setTimeout(r, 200));
  }
  return undefined;
}
async function makeAdmin(uid, role) {
  assert(uid, "makeAdmin: no profile, so no uid");
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/admins/${uid}`, {
    method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: role ? { role: { stringValue: role } } : {} })
  });
  assert(res.ok, "makeAdmin: " + res.status);
}
async function getDoc(p) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/${p}`, { headers: { Authorization: "Bearer owner" } });
  return res.ok ? (await res.json()).fields : null;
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
const api = (p) => `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/${p}`;
async function list(coll) {
  const res = await fetch(api(coll), { headers: { Authorization: "Bearer owner" } });
  return ((await res.json()).documents || []).map((d) => ({ id: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, Object.values(v)[0]])) }));
}
// The catalog document (catalog/tales): { id: { field: value } }, or null while there is none.
async function catalogItems() {
  const f = await getDoc("catalog/tales");
  if (!f) return null;
  const items = (f.items.mapValue.fields) || {};
  return Object.fromEntries(Object.entries(items).map(([id, v]) => [id, Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, Object.values(x)[0]]))]));
}
async function waitForCatalog(test, what) {
  for (let i = 0; i < 50; i++) {
    const items = await catalogItems();
    if (test(items)) return items;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("catalog: " + what + " — " + JSON.stringify(await catalogItems()));
}
// What a page asks Firestore (Lite pages talk REST to the emulator).
function firestoreRequests(page) {
  const seen = [];
  page.on("request", (r) => {
    const u = r.url();
    if (!u.startsWith("http://127.0.0.1:8080/")) return;
    const body = r.postData() || "";
    const coll = (/"collectionId":"(\w+)"/.exec(body) || [])[1];
    if (coll) seen.push("query " + coll);
    else if (/:batchGet/.test(u)) (body.match(/documents\/[^"]+/g) || []).forEach((d) => seen.push("GET " + d.replace("documents/", "")));
    else seen.push(r.method() + " " + decodeURIComponent(u.split("?")[0].replace(/^.*\/documents\/?/, "")));
  });
  return seen;
}

// The rules allow one submission a minute; move the last one back in time.
async function unpace(uid) {
  assert(uid, "no such user");
  await fetch(api("users/" + uid) + "?updateMask.fieldPaths=lastSubmitAt", {
    method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { lastSubmitAt: { timestampValue: "2020-01-01T00:00:00Z" } } })
  }).then(async (r) => { if (!r.ok) console.log("     unpace", r.status, await r.text()); });
}
const BODY = "Давным-давно, когда реки ещё умели говорить, у подножия Серых гор жил перевозчик по имени Тарас. " +
  "Каждую ночь он слышал, как река шепчет имена тех, кто утонул в ней.\n\n" +
  "Однажды река назвала его собственное имя. Тарас не испугался: он взял фонарь, сел в лодку и поплыл туда, " +
  "где вода была темнее всего, чтобы спросить, почему пришёл его черёд.\n\nРека молчала до самого рассвета.";
const HE_BODY = "לפני שנים רבות, כשהנהרות עוד ידעו לדבר, גר למרגלות ההרים האפורים מעבורתן בשם טרס. ".repeat(3) +
  "\n\nבכל לילה שמע איך הנהר לוחש את שמות אלה שטבעו בו, ובלילה אחד שמע את שמו שלו.";

async function fillTale(page, d) {
  await page.selectOption("#tf-lang", d.lang || "ru");
  await page.selectOption("#tf-genre", d.genre || "myth");
  await page.fill("#tf-title", d.title || "");
  await page.fill("#tf-summary", d.summary || "");
  await page.fill("#tf-body", d.body || "");
  if (d.type) await page.check(`input[name=sourceType][value=${d.type}]`);
  await page.fill("#tf-note", d.note || "");
  // whether AI helped: "no" unless the test says "yes", or null to leave it unanswered
  if (d.ai !== null) await page.check(`input[name=ai][value=${d.ai || "no"}]`);
  if (d.rights !== false) await page.check("#tale-form input[name=rights]");
}
async function signUpVerified(page, name, email) {
  await signUp(page, name, email, "secret-pass-1");
  await verifyEmail(email);
  await page.reload();
  await page.waitForSelector("[data-account] .account-btn");
}

try {
  const author = await newPage();
  page_dialogs(author);
  await author.goto(BASE + "add.html");
  await check("visitor sees the sign-in gate", async () => {
    await author.waitForSelector("[data-mine] .c-gate [data-act=signin]", { timeout: 15000 });
    assert(await author.isHidden("[data-desk-jump]"), "no team links for a visitor");
    await author.goto(BASE + "write.html");
    await author.waitForSelector("[data-gate] .c-gate [data-act=signin]", { timeout: 15000 });
    // a visitor may already write: the draft stays in the browser, sending asks to sign in
    await author.waitForSelector("#tale-form:not([hidden])");
    assert((await author.textContent("[data-gate]")).includes("черновик"), "gate says the draft is kept");
    await author.fill("#tf-title", "Черновик гостя");
    await author.click("[data-send]");
    await author.waitForSelector(".modal [data-form=signin]");
    assert((await author.textContent("#tale-form [data-error]")).includes("войдите"), "asks to sign in");
    await author.keyboard.press("Escape");
    await author.reload();
    await author.waitForSelector("#tale-form:not([hidden])");
    assert((await author.inputValue("#tf-title")) === "Черновик гостя", "the draft survives a reload");
    await author.click("[data-clear]");
    assert((await author.inputValue("#tf-title")) === "", "draft cleared");
    await author.goto(BASE + "write.html#edit-AAAAAAAAAAAAAAAAAAAA");
    await author.waitForSelector("[data-gate] .c-gate [data-act=signin]");
    assert(await author.isHidden("#tale-form"), "an edit needs signing in first");
    assert(!(await author.$("#mine")), "my stories live on add.html");
    await author.goto(BASE + "add.html?place=abbey");
    await author.waitForURL(/write\.html\?place=abbey$/);
  });
  await check("unverified reader is asked to confirm the email", async () => {
    await signUp(author, "Сказитель", "teller@example.com", "secret-pass-1");
    await author.keyboard.press("Escape");
    await author.waitForSelector("[data-gate] [data-act=verify]");
    for (let i = 0; i < 50 && !(await uidOf("Сказитель")); i++) await author.waitForTimeout(100);
    assert(await uidOf("Сказитель"), "profile keeps the chosen name");
  });
  await check("verified reader gets the form and an empty list", async () => {
    await verifyEmail("teller@example.com");
    await author.reload();
    await author.waitForSelector("#tale-form:not([hidden])");
    assert((await author.textContent("[data-send]")) === "Отправить на проверку", "send label");
    await author.goto(BASE + "add.html");
    await author.waitForSelector("[data-mine]:has-text('Здесь появятся истории')");
    await author.click(".page-hero a[href='write.html']");
    await author.waitForSelector("#tale-form:not([hidden])");
  });
  await check("validation: title, body, source", async () => {
    await fillTale(author, { title: "Ок", summary: "Короткое описание истории для карточки.", body: BODY, type: "folk", note: "Записано в Полесье" });
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-error]:has-text('Название')");
    await fillTale(author, { title: "Перевозчик", summary: "Короткое описание истории для карточки.", body: "Слишком коротко", type: "folk", note: "Полесье" });
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-error]:has-text('слишком короткий')");
    await fillTale(author, { title: "Перевозчик", summary: "Короткое описание истории для карточки.", body: BODY, type: "folk", note: "" });
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-error]:has-text('Поясните источник')");
    await author.evaluate(() => document.querySelectorAll("input[name=ai]").forEach((r) => { r.checked = false; }));
    await fillTale(author, { title: "Перевозчик", summary: "Короткое описание истории для карточки.", body: BODY, type: "folk", note: "Полесье", ai: null });
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-error]:has-text('с помощью ИИ')");
    assert((await author.textContent("[data-tf-note-label]")) === "Откуда история", "note label for folk");
    await author.check("input[name=sourceType][value=own]");
    assert((await author.textContent("[data-tf-note-label]")) === "Пояснение (по желанию)", "note label for own");
  });
  await check("the draft survives a reload", async () => {
    await fillTale(author, { title: "Перевозчик", summary: "Легенда о реке, которая знает имена утонувших.", body: BODY, type: "folk", note: "Полесская легенда, записано со слов бабушки", rights: false });
    await author.uncheck("#tale-form input[name=rights]");
    await author.reload();
    await author.waitForSelector("#tale-form:not([hidden])");
    assert((await author.inputValue("#tf-title")) === "Перевозчик", "title kept");
    assert(await author.isChecked("input[name=sourceType][value=folk]"), "type kept");
    assert((await author.textContent("[data-count]")).includes("знаков"), "counter");
    await shot(author, "t01-form");
  });
  await check("preview shows the story as readers will see it and follows the form", async () => {
    await author.click("[data-preview-open]");
    await author.waitForSelector("[data-preview]:not([hidden]) .tale-preview-title:text('Перевозчик')");
    assert((await author.getAttribute("[data-preview-open]", "aria-expanded")) === "true", "expanded");
    assert(await author.evaluate(() => document.activeElement.id === "tp-title"), "focus moves to the preview");
    const paras = await author.$$eval("[data-preview] .story-text p", (ps) => ps.length);
    assert(paras === 3, "three paragraphs: " + paras);
    assert((await author.textContent("[data-preview] .meta .author")) === "Сказитель", "author name");
    assert((await author.textContent("[data-preview] .source-line")).includes("Полесская легенда"), "source line");
    assert(await author.$("[data-preview] .tale-preview-cover svg"), "cover art");
    await author.fill("#tf-title", "Перевозчик и река");
    await author.waitForSelector("[data-preview] .tale-preview-title:text('Перевозчик и река')");
    await author.selectOption("#tf-lang", "he");
    assert((await author.getAttribute("[data-preview] .story-text", "dir")) === "rtl", "follows the language");
    await author.selectOption("#tf-lang", "ru");
    await author.fill("#tf-title", "Перевозчик");
    await shot(author, "t01b-preview");
    await author.click("[data-preview-close]");
    assert(await author.isHidden("[data-preview]"), "hidden again");
    assert(await author.evaluate(() => document.activeElement.hasAttribute("data-preview-open")), "focus back on the button");
  });
  await check("the author picks a cover: a scene, then its sky; the draft keeps it", async () => {
    assert((await author.textContent("[data-cover-name]")) === "На выбор сайта", "no cover at first");
    await author.click("[data-cover-open]");
    assert((await author.$$("[data-cover-scenes] input")).length === 21, "20 scenes and the site's choice");
    assert(await author.isHidden("[data-cover-sky]"), "no sky before a scene");
    const genre = await author.inputValue("#tf-genre");
    assert((await author.$eval("[data-cover-scenes] label:nth-child(2) input", (i) => i.value)) === genre + "-0", "the story's genre first");
    await author.click("[data-cover-scenes] label:has-text('Глаза в лесу')");
    await author.click("[data-cover-skies] label:nth-child(3)");
    assert((await author.textContent("[data-cover-name]")) === "Глаза в лесу", "name");
    // the keyboard stays where it is while the pictures follow
    assert(await author.evaluate(() => document.activeElement.name === "coverSky"), "focus kept");
    await author.click("[data-cover-scenes] label:has-text('Маяк')");
    assert(await author.isChecked("[data-cover-skies] input[value='2']"), "the sky stays with another scene");
    await shot(author, "t01c-cover");
    const now = await author.$eval("[data-cover-now]", (e) => e.innerHTML);
    await author.reload();
    await author.waitForSelector("#tale-form:not([hidden])");
    assert((await author.textContent("[data-cover-name]")) === "Маяк" && (await author.$eval("[data-cover-now]", (e) => e.innerHTML)) === now, "kept in the draft");
  });
  await check("the rights box is required", async () => {
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-error]:has-text('Подтвердите')");
  });
  let subId;
  await check("send: the story waits for review", async () => {
    await author.check("#tale-form input[name=rights]");
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-note]:has-text('История отправлена')");
    assert((await author.inputValue("#tf-title")) === "", "form cleared");
    const subs = await list("submissions");
    assert(subs.length === 1 && subs[0].status === "pending" && subs[0].sourceType === "folk" && subs[0].cover === "dark-42", JSON.stringify(subs));
    assert((await author.textContent("[data-cover-name]")) === "На выбор сайта", "cover cleared");
    subId = subs[0].id;
    await author.click("a[href='add.html#mine']");
    await author.waitForSelector("[data-mine] .tale-item:has-text('Перевозчик') .st-pending:text('На проверке')");
    await shot(author, "t02-mine");
    await author.goto(BASE + "write.html");
    await author.waitForSelector("#tale-form:not([hidden])");
  });
  await check("a second story within a minute is refused", async () => {
    await fillTale(author, { title: "Вторая", summary: "Ещё одна история для проверки ограничения.", body: BODY, type: "own" });
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-error]:has-text('раз в минуту')");
    await author.click("[data-clear]");
  });
  await check("stories under review are not public", async () => {
    const visitor = await newPage();
    await visitor.goto(BASE + "stories.html");
    await visitor.waitForFunction(() => document.querySelectorAll("[data-catalog] .card").length === 14);
    await visitor.goto(BASE + "story.html#tale-" + subId);
    await visitor.waitForSelector("[data-not-found]:not([hidden])");
    await visitor.context().close();
  });

  /* ---------- Moderator ---------- */
  const mod = await newPage();
  page_dialogs(mod);
  await mod.goto(BASE + "add.html");
  await mod.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
  await signUpVerified(mod, "Хранитель", "keeper@example.com");
  await makeAdmin(await uidOf("Хранитель"));
  // A catalog left open in another tab since before anything was published.
  const leftOpen = await newPage();
  await leftOpen.goto(BASE + "stories.html");
  await leftOpen.waitForFunction(() => document.querySelectorAll("[data-catalog] .card").length === 14, null, { timeout: 15000 });
  const openedAt = Date.now();
  await check("moderator sees the queue and a badge", async () => {
    await mod.reload();
    await mod.waitForSelector("#queue:not([hidden]) .q-item:has-text('Перевозчик')");
    assert((await mod.textContent("[data-account] .account-badge")) === "1", "badge");
    assert((await mod.textContent(".q-item .tale-meta")).includes("Полесская легенда"), "source shown");
    await mod.click(".q-item summary");
    await mod.waitForSelector(".q-item .q-body p:has-text('Давным-давно')");
    await mod.evaluate(() => document.querySelector("#queue").scrollIntoView({ behavior: "instant" }));
    await shot(mod, "t03-queue");
    // the moderator's first visit builds the (still empty) catalog of published stories
    await waitForCatalog((items) => items && Object.keys(items).length === 0, "built and empty");
  });
  await check("reject needs a reason, then returns the story", async () => {
    await mod.click(".q-item [data-tale-act=reject-open]");
    await mod.click(".q-item [data-tale-act=reject]");
    assert(!!(await mod.$(".q-item textarea[data-reason]")), "reason form stays");
    await mod.fill(".q-item textarea[data-reason]", "Добавьте, пожалуйста, где именно записана легенда.");
    await mod.click(".q-item [data-tale-act=reject]");
    await mod.waitForSelector("[data-queue]:has-text('Новых историй на проверку нет')");
    const sub = await getDoc("submissions/" + subId);
    assert(sub.status.stringValue === "rejected", "rejected");
  });
  await check("the author hears about the returned story on any page", async () => {
    await author.goto(BASE + "rules.html");
    await author.waitForSelector(".toast.show:has-text('вернул историю «Перевозчик»')");
    await author.waitForSelector("[data-account] .account-badge:text('1')");
    assert((await author.getAttribute("[data-account] .account-btn", "aria-label")).includes("новости об историях: 1"), "badge label");
    await author.click("[data-account] .account-btn");
    await author.waitForSelector(".modal .news-box .news-rejected:has-text('Перевозчик')");
    assert((await author.textContent(".modal .news-rejected .news-reason")).includes("где именно записана"), "reason in the profile");
    await shot(author, "t03b-news-rejected");
    await author.click(`.modal .news-rejected a[href="write.html#edit-${subId}"]`);
    await author.waitForSelector("[data-editing]:has-text('Модератор вернул')");
    await author.waitForFunction(() => !document.querySelector("[data-account] .account-badge"));
    await author.goto(BASE + "add.html");
  });
  await check("the author sees the reason and edits", async () => {
    await author.reload();
    await author.waitForSelector("[data-mine] .st-rejected");
    await author.waitForSelector("[data-mine] .tale-reason:has-text('где именно записана')");
    await author.click(`[data-mine] a[href="write.html#edit-${subId}"]`);
    await author.waitForSelector("[data-editing]:has-text('Модератор вернул')");
    assert((await author.inputValue("#tf-title")) === "Перевозчик", "filled");
    assert((await author.textContent("[data-send]")) === "Отправить снова", "label");
    await author.fill("#tf-note", "Полесская легенда, записано со слов бабушки в селе Ветлы, 1998");
    await author.check("#tale-form input[name=rights]");
    await unpace(await uidOf("Сказитель"));
    await author.reload(); // picks up the moved timestamp
    await author.waitForSelector("[data-editing]:has-text('Модератор вернул')");
    await author.fill("#tf-note", "Полесская легенда, записано со слов бабушки в селе Ветлы, 1998");
    await author.check("#tale-form input[name=rights]");
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-note]:has-text('Правка отправлена')");
    assert(await author.isHidden("[data-editing]"), "back to a new story");
    await author.goto(BASE + "add.html");
    await author.waitForSelector("[data-mine] .st-pending");
  });
  let taleId;
  await check("moderator publishes", async () => {
    await mod.reload();
    await mod.waitForSelector(".q-item:has-text('Ветлы')");
    await mod.click(".q-item [data-tale-act=publish]");
    await mod.waitForSelector("[data-queue]:has-text('Новых историй на проверку нет')");
    const tales = await list("tales");
    assert(tales.length === 1 && tales[0].id === subId && tales[0].authorName === "Сказитель", JSON.stringify(tales));
    assert(!(await getDoc("submissions/" + subId)), "submission removed");
    taleId = tales[0].id;
    const items = await catalogItems();
    const e = items && items[taleId];
    assert(e && e.cover === "dark-42" && tales[0].cover === "dark-42" && e.title === "Перевозчик" && e.authorName === "Сказитель" && +e.words > 50 && !("body" in e), "catalog entry: " + JSON.stringify(items));
  });
  await check("the author hears that the story is published, once", async () => {
    await author.goto(BASE + "index.html");
    await author.waitForSelector(".toast.show:has-text('«Перевозчик» опубликована')");
    await author.waitForSelector("[data-account] .account-badge:text('1')");
    await author.goto(BASE + "add.html");
    await author.waitForSelector(`[data-mine] [data-tale="${taleId}"] .st-new`);
    await author.evaluate(() => document.querySelector("#mine").scrollIntoView({ behavior: "instant" }));
    await author.waitForFunction(() => !document.querySelector("[data-account] .account-badge"), null, { timeout: 5000 });
    await author.goto(BASE + "rules.html");
    await author.waitForSelector("[data-account] .account-btn");
    await author.waitForTimeout(1500);
    assert(!(await author.$("[data-account] .account-badge")), "no badge once seen");
    assert(!(await author.$(".toast.show")), "no second message");
  });
  await check("news marked as read stay read on another device", async () => {
    const other = await newPage(); // a fresh browser: nothing in localStorage
    await other.goto(BASE + "rules.html");
    await other.click("[data-account] [data-act=signin]");
    await other.fill(".modal #f-email", "teller@example.com");
    await other.fill(".modal #f-password", "secret-pass-1");
    await other.click(".modal [type=submit]");
    await other.waitForSelector("[data-account] .account-btn");
    await other.waitForTimeout(1500);
    assert(!(await other.$("[data-account] .account-badge")), "no badge on a new device");
    assert(!(await other.$(".toast.show:has-text('опубликована')")), "no news message on a new device: " + await other.$$eval(".toast", (t) => t.map((x) => x.textContent).join(" | ")));
    await other.context().close();
  });
  await check("a catalog left open catches up when the reader returns", async () => {
    const wait = 31000 - (Date.now() - openedAt);
    if (wait > 0) await leftOpen.waitForTimeout(wait);
    assert((await leftOpen.$$("[data-catalog] .card")).length === 14, "no live updates on a lite page");
    await leftOpen.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await leftOpen.waitForSelector("[data-catalog] .card:has-text('Перевозчик')");
    await leftOpen.context().close();
  });
  await check("the story is in the catalog with a language badge", async () => {
    const v = await newPage();
    const asked = firestoreRequests(v);
    await v.goto(BASE + "stories.html");
    await v.waitForSelector("[data-catalog] .card:has-text('Перевозчик') .lang-badge:text('RU')");
    assert((await v.$$("[data-catalog] .card")).length === 15, "15 cards");
    assert((await v.textContent("[data-catalog] .card:first-child h3")) === "Перевозчик", "newest first");
    const art = (card) => card.evaluate((c, [id, pick]) => {
      const box = document.createElement("div");
      box.innerHTML = window.JOJO_ART.cover("myth", window.JOJO_SITE.taleSeed(id), 400, 220, pick);
      return c.innerHTML === box.innerHTML;
    }, [taleId, "dark-42"]);
    assert(await art(await v.$("[data-catalog] .card:first-child .card-art")), "the card has the picked cover");
    await shot(v, "t04-catalog");
    await v.selectOption("#story-lang", "en");
    await v.waitForFunction(() => document.querySelectorAll("[data-catalog] .card").length === 14);
    await v.selectOption("#story-lang", "ru");
    await v.waitForFunction(() => document.querySelectorAll("[data-catalog] .card").length === 15);
    // one document for all the stories, not the stories themselves
    assert(asked.includes("GET catalog/tales") && !asked.includes("query tales"), "catalog page asked: " + asked.join(", "));
    await v.goto(BASE + "index.html");
    await v.waitForSelector("[data-latest] .card:first-child:has-text('Перевозчик')");
    assert(!asked.includes("query tales"), "home page asked: " + asked.join(", "));
    asked.length = 0;
    await v.goto(BASE + "rules.html");
    await v.waitForSelector("[data-account] [data-act=signin]");
    await v.waitForTimeout(500);
    assert(!asked.some((x) => /catalog|tales|stories/.test(x)), "a page without stories reads none: " + asked.join(", "));
    await v.context().close();
  });
  await check("the reading page shows the text and the source", async () => {
    const v = await newPage();
    await v.goto(BASE + "story.html#tale-" + taleId);
    await v.waitForSelector("[data-reader] h1:text('Перевозчик')");
    assert((await v.textContent("[data-source]")).includes("Источник: Народная. Полесская легенда"), await v.textContent("[data-source]"));
    assert((await v.$$("[data-text] p")).length === 3, "3 paragraphs");
    assert((await v.$$("[data-source] .tale-tools > *")).length === 1, "visitors only get the report button");
    await v.click("[data-tale-report]");
    await v.waitForSelector(".modal[open] h2:text('Вход')");
    await v.keyboard.press("Escape");
    await v.waitForSelector("[data-like-story=tale-" + taleId + "]");
    await v.waitForSelector("#thread .c-gate");
    await shot(v, "t05-reader");
    await v.goto(BASE + "story.html#story-114");
    await v.waitForSelector("[data-pager] .next[href='tale-" + taleId + ".html']");
    await v.context().close();
  });
  await check("the author likes and comments on the story", async () => {
    await author.goto(BASE + "story.html#tale-" + taleId);
    await author.waitForSelector("#thread .c-composer textarea");
    await author.click("[data-like-story=tale-" + taleId + "]");
    await author.waitForSelector("[data-like-story=tale-" + taleId + "][aria-pressed=true]");
    await author.fill("#thread .c-composer textarea", "Спасибо, что прочитали!");
    await author.click("#thread .c-composer [type=submit]");
    await author.waitForSelector("#thread .c-text:text('Спасибо, что прочитали!')");
  });
  await check("the author proposes an edit; readers keep the old text", async () => {
    await author.click("[data-source] a:text('Изменить историю')");
    await author.waitForSelector("[data-editing]:has-text('опубликованную историю')");
    assert((await author.textContent("[data-send]")) === "Отправить правку на проверку", "label");
    await unpace(await uidOf("Сказитель"));
    await author.reload();
    await author.waitForSelector("[data-editing]:has-text('опубликованную историю')");
    await author.fill("#tf-title", "Перевозчик и река");
    await author.selectOption("#tf-place", "abbey"); // a place on the world map
    assert((await author.textContent("[data-cover-name]")) === "Маяк", "the edit starts with the story's cover");
    await author.click("[data-cover-open]");
    await author.click("[data-cover-scenes] label:has-text('На выбор сайта')");
    await author.check("#tale-form input[name=rights]");
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-note]:has-text('Правка отправлена')");
    await author.goto(BASE + "add.html");
    await author.waitForSelector("[data-mine] .st-pending:text('Правка на проверке')");
    await author.waitForSelector("[data-mine] .st-published");
    const tale = await getDoc("tales/" + taleId);
    assert(tale.title.stringValue === "Перевозчик", "public text unchanged");
  });
  await check("publishing the edit keeps the date and updates the story", async () => {
    const before = (await getDoc("tales/" + taleId)).publishedAt.timestampValue;
    await mod.reload();
    await mod.waitForSelector(".q-item:has-text('Правка опубликованной')");
    await mod.click(".q-item [data-tale-act=publish]");
    await mod.waitForSelector("[data-queue]:has-text('Новых историй на проверку нет')");
    const tale = await getDoc("tales/" + taleId);
    assert(tale.title.stringValue === "Перевозчик и река", "new title");
    assert(tale.publishedAt.timestampValue === before, "date kept");
    assert((await list("tales")).length === 1, "still one story");
    assert((await list("submissions")).length === 0, "queue empty");
    const e = (await catalogItems())[taleId];
    assert(e && e.title === "Перевозчик и река" && e.publishedAt === before, "catalog entry follows: " + JSON.stringify(e));
    assert(tale.place.stringValue === "abbey" && e.place === "abbey", "the place goes with the story: " + JSON.stringify(e));
    assert(!("cover" in tale) && !("cover" in e), "the picked cover was taken off: " + JSON.stringify(e));
  });
  await check("the story is on the world map; finishing it stamps the passport in the account", async () => {
    await author.goto(BASE + "map.html#place-abbey");
    await author.waitForSelector("[data-map-card] .map-tales a:has-text('Перевозчик и река')");
    assert(await author.isVisible(".map-pin[data-place=abbey]"), "pin");
    await author.click("[data-map-card] .map-tales a:has-text('Перевозчик и река')");
    await author.waitForSelector("[data-genre-link] .place-tag:text('Аббатство Просперо')");
    await author.evaluate(() => document.querySelector("[data-pager]").scrollIntoView({ behavior: "instant" }));
    await author.waitForSelector(".stamp-got:has-text('Аббатство Просперо')");
    const uid = await uidOf("Сказитель");
    let pass = null;
    for (let i = 0; i < 20 && !pass; i++) { pass = await getDoc("passport/" + uid); if (!pass) await author.waitForTimeout(250); }
    assert(pass && JSON.stringify(pass.places).includes("abbey"), "passport saved: " + JSON.stringify(pass));
    await author.goto(BASE + "map.html#passport");
    await author.waitForSelector(".map-st.got:has-text('Аббатство Просперо')");
  });
  await check("a reader reports the story; the moderator sees and dismisses it", async () => {
    const r = await newPage();
    await r.goto(BASE + "story.html#tale-" + taleId);
    await r.waitForSelector("[data-account] [data-act=signin]", { timeout: 15000 });
    await signUpVerified(r, "Читатель", "reader@example.com");
    await r.waitForSelector("[data-tale-report]");
    await r.click("[data-tale-report]");
    await r.waitForSelector(".modal[open] h2:text('Что не так с историей?')");
    await r.click(".modal [type=submit]");
    await r.waitForSelector(".modal [data-error]:has-text('Выберите причину')");
    await r.check(".modal input[name=reason][value=source]");
    await r.fill(".modal #f-note", "Похоже на рассказ из сборника 1985 года");
    await shot(r, "t09-report-story");
    await r.click(".modal [type=submit]");
    await r.waitForSelector(".modal", { state: "hidden" });
    await r.waitForSelector("[data-source] .tale-reported:text('Жалоба отправлена')");
    const reps = await list("taleReports");
    assert(reps.length === 1 && reps[0].tale === taleId && reps[0].reason === "source", JSON.stringify(reps));
    await r.context().close();

    await author.goto(BASE + "story.html#tale-" + taleId);
    await author.waitForSelector("[data-source] a:text('Изменить историю')");
    assert(!(await author.$("[data-tale-report]")), "no report button for the author");

    await mod.goto(BASE + "index.html");
    await mod.waitForSelector("[data-account] .account-badge:text('1')");
    await mod.click("[data-account] .account-btn");
    await mod.waitForSelector(".modal .report-item:has-text('История'):has-text('Чужой текст или неверный источник')");
    await mod.waitForSelector(".modal .report-notes:has-text('1985')");
    await shot(mod, "t10-mod-story-report");
    await mod.click(".modal .profile-links a:text('Жалобы: 1')");
    await mod.waitForURL(/add\.html#reports/);
    await mod.waitForSelector("#reports:not([hidden]) .report-item:has-text('Перевозчик')");
    await mod.evaluate(() => document.querySelector("#reports").scrollIntoView({ behavior: "instant" }));
    await shot(mod, "t11-reports-page");
    await mod.click("#reports [data-act=dismissTale]");
    await mod.waitForSelector("#reports:has-text('Новых жалоб нет')");
    assert((await list("taleReports")).length === 0, "dismissed");
    assert(!(await mod.$(".modal[open]")), "no dialog opened");
  });
  await check("renaming the profile renames the story's author", async () => {
    await author.goto(BASE + "add.html");
    await author.click("[data-account] .account-btn");
    await author.waitForSelector(".modal .profile-links a:text('Мои истории')");
    await author.fill(".modal #f-name", "Сказитель Тарас");
    await author.click(".modal [type=submit]");
    await author.waitForSelector(".modal [data-note]:has-text('Сохранено')");
    await author.click(".modal .profile-links a:text('Мои истории')");
    await author.waitForSelector(".modal", { state: "hidden" });
    const tale = await getDoc("tales/" + taleId);
    assert(tale.authorName.stringValue === "Сказитель Тарас", tale.authorName.stringValue);
    await waitForCatalog((items) => items[taleId] && items[taleId].authorName === "Сказитель Тарас", "renamed entry");
  });
  await check("without the catalog pages read the stories; a moderator's visit builds it again", async () => {
    await fetch(api("catalog/tales"), { method: "DELETE", headers: { Authorization: "Bearer owner" } });
    const v = await newPage();
    const asked = firestoreRequests(v);
    await v.goto(BASE + "stories.html");
    await v.waitForSelector("[data-catalog] .card:has-text('Перевозчик и река')");
    assert(asked.includes("query tales"), "fallback query: " + asked.join(", "));
    await v.context().close();
    const published = (await list("tales")).length;
    await mod.goto(BASE + "index.html");
    await waitForCatalog((items) => items && items[taleId] && items[taleId].authorName === "Сказитель Тарас" && Object.keys(items).length === published, "rebuilt");
  });
  await check("a Hebrew story reads right to left", async () => {
    await unpace(await uidOf("Сказитель Тарас"));
    await author.goto(BASE + "write.html");
    await author.waitForSelector("#tale-form:not([hidden])");
    await fillTale(author, { lang: "he", genre: "fairy", title: "המעבורתן", summary: "אגדה על נהר שיודע את שמות הטובעים.", body: HE_BODY, type: "translation", note: "תרגום מרוסית של אגדה עממית", ai: "yes" });
    await author.click("[data-preview-open]");
    await author.waitForSelector("[data-preview-body] .ai-badge");
    assert((await author.getAttribute("#tf-body", "dir")) === "rtl", "textarea rtl");
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-note]:has-text('История отправлена')");
    await mod.goto(BASE + "add.html");
    await mod.waitForSelector(".q-item:has-text('המעבורתן') .ai-badge"); // the moderator sees the AI mark
    await mod.click(".q-item:has-text('המעבורתן') [data-tale-act=publish]");
    await mod.waitForSelector("[data-queue]:has-text('Новых историй на проверку нет')");
    const he = (await list("tales")).find((x) => x.lang === "he");
    assert(he.ai === true, "published with the AI mark");
    assert((await catalogItems())[he.id].ai === true, "catalog entry has the AI mark");
    const v = await newPage({ locale: "en-US" });
    await v.goto(BASE + "story.html#tale-" + he.id);
    await v.waitForSelector("[data-reader] h1:text('המעבורתן')");
    assert((await v.getAttribute("[data-reader] h1", "dir")) === "rtl", "h1 rtl");
    assert((await v.textContent("[data-source]")).includes("Source: Translation"), await v.textContent("[data-source]"));
    await v.waitForSelector("[data-genre-link] a.ai-badge[href='stories.html#ai']");
    await shot(v, "t06-hebrew-in-english");
    await v.goto(BASE + "stories.html");
    await v.selectOption("#story-lang", "he");
    await v.waitForFunction(() => document.querySelectorAll("[data-catalog] .card").length === 15);
    // AI stories: in the whole catalog with a mark, and in a section of their own
    assert((await v.$$("[data-catalog] .card .ai-badge")).length === 1, "one AI card");
    await v.click("[data-sections] [data-section=ai]");
    await v.waitForFunction(() => document.querySelectorAll("[data-catalog] .card").length === 1);
    assert(new URL(v.url()).hash === "#ai", "section in the address: " + v.url());
    assert(!(await v.isHidden("[data-ai-note]")), "the section explains itself");
    await shot(v, "t06b-ai-section");
    await v.click("[data-sections] [data-section=human]");
    await v.waitForFunction(() => document.querySelectorAll("[data-catalog] .card").length === 14);
    assert((await v.$$("[data-catalog] .card .ai-badge")).length === 0, "no AI cards without AI");
    await v.goto(BASE + "stories.html#ai-genre-fairy");
    await v.waitForFunction(() => document.querySelectorAll("[data-catalog] .card").length === 1);
    await v.goto(BASE + "club.html#club-ai");
    await v.waitForSelector("[data-club-stories] .card .ai-badge");
    assert((await v.getAttribute("[data-club-more]", "href")) === "stories.html#ai", "club links to the AI section");
    await v.context().close();
  });
  await check("a moderator takes the AI mark off and puts it back", async () => {
    const he = (await list("tales")).find((x) => x.lang === "he");
    await mod.goto(BASE + "story.html#tale-" + he.id);
    await mod.click("[data-tale-ai][data-ai-to=false]");
    await mod.waitForSelector("[data-tale-ai][data-ai-to=true]");
    await waitForCatalog((items) => items && items[he.id] && items[he.id].ai === false, "catalog entry unmarked");
    assert(!(await mod.$("[data-genre-link] .ai-badge")), "no badge");
    await mod.click("[data-tale-ai][data-ai-to=true]");
    await mod.waitForSelector("[data-genre-link] .ai-badge");
    await waitForCatalog((items) => items && items[he.id] && items[he.id].ai === true, "catalog entry marked again");
    const log = await list("taleLog");
    assert(log.some((x) => x.action === "aimark") && log.some((x) => x.action === "aiunmark"), "both logged");
    await author.goto(BASE + "add.html");
    await author.click(`[data-tale="${he.id}"] a[href="write.html#tale-${he.id}"]`);
    await author.waitForSelector("[data-editing]:has-text('опубликованную историю')");
    await author.waitForSelector("[data-ai-locked]:not([hidden])");
    assert(await author.isDisabled("input[name=ai][value=no]") && await author.isChecked("input[name=ai][value=yes]"), "an edit keeps the mark");
    await author.goto(BASE + "add.html");
  });
  await check("a moderator corrects the story's card; its author sees why and puts it back", async () => {
    const before = (await list("tales")).find((x) => x.id === taleId);
    await mod.goto(BASE + "story.html#tale-" + taleId);
    await mod.click(".tale-tools a[href^='write.html#fix-']");
    await mod.waitForSelector("#tale-form:not([hidden]) [data-editing]:has-text('карточку чужой истории')");
    assert(await mod.$eval("#tf-body", (el) => el.readOnly) && await mod.$eval("#tf-title", (el) => el.readOnly), "a moderator does not change the text");
    assert(await mod.isHidden("#tale-form input[name=rights]") && await mod.isHidden("#tale-form input[name=ai]"), "no author's questions");
    const genre = before.genre === "dark" ? "epic" : "dark";
    await mod.selectOption("#tf-genre", genre);
    await mod.click("[data-send]");
    await mod.waitForSelector("#tale-form [data-error]:has-text('что и почему')");
    await mod.fill("#tf-fix", "Жанр ближе к тёмному фэнтези");
    await shot(mod, "t09-fix");
    await mod.click("[data-send]");
    await mod.waitForURL(/story\.html#tale-/);
    const now = (await list("tales")).find((x) => x.id === taleId);
    assert(now.genre === genre && now.title === before.title && now.edit, "corrected: " + now.genre);
    assert((await catalogItems())[taleId].genre === genre, "the catalog too");
    await author.goto(BASE + "add.html");
    await author.waitForSelector(`[data-tale="${taleId}"] .tale-reason:has-text('Жанр ближе к тёмному фэнтези')`);
    await shot(author, "t10-corrected");
    await author.click(`[data-tale="${taleId}"] [data-tale-act=undo]`);
    await author.waitForSelector(`[data-tale="${taleId}"] [data-tale-act=undo]`, { state: "detached" });
    const back = (await list("tales")).find((x) => x.id === taleId);
    assert(back.genre === before.genre && (await catalogItems())[taleId].genre === before.genre, "as it was: " + back.genre);
  });
  await check("a moderator returns a published story to its author with a reason; the text is not lost", async () => {
    const he = (await list("tales")).find((x) => x.lang === "he");
    await mod.goto(BASE + "story.html#tale-" + he.id);
    await mod.click("[data-tale-return]");
    await mod.click(".modal [type=submit]");
    await mod.waitForSelector(".modal [data-error]:has-text('что поправить')");
    await mod.fill(".modal textarea", "Укажите источник легенды");
    await shot(mod, "t11-return");
    await mod.click(".modal [type=submit]");
    await mod.waitForURL(/stories\.html/);
    const sent = (await list("submissions")).find((x) => x.id === he.id);
    assert(sent && sent.status === "rejected" && sent.body === he.body && sent.reason === "Укажите источник легенды", "back with its author");
    await author.goto(BASE + "add.html");
    await author.waitForSelector(`[data-sub="${he.id}"] .tale-reason:has-text('Укажите источник легенды')`);
    await mod.waitForFunction(() => document.querySelectorAll("[data-catalog] .card").length === 15);
    assert((await list("tales")).length === 1, "one left");
    const items = await catalogItems();
    assert(!items[he.id] && items[taleId], "catalog entry gone: " + Object.keys(items));
  });
  await check("the moderators' log lists every decision on stories", async () => {
    const log = await list("taleLog");
    const actions = new Set(log.map((x) => x.action));
    for (const a of ["reject", "publish", "dismiss", "return", "edit", "undo"]) assert(actions.has(a), "logged " + a + ": " + [...actions]);
    assert(log.every((x) => x.byName && x.by && x.title), "who and what: " + JSON.stringify(log[0]));
    const back = log.find((x) => x.action === "reject");
    assert(back.note.length >= 3, "the reason is kept");
    await mod.goto(BASE + "add.html#log");
    await mod.waitForSelector("#log:not([hidden]) .log-item");
    assert((await mod.$$("[data-tale-log] .log-item")).length === log.length, "every entry shown");
    await mod.waitForSelector("#log .log-item:has-text('вернул(а) автору опубликованную историю')");
    await author.goto(BASE + "add.html");
    await author.waitForSelector("#mine:not([hidden])");
    assert(await author.$eval("#log", (el) => el.hidden), "readers do not see the log");
  });
  await check("the owner adds and removes a moderator on the team page", async () => {
    const modUid = await uidOf("Хранитель"), authorUid = await uidOf("Сказитель Тарас");
    await mod.goto(BASE + "add.html#team");
    await mod.waitForSelector("#team:not([hidden]) .team-item");
    assert(!(await mod.$("#team form[data-form=addMod]")), "a moderator without the owner role cannot add");
    await makeAdmin(modUid, "owner");
    let release;
    const held = new Promise((r) => { release = r; });
    await mod.route(/documents:runQuery/, async (r) => { if (/"dmFlags"/.test(r.request().postData() || "")) await held; await r.continue(); });
    await mod.reload();
    await mod.waitForSelector("#team .team-item:has-text('администратор')");
    await mod.waitForLoadState("load");
    await mod.waitForTimeout(500); // everything else has come
    await mod.fill("#team-uid", authorUid);
    // the last of the page's data comes while the owner is typing: the list is drawn again, the typed id stays
    await mod.$eval("#team .team-list", (el) => { el.dataset.old = "1"; });
    release();
    await mod.waitForFunction(() => !document.querySelector("#team .team-list").dataset.old);
    assert((await mod.inputValue("#team-uid")) === authorUid && (await mod.evaluate(() => document.activeElement.id)) === "team-uid", "the typed id and the focus stay");
    await mod.click("#team form[data-form=addMod] [type=submit]");
    await mod.waitForSelector("#team .team-item:has-text('Сказитель')");
    await mod.waitForFunction(() => document.querySelector("#team-uid").value === "");
    // promoted to a deputy and back
    for (const role of ["deputy", "moderator"]) {
      await mod.click(`#team [data-act=changeRole][data-id="${authorUid}"]`);
      for (let i = 0; i < 50 && (await getDoc("admins/" + authorUid)).role.stringValue !== role; i++) await mod.waitForTimeout(100);
      assert((await getDoc("roles/team")).members.mapValue.fields[authorUid].stringValue === role, "now a " + role);
      await mod.waitForSelector(`#team .team-item:has([data-id="${authorUid}"]) .st:text("${role === "deputy" ? "заместитель" : "модератор"}")`);
      if (role === "deputy") await mod.locator("#team").screenshot({ path: `${SHOTS}/t12-team.png` });
    }
    await author.goto(BASE + "add.html#team");
    await author.reload(); // the role is read when the page loads
    await author.waitForSelector("#team:not([hidden]) .team-item:has-text('Хранитель')");
    assert(!(await author.$("#team [data-act=removeMod]")), "a moderator cannot remove others");
    await mod.click(`#team [data-act=removeMod][data-id="${authorUid}"]`);
    await mod.waitForFunction(() => !document.querySelector("#team").textContent.includes("Сказитель"));
    await author.reload();
    await author.waitForSelector("[data-account] .account-btn");
    await author.waitForTimeout(1000);
    assert(await author.$eval("#team", (el) => el.hidden), "the removed moderator no longer sees the team");
  });
  await check("the team edits the world map: adds, hides and deletes a place", async () => {
    // a reader has no editor
    await author.goto(BASE + "map.html");
    await author.waitForSelector(".map-pin[data-place=abbey]");
    assert(await author.$eval("[data-map-tools]", (el) => el.hidden), "no editor for readers");
    // the owner adds a place by clicking an empty spot
    await mod.goto(BASE + "map.html");
    await mod.waitForSelector("[data-map-tools]:not([hidden]) [data-map-edit]");
    await mod.click("[data-map-edit]");
    await mod.waitForSelector(".map-edit-hint");
    const spot = await mod.evaluate(() => {
      const svg = document.querySelector("[data-map-frame] svg"), pt = svg.createSVGPoint();
      pt.x = 640; pt.y = 400;
      const p = pt.matrixTransform(svg.getScreenCTM());
      return { x: p.x, y: p.y };
    });
    await mod.mouse.click(spot.x, spot.y);
    await mod.waitForSelector("[data-map-form] input[name=name-ru]");
    await mod.click("[data-map-form] [type=submit]");
    await mod.waitForSelector("[data-map-form] .form-error:has-text('название')");
    await mod.fill("[data-map-form] input[name=name-ru]", "Тихая гавань");
    await mod.fill("[data-map-form] textarea[name=text-ru]", "Сюда заходят корабли переждать бурю.");
    await mod.fill("[data-map-form] input[name=name-en]", "The Quiet Harbour");
    await mod.locator("[data-map-card]").screenshot({ path: `${SHOTS}/map-editor-new.png` });
    await mod.click("[data-map-form] [type=submit]");
    await mod.waitForSelector(".map-pin:has-text('Тихая гавань')");
    const world = await getDoc("world/places");
    const places = world && world.places.mapValue.fields;
    assert(places && Object.keys(places).length === 14 && places.abbey, "the built-in places are copied in, plus one: " + Object.keys(places || {}).length);
    const id = Object.keys(places).find((k) => places[k].mapValue.fields.ru.mapValue.fields.name.stringValue === "Тихая гавань");
    assert(/^p[a-z]{9}$/.test(id), "new id " + id);
    await mod.screenshot({ path: `${SHOTS}/map-editor.png` });
    // readers see it, with the English name in English
    await author.reload();
    await author.waitForSelector(`.map-pin[data-place=${id}]:has-text('Тихая гавань')`);
    await author.goto(BASE + "write.html");
    await author.waitForSelector(`select[data-place-select] option[value=${id}]`, { state: "attached" });
    // hiding it takes it off the map and the story form
    await mod.click(`.map-pin[data-place=${id}]`);
    await mod.waitForSelector("[data-map-form] input[name=hidden]");
    assert(await mod.$("[data-map-form] [data-map-delete]"), "the owner may delete an empty place");
    await mod.check("[data-map-form] input[name=hidden]");
    await mod.click("[data-map-form] [type=submit]");
    await mod.waitForSelector(`.map-pin.hid[data-place=${id}]`);
    await author.goto(BASE + "map.html");
    await author.waitForSelector(".map-pin[data-place=abbey]");
    assert(!(await author.$(`.map-pin[data-place=${id}]`)), "hidden from readers");
    // a place with stories cannot be deleted
    await mod.click(".map-pin[data-place=abbey]", { force: true }); // its halo pulses, so it never stands still
    await mod.waitForSelector("[data-map-form] .map-ed-note:has-text('Здесь историй')");
    assert(!(await mod.$("[data-map-form] [data-map-delete]")), "no delete for a place with stories");
    await mod.click("[data-map-form] [data-map-cancel]");
    // the owner deletes the empty one
    await mod.click(`.map-pin[data-place=${id}]`);
    await mod.click("[data-map-form] [data-map-delete]");
    await mod.waitForFunction((id) => !document.querySelector(`.map-pin[data-place=${id}]`), id);
    const after = await getDoc("world/places");
    assert(!after.places.mapValue.fields[id] && Object.keys(after.places.mapValue.fields).length === 13, "deleted");
  });
    await check("phone layout", async () => {
    const phone = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.goto(BASE + "write.html");
    await phone.waitForSelector("[data-gate] .c-gate");
    await shot(phone, "t07-phone-write");
    // the form starts on the first screen, right under the title
    const top = await phone.$eval("[data-gate]", (el) => el.getBoundingClientRect().top);
    assert(top < 844, "form area on the first screen: " + top);
    await phone.goto(BASE + "add.html");
    await phone.waitForSelector("[data-mine] .c-gate");
    await shot(phone, "t07b-phone-mine");
    await phone.goto(BASE + "story.html#tale-" + taleId);
    await phone.waitForSelector("[data-reader] h1:text('Перевозчик и река')");
    await phone.evaluate(() => document.querySelector("[data-source]").scrollIntoView({ behavior: "instant", block: "center" }));
    await shot(phone, "t08-phone-source");
    await phone.context().close();
  });
  await check("someone else's classic is signed by its author, with the sender beside it", async () => {
    const uid = await uidOf("Сказитель Тарас");
    await unpace(uid);
    await author.goto(BASE + "write.html");
    await author.waitForSelector("#tale-form:not([hidden])");
    assert(await author.isHidden("#tf-origin"), "the author field is only for classics");
    await fillTale(author, { genre: "fairy", title: "Старинная сказка", summary: "Сказка известного автора для проверки подписи.", body: BODY, type: "classic", note: "Сборник сказок, 1833" });
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-error]:has-text('автора оригинала')");
    await author.fill("#tf-origin", "А. С. Пушкин");
    await author.click("[data-send]");
    await author.waitForSelector("#tale-form [data-note]:has-text('История отправлена')");
    await mod.goto(BASE + "add.html");
    await mod.waitForSelector(".q-item:has-text('Старинная сказка') .tale-meta:has-text('Классика (А. С. Пушкин)')");
    await mod.click(".q-item:has-text('Старинная сказка') [data-tale-act=publish]");
    await mod.waitForSelector("[data-queue]:has-text('Новых историй на проверку нет')");
    const tale = (await list("tales")).find((x) => x.title === "Старинная сказка");
    assert(tale.origin === "А. С. Пушкин" && (await catalogItems())[tale.id].origin === "А. С. Пушкин", "stored: " + JSON.stringify(tale.origin));
    const v = await newPage();
    await v.goto(BASE + "stories.html");
    await v.waitForSelector("[data-catalog] .card:has-text('Старинная сказка') .author:text-is('А. С. Пушкин')");
    await v.goto(BASE + "story.html#tale-" + tale.id);
    await v.waitForSelector("[data-meta] .author:text-is('А. С. Пушкин')");
    await v.waitForSelector("[data-meta] .sender:has-text('Прислано: Сказитель Тарас') a[href='profile.html#" + uid + "']");
    await shot(v, "t07-classic");
    await v.context().close();
  });
  await check("deleting the account removes the reader's stories", async () => {
    await author.goto(BASE + "add.html");
    await author.click("[data-account] .account-btn");
    await author.click(".modal [data-go=delete]");
    await author.fill(".modal #f-password", "secret-pass-1");
    // a story was sent today: the daily limit lives in the profile, so it cannot go yet
    await author.click(".modal [type=submit]");
    await author.waitForSelector(".modal [data-error]:text-matches('можно будет удалить')");
    assert((await list("tales")).length > 0, "nothing deleted while the limit runs");
    const uid = await uidOf("Сказитель Тарас");
    const old = { timestampValue: "2020-01-01T00:00:00Z" };
    const r = await fetch(api("users/" + uid) + "?updateMask.fieldPaths=lastSubmitAt&updateMask.fieldPaths=sendsFrom&updateMask.fieldPaths=lastCommentAt", {
      method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { lastSubmitAt: old, sendsFrom: old, lastCommentAt: old } })
    });
    assert(r.ok, "move the limits back: " + r.status);
    await author.click(".modal [type=submit]");
    await author.waitForSelector("[data-account] [data-act=signin]");
    assert((await list("tales")).length === 0, "tales gone");
    assert((await list("submissions")).length === 0, "submissions gone");
    assert(Object.keys(await catalogItems()).length === 0, "catalog entries gone");
  });

  console.log(consoleErrors.length ? "console errors:\n  " + [...new Set(consoleErrors)].join("\n  ") : "no console errors");
} finally {
  await browser.close();
  server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

function page_dialogs(page) { page.on("dialog", (d) => d.accept()); }
