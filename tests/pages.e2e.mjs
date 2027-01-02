// End-to-end check of the stories' own pages (tools/build-pages.mjs): what crawlers and link previews see, and the site working on them.
// Run from tests/: npm run test:pages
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
const PORT = 8770;
const BASE = `http://127.0.0.1:${PORT}/`;
const PROJECT = "demo-jojo";

// A copy of the site whose CSP also lets the pages reach the local emulators.
const SERVED = path.join(os.tmpdir(), "jojoing-test-pages");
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
  // the 404 checks load missing pages on purpose
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED/.test(m.text()) && !expected400(m) && !/status of 404/.test(m.text())) consoleErrors.push(m.text()); });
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


const { execFileSync } = await import("node:child_process");
const NOJS = { javaScriptEnabled: false };
async function rawPage(file) {
  const res = await fetch(BASE + file);
  return { status: res.status, html: await res.text() };
}
const meta = (html, prop) => ((html.match(new RegExp('<meta (?:property|name)="' + prop + '" content="([^"]*)"')) || [])[1] || "");

try {
  /* ---------- A reader's story in the database, then the build ---------- */
  const TALE = "PagesTaleAAAAAAAAA01", NEW_TALE = "PagesTaleNotBuilt002";
  const at = new Date("2026-12-10T10:00:00Z");
  const body = ["## Начало", "Жила-была **ведьма** у болота. " + "Слова ".repeat(60), "<script>alert(1)</script> осталось текстом.", "## Конец", "И всё."].join("\n");
  const STORY = { uid: "AuthorUidAuthorUid01", authorName: "Мара", lang: "ru", genre: "dark", title: "Ведьма с болота", summary: "Короткая история о ведьме, которая жила у болота.", body, sourceType: "own", sourceNote: "", ai: false, place: "", publishedAt: at, updatedAt: at, from: "x" };
  await put("tales/" + TALE, STORY);
  await put("catalog/tales", { last: TALE, items: { [TALE]: { lang: "ru", genre: "dark", title: "Ведьма с болота", summary: "Короткая история о ведьме, которая жила у болота.", uid: "AuthorUidAuthorUid01", authorName: "Мара", words: 70, publishedAt: at, updatedAt: at, ai: false, place: "", voice: true } } });

  await check("the build writes a page for every classic in each language and for the reader's story", async () => {
    const out = execFileSync("node", [path.join(SITE, "tools/build-pages.mjs"), "--site=" + SERVED], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", GCLOUD_PROJECT: PROJECT }, encoding: "utf8" });
    assert(/readers' stories: 1/.test(out) && /story pages: 57/.test(out), out);
    for (const f of ["story-the-monkeys-paw.html", "story-the-monkeys-paw-en.html", "story-the-monkeys-paw-he.html", "story-the-monkeys-paw-uk.html", "tale-" + TALE + ".html"]) assert(fs.existsSync(path.join(SERVED, f)), f);
    const sitemap = fs.readFileSync(path.join(SERVED, "sitemap.xml"), "utf8");
    assert(sitemap.includes("<loc>https://jojoing.com/story-golem-of-prague-he.html</loc>"), "classic in the sitemap");
    assert(sitemap.includes("<loc>https://jojoing.com/tale-" + TALE + ".html</loc>"), "tale in the sitemap");
    assert(!sitemap.includes("story.html"), "no empty template in the sitemap");
    // a second build replaces its part of the sitemap instead of adding to it
    execFileSync("node", [path.join(SITE, "tools/build-pages.mjs"), "--site=" + SERVED, "--no-tales"]);
    const again = fs.readFileSync(path.join(SERVED, "sitemap.xml"), "utf8");
    assert((again.match(/<!-- stories -->/g) || []).length === 1 && !again.includes("tale-" + TALE), "rebuilt once");
    execFileSync("node", [path.join(SITE, "tools/build-pages.mjs"), "--site=" + SERVED], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", GCLOUD_PROJECT: PROJECT } });
  });

  await check("crawlers see the story, its previews and its languages without scripts", async () => {
    const { status, html } = await rawPage("story-the-monkeys-paw-en.html");
    assert(status === 200, "status " + status);
    assert(/<html lang="en" dir="ltr" data-page-lang="en">/.test(html), "html lang");
    assert(html.includes("<title>The Monkey&#39;s Paw — JoJo ING</title>"), "title");
    assert(meta(html, "og:title") === "The Monkey&#39;s Paw — JoJo ING" && meta(html, "og:type") === "article", "og");
    assert(meta(html, "og:image") === "https://jojoing.com/images/covers/story-102.png", "og image " + meta(html, "og:image"));
    assert(html.includes('<link rel="canonical" href="https://jojoing.com/story-the-monkeys-paw-en.html">'), "canonical");
    assert(html.includes('hreflang="he" href="https://jojoing.com/story-the-monkeys-paw-he.html"'), "hreflang");
    assert(html.includes('hreflang="uk" href="https://jojoing.com/story-the-monkeys-paw-uk.html"'), "hreflang uk");
    const uk = await rawPage("story-the-monkeys-paw-uk.html");
    assert(/<html lang="uk" dir="ltr" data-page-lang="uk">/.test(uk.html) && uk.html.includes("<title>Мавпяча лапа — JoJo ING</title>"), "Ukrainian page");
    assert(uk.html.includes('data-i18n="reader.back">Усі історії<'), "page words in Ukrainian");
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]*)<\/script>/)[1]);
    assert(ld["@type"] === "ShortStory" && ld.inLanguage === "en" && ld.author.name === "W. W. Jacobs" && ld.wordCount > 1000, JSON.stringify(ld).slice(0, 300));
    const page = await newPage(NOJS);
    await page.goto(BASE + "story-the-monkeys-paw-en.html");
    assert((await page.innerText("h1")) === "The Monkey's Paw", "h1");
    assert((await page.locator("[data-text] p").count()) > 50, "the text is in the page");
    assert((await page.innerText(".reader-head .back")).trim() === "All stories", "page words in English");
    await shot(page, "pages-01-nojs");
    const tale = await rawPage("tale-" + TALE + ".html");
    assert(meta(tale.html, "og:description") === "Короткая история о ведьме, которая жила у болота.", "tale description");
    assert(!tale.html.includes("<script>alert(1)") && tale.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), "the reader's text is escaped");
    assert(!/hreflang/.test(tale.html.split("</head>")[0].replace(/og:locale/g, "")), "a reader's story has one language");
    await page.goto(BASE + "tale-" + TALE + ".html");
    assert(await page.isVisible("[data-toc] [data-go-chapter='1']"), "contents without scripts");
    assert(await page.locator("[data-text] strong:text('ведьма')").count() === 1, "formatting");
  });

  await check("the home page and the catalog link to the stories without scripts, once", async () => {
    // the site is built three times above: the cards are replaced, not added
    const cards = (html) => [...html.matchAll(/<a class="card" href="([^"]+)"/g)].map((m) => m[1]);
    const home = cards((await rawPage("index.html")).html), all = cards((await rawPage("stories.html")).html);
    assert(home.length === 3 && home[0] === "story-yuki-onna.html", "home: " + home);
    assert(all.length === 15 && new Set(all).size === 15 && all.includes("story-the-monkeys-paw.html"), "catalog: " + all);
    for (const file of all) assert((await rawPage(file)).status === 200, file);
    const en = (await rawPage("story-the-monkeys-paw-en.html")).html;
    assert(/<a class="next" href="story-vasilisa-the-beautiful-en\.html"><span class="dir">Next</.test(en), "a story links to the next one in its language");
    const page = await newPage(NOJS);
    await page.goto(BASE + "stories.html");
    assert(await page.isVisible(".card[href='tale-" + TALE + ".html'] h3:text('Ведьма с болота')"), "the card is seen");
    assert(await page.isVisible(".card[href='tale-" + TALE + ".html'] .card-voice:has-text('Читает автор')"), "the card says that its author reads it");
    await shot(page, "pages-04-catalog-nojs");
  });

  await check("a reader's story has a picture of its own look in link previews", async () => {
    const image = meta((await rawPage("tale-" + TALE + ".html")).html, "og:image");
    assert(/^https:\/\/jojoing\.com\/images\/covers\/dark-[0-4][0-2]\.png$/.test(image), image);
    assert(fs.existsSync(path.join(SERVED, new URL(image).pathname)), "the picture exists");
    // every look a cover can have has its picture, and it is the look the site draws
    const page = await newPage();
    await page.goto(BASE + "stories.html");
    const looks = await page.evaluate(() => ["epic", "fairy", "dark", "myth"].flatMap((g) =>
      [...new Set(Array.from({ length: 300 }, (_, i) => { const l = window.JOJO_ART.look(g, i + 1); return g + "-" + l.scene + l.sky; }))]));
    assert(looks.length === 60, "looks: " + looks.length);
    for (const l of looks) assert(fs.existsSync(path.join(SITE, "images/covers/" + l + ".png")), l + ".png: run node tools/covers.mjs");
  });

  await check("a cover picked by the author is on the story's page, its card and its link preview", async () => {
    await put("tales/" + TALE, { ...STORY, cover: "myth-21" });
    execFileSync("node", [path.join(SITE, "tools/build-pages.mjs"), "--site=" + SERVED], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", GCLOUD_PROJECT: PROJECT }, encoding: "utf8" });
    const { html } = await rawPage("tale-" + TALE + ".html");
    assert(meta(html, "og:image") === "https://jojoing.com/images/covers/myth-21.png", meta(html, "og:image"));
    assert(html.includes('data-story-cover="myth-21"'), "the page names it");
    const page = await newPage();
    await page.goto(BASE + "tale-" + TALE + ".html");
    await page.waitForSelector("[data-cover] svg");
    // names inside a drawing start with its genre, the story's id and its look
    assert(/jjmyth\d+p21w/.test(await page.innerHTML("[data-cover]")), "the reading page draws it");
    assert(/jjmyth\d+p21w/.test((await rawPage("stories.html")).html), "the built card draws it");
    await put("tales/" + TALE, STORY);
  });

  await check("the built pages have the series, the warnings and the tags, and the site draws the same", async () => {
    const PART2 = "PagesTalePartTwo0003", OTHER = "PagesTaleOtherAuth04", two = new Date("2026-12-11T10:00:00Z");
    const one = { ...STORY, series: "Хроники <болота>", part: 1, tags: ["magic", "ghosts"], warns: ["horror", "death"] };
    const next = { ...STORY, title: "Ведьма & жаба", series: "хроники <болота>", part: 2, publishedAt: two, updatedAt: two };
    const entry = ({ body: b, sourceType, sourceNote, from, ...rest }) => ({ ...rest, words: 70 });
    const all = { [TALE]: one, [PART2]: next, [OTHER]: { ...one, uid: "SomeoneElseSomeone02", authorName: "Лев", title: "Чужая", part: 3 } };
    for (const [id, x] of Object.entries(all)) await put("tales/" + id, x);
    await put("catalog/tales", { last: TALE, items: Object.fromEntries(Object.entries(all).map(([id, x]) => [id, entry(x)])) });
    execFileSync("node", [path.join(SITE, "tools/build-pages.mjs"), "--site=" + SERVED], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", GCLOUD_PROJECT: PROJECT }, encoding: "utf8" });
    const parts = ["[data-series]", "[data-warns]", "[data-next-part]", "[data-tags]"];
    const read = (page) => page.evaluate((list) => list.map((x) => { const e = document.querySelector(x); return e.hidden ? "" : e.innerHTML.replace(/ open=""/, ""); }), parts);
    for (const file of ["tale-" + TALE + ".html", "tale-" + PART2 + ".html", "story-the-monkeys-paw-he.html"]) {
      const quiet = await newPage(NOJS), live = await newPage();
      await quiet.goto(BASE + file);
      await live.goto(BASE + file);
      await live.waitForSelector("[data-related] .card", { timeout: 15000 }).catch(() => {});
      await live.waitForSelector("[data-thread]");
      const drawn = await read(live);
      const html = (await rawPage(file)).html;
      for (let i = 0; i < parts.length; i++) {
        const shown = await quiet.locator(parts[i]).isVisible();
        assert(shown === !!drawn[i], file + " " + parts[i] + ": shown without scripts " + shown + ", with them " + !!drawn[i]);
        if (shown) assert((await quiet.locator(parts[i]).textContent()) === (await live.locator(parts[i]).textContent()), file + " " + parts[i] + ": " + drawn[i]);
      }
      if (file.includes(TALE)) {
        assert(drawn[0].includes("часть 1 из 2") && drawn[2].includes("tale-" + PART2) && !drawn[0].includes(OTHER), drawn.join("\n"));
        assert(html.includes('"CreativeWorkSeries"') && html.includes("Магия, Призраки"), "schema.org");
      }
      await quiet.context().close();
      await live.context().close();
    }
    const cards = (await rawPage("stories.html")).html;
    assert(cards.includes('<span class="card-series"><bdi lang="ru" dir="ltr">Хроники &lt;болота&gt;</bdi> · часть 1</span>'), "the series on the built card");
    // as it was, for the checks below
    await put("tales/" + TALE, STORY);
    await put("catalog/tales", { last: TALE, items: { [TALE]: { ...entry(STORY), voice: true } } });
    fs.rmSync(path.join(SERVED, "tale-" + PART2 + ".html"));
    fs.rmSync(path.join(SERVED, "tale-" + OTHER + ".html"));
    execFileSync("node", [path.join(SITE, "tools/build-pages.mjs"), "--site=" + SERVED], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", GCLOUD_PROJECT: PROJECT } });
  });

  await check("a story's own page does not load the texts of the other stories", async () => {
    const page = await newPage(), asked = [];
    page.on("request", (r) => asked.push(r.url()));
    await page.goto(BASE + "story-the-monkeys-paw-he.html");
    await page.waitForSelector("[data-meta] [data-like-story='story-102']", { timeout: 15000 });
    assert(!asked.some((u) => /story-texts/.test(u)), "story-texts.js is loaded");
    assert((await page.locator("[data-text] p").count()) > 50, "the text stays");
    // another classic by #hash: its own page opens
    await page.goto(BASE + "story-the-monkeys-paw.html#story-106");
    await page.waitForURL(/story-golem-of-prague\.html$/);
    await page.waitForSelector("h1:text('Голем')");
  });

  await check("on the page the site works as on story.html: language, links, comments, share", async () => {
    const page = await newPage();
    await page.goto(BASE + "story-the-monkeys-paw-en.html");
    await page.waitForSelector("[data-share-actions] a, [data-share-actions] button", { timeout: 15000 });
    await page.waitForSelector("#thread[data-thread='story-102']");
    assert((await page.innerText("h1")) === "The Monkey's Paw", "h1 kept");
    await page.waitForSelector("[data-meta] [data-like-story='story-102']");
    await page.waitForSelector("[data-bookmark-slot] [data-bookmark='story-102']");
    assert(await page.getAttribute("[data-pager] .next", "href") === "story-vasilisa-the-beautiful-en.html", "next in English");
    const tg = await page.getAttribute("[data-share-actions] a[href*='t.me']", "href").catch(() => null);
    if (tg) assert(decodeURIComponent(tg).includes("/story-the-monkeys-paw-en.html"), "share link " + tg);
    await page.click(".lang-switch [data-lang=ru]");
    await page.waitForURL(/\/story-the-monkeys-paw\.html$/);
    await page.waitForSelector("h1:text('Обезьянья лапа')");
    assert((await page.getAttribute("html", "lang")) === "ru", "Russian page");
    await page.goto(BASE + "stories.html");
    await page.waitForSelector("[data-catalog] .card[href='story-the-monkeys-paw.html']", { timeout: 15000 });
    await page.waitForSelector("[data-catalog] .card[href='tale-" + TALE + ".html']");
    await page.click("[data-catalog] .card[href='tale-" + TALE + ".html']");
    await page.waitForSelector("[data-reader] h1:text('Ведьма с болота')");
    await page.waitForSelector("#thread[data-thread='tale-" + TALE + "']", { state: "attached" });
    assert(await page.locator("[data-text] script").count() === 0, "no script from the text");
    await shot(page, "pages-02-tale");
  });

  await check("a reader's story stays readable when Firebase is blocked", async () => {
    const page = await newPage();
    await page.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
    await page.goto(BASE + "tale-" + TALE + ".html");
    await page.waitForSelector("#thread .discussion-placeholder"); // community.js gave up
    assert(await page.isVisible("[data-text]") && (await page.innerText("[data-text]")).includes("Жила-была ведьма"), "the text is shown");
    assert(await page.isHidden("[data-not-found]") && await page.isHidden("[data-loading]") && await page.locator("[data-cover] svg").count() === 1, "no 'not found', the cover is there");
    await page.click(".lang-switch [data-lang=en]");
    await page.waitForSelector("html[lang=en]");
    assert(await page.isVisible("[data-text]"), "still there in English");
    // an address without a story in the page is still not found
    await page.goto(BASE + "story.html#tale-" + NEW_TALE);
    await page.waitForSelector("[data-not-found]:not([hidden])");
    consoleErrors.splice(0, consoleErrors.length, ...consoleErrors.filter((x) => !/dynamically imported module/.test(x)));
  });

  await check("home shows the discussion block only while people are talking", async () => {
    const say = (id, days) => put("comments/" + id, { thread: "project", parent: null, uid: "AuthorUidAuthorUid01", name: "Мара", avatar: "initial", photoURL: "", text: "Реплика для проверки " + id, createdAt: new Date(Date.now() - days * 864e5), likedBy: [], hidden: false, deleted: false });
    await say("RecentCommentAAAAA01", 1);
    await say("RecentCommentAAAAA02", 9);
    const page = await newPage();
    const answered = page.waitForResponse((r) => /:runQuery/.test(r.url()));
    await page.goto(BASE);
    await answered;
    await page.waitForTimeout(500);
    assert(await page.isHidden("[data-recent]"), "one fresh remark is not a discussion");
    await say("RecentCommentAAAAA03", 2);
    await page.reload();
    await page.waitForSelector("[data-recent]:not([hidden]) .recent-item");
    assert(await page.locator("[data-recent] .recent-item").count() === 2, "the old one is left out");
  });

  await check("a story without its page yet (published after the build) opens through 404.html", async () => {
    const page = await newPage();
    await page.goto(BASE + "tale-" + NEW_TALE + ".html");
    await page.waitForURL(/story\.html#tale-PagesTaleNotBuilt002$/);
    await page.goto(BASE + "story-the-monkeys-paw-xx.html");
    await page.waitForSelector("[data-page=notfound]");
    assert(/story-the-monkeys-paw-xx/.test(page.url()), "an unknown address stays a 404");
    await page.goto(BASE + "story.html#story-102");
    await page.waitForSelector("[data-reader] h1:text('Обезьянья лапа')", { timeout: 15000 });
    assert((await page.getAttribute("link[rel=canonical]", "href")) === "https://jojoing.com/story-the-monkeys-paw.html", "story.html points search engines to the page");
  });

  await check("the phone shows the story page without sideways scrolling", async () => {
    const phone = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.goto(BASE + "story-golem-of-prague-he.html");
    await phone.waitForSelector("h1:text('הגולם מפראג')");
    assert((await phone.getAttribute("html", "dir")) === "rtl", "rtl");
    assert(!(await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), "no sideways scroll");
    await shot(phone, "pages-03-phone-he");
  });

  await check("the contest lists readers' stories from the Northern Pass and follows its dates", async () => {
    const item = (title, more) => ({ lang: "ru", genre: "myth", title, summary: "История с перевала для проверки конкурса.", uid: "AuthorUidAuthorUid01", authorName: "Мара", words: 200, publishedAt: new Date("2027-01-10T10:00:00Z"), updatedAt: new Date("2027-01-10T10:00:00Z"), ai: false, place: "pass", ...more });
    await put("catalog/tales", { last: "ContestTaleAAAAAAA01", items: {
      ContestTaleAAAAAAA01: item("Снег помнит"), ContestTaleAAAAAAA02: item("Нейроснег", { ai: true }), ContestTaleAAAAAAA03: item("Другое место", { place: "hut" }),
      ContestTaleAAAAAAA04: item("Старая история", { publishedAt: new Date("2026-12-12T10:00:00Z") }), ContestTaleAAAAAAA05: item("Опоздавшая", { publishedAt: new Date("2027-02-20T10:00:00Z") })
    } });
    const at = async (time) => {
      const page = await newPage();
      await page.clock.setFixedTime(new Date(time));
      return page;
    };
    const open = await at("2027-01-31T21:58:00Z"); // 23:58 in Jerusalem
    await open.goto(BASE + "contest.html");
    await open.waitForSelector("[data-contest-entries] .card", { timeout: 15000 });
    assert((await open.locator("[data-contest-entries] .card h3").allInnerTexts()).join() === "Снег помнит", "entries: " + (await open.locator("[data-contest-entries] .card h3").allInnerTexts()));
    assert(await open.isHidden("[data-contest-none]") && await open.isHidden("[data-contest-failed]"), "no empty note");
    await shot(open, "pages-05-contest");
    await open.click(".contest-actions .btn-primary");
    await open.waitForURL(/write\.html\?place=pass$/);
    await open.waitForSelector("#tale-form:not([hidden])");
    assert((await open.inputValue("#tf-place")) === "pass", "the place is chosen");
    await open.goto(BASE);
    assert(await open.isVisible("a.status[href='contest.html']") && await open.isHidden("a.status[href='map.html']"), "home badge");
    const vote = await at("2027-01-31T22:01:00Z");
    await vote.goto(BASE + "contest.html");
    await vote.waitForSelector("[data-contest-entries] .card", { timeout: 15000 });
    assert(await vote.isHidden(".contest-actions .btn-primary") && await vote.isVisible(".status[data-contest-phase=vote]"), "voting: no more stories");
    const done = await at("2027-02-07T22:01:00Z");
    await done.goto(BASE);
    assert(await done.isHidden("a.status[href='contest.html']") && await done.isVisible("a.status[href='map.html']"), "after the contest the map is back");
    assert(await done.locator(".site-footer a[href='contest.html']").count() === 0, "no footer link");
  });

  await check("a shared link to a story in another language keeps the language the reader chose", async () => {
    const page = await newPage();
    const lang = () => page.getAttribute("html", "lang");
    await page.goto(BASE + "about.html");
    const files = [];
    page.on("request", (r) => { const m = /translations-(\w\w)\.js/.exec(r.url()); if (m) files.push(m[1]); });
    await page.click(".lang-switch [data-lang=he]");
    await page.waitForSelector("html[lang=he]");
    await page.goto(BASE + "story-the-monkeys-paw.html");
    assert(await lang() === "ru", "the story keeps its own language");
    files.length = 0;
    await page.goto(BASE + "stories.html");
    assert(await lang() === "he" && files.join() === "he", "the site stays in Hebrew and loads only it: " + await lang() + " " + files);
    // a first visit starts with the language of the page that was opened
    const fresh = await newPage({ locale: "en-US" });
    await fresh.goto(BASE + "story-the-monkeys-paw.html");
    await fresh.goto(BASE + "about.html");
    assert(await fresh.getAttribute("html", "lang") === "ru", "first visit");
  });

  await check("the contest has a page per language: link previews without scripts, addresses with them", async () => {
    const he = fs.readFileSync(path.join(SERVED, "contest-he.html"), "utf8");
    assert(/<html lang="he" dir="rtl" data-page-lang="he">/.test(he) && /og:title" content="[^"]*אגדת חורף/.test(he) && /og:url" content="https:\/\/jojoing\.com\/contest-he\.html"/.test(he), "Hebrew preview");
    const words = he.slice(he.indexOf("<title")).split("<!--").map((part, i) => (i ? part.slice(part.indexOf("-->") + 3) : part)).join(""); // without comments
    assert(!/[А-Яа-яЁё]/.test(words), "Russian left: " + (words.match(/.{0,60}[А-Яа-яЁё]{2,}.{0,40}/) || [])[0]);
    const page = await newPage();
    await page.goto(BASE + "contest.html?lang=he&utm_source=x#entries");
    await page.waitForURL(/\/contest-he\.html\?utm_source=x#entries$/);
    await page.reload();
    await page.waitForSelector("html[lang=he][data-page-lang]");
    await page.click(".lang-switch [data-lang=ru]");
    await page.waitForURL(/\/contest\.html#entries$/);
    await page.click(".lang-switch [data-lang=en]");
    await page.waitForURL(/\/contest-en\.html#entries$/);
    await page.waitForSelector("html[lang=en]");
  });

  await check("poems keep their lines, prose and dialogue stay paragraphs", async () => {
    const page = await newPage();
    await page.goto(BASE + "about.html");
    const html = (text) => page.evaluate((x) => window.JOJO_SITE.storyHTML(x.split("\n")).html, text);
    const poem = await html("Снег идёт над перевалом,\nГаснет в башне огонёк,\nПутник, старый и усталый,\nВновь ступает на порог.\n\nДверь скрипит, и ветер стылый\nГонит искры по углам,\nКто-то шепчет: «Здравствуй, милый»,\nКто-то ходит по пятам.");
    assert((poem.match(/<p class="verse">/g) || []).length === 2 && (poem.match(/<br>/g) || []).length === 6, poem);
    const spaced = await html("Раз,\n\nдва,\n\nтри,\n\nчетыре");
    assert((spaced.match(/<p/g) || []).length === 1, "a line apart: " + spaced);
    const talk = await html("— Кто там?\n— Я.\n— Входи.\n— Не могу.\nОн ушёл.");
    assert(!/verse/.test(talk) && (talk.match(/<p>/g) || []).length === 5, talk);
  });

  console.log(consoleErrors.length ? "console errors:\n  " + [...new Set(consoleErrors)].join("\n  ") : "no console errors");
  if (consoleErrors.length) failed++;
} finally {
  await browser.close();
  server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
