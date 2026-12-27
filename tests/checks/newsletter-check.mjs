// The newsletter: the Worker (cloudflare/newsletter-worker.js) runs here in Node
// with stand-ins for Brevo, App Check's keys and Cloudflare's cache, and the
// site's form and newsletter.html talk to it in the browser. No mail is sent.
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { build, drafts } from "../../tools/newsletter/build.mjs";

const require = createRequire(import.meta.url);
const { serve } = require("../serve.cjs");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(process.env.SITE || path.join(HERE, "..", ".."));
const SDK_DIR = path.join(HERE, "..", "node_modules", "firebase");
const PORT = 8776;

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++; else { failed++; console.log("FAIL " + name + (detail ? "\n     " + detail : "")); }
}

/* ---- Stand-ins ---- */
const b64 = (x) => Buffer.from(x).toString("base64url");
const rsa = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", rsa.publicKey)), kid: "k1" };
async function appCheck(change = {}, header = {}) {
  const claims = { iss: "https://firebaseappcheck.googleapis.com/475184734405", aud: ["projects/475184734405"], sub: "1:475184734405:web:bd0af0cb86dea76d2dd0ac", exp: Math.floor(Date.now() / 1000) + 600, ...change };
  const head = b64(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "k1", ...header })) + "." + b64(JSON.stringify(claims));
  return head + "." + b64(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", rsa.privateKey, Buffer.from(head))));
}

const brevo = { lists: [], folders: [], contacts: new Map(), campaigns: [], mail: [], calls: [], down: false };
const json = (status, data) => new Response(data === undefined ? null : JSON.stringify(data), { status });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), method = init.method || "GET", body = init.body ? JSON.parse(init.body) : null;
  if (u.hostname === "firebaseappcheck.googleapis.com") return json(200, { keys: [jwk] });
  if (u.hostname !== "api.brevo.com") throw new Error("unexpected request to " + url);
  const p = u.pathname.replace("/v3", "");
  brevo.calls.push(method + " " + p);
  if (init.headers["api-key"] !== "test-key") return json(401, { code: "unauthorized" });
  if (brevo.down) return json(500, { code: "down" });
  if (p === "/contacts/lists") {
    if (method === "GET") return json(200, { count: brevo.lists.length, ...(brevo.lists.length ? { lists: brevo.lists } : {}) });
    brevo.lists.push({ id: brevo.lists.length + 5, name: body.name }); return json(201, { id: brevo.lists.length + 4 });
  }
  if (p === "/contacts/folders") {
    if (method === "GET") return json(200, { folders: brevo.folders });
    brevo.folders.push({ id: 3, name: body.name }); return json(201, { id: 3 });
  }
  if (p === "/emailCampaigns") {
    if (method === "GET") return json(200, { count: brevo.campaigns.length, ...(brevo.campaigns.length ? { campaigns: brevo.campaigns } : {}) });
    const list = body.recipients.listIds[0];
    if (![...brevo.contacts.values()].some((c) => c.listIds.includes(list))) return json(400, { code: "invalid_parameter", message: "There are no contacts associated with the given recipients info" });
    brevo.campaigns.push({ id: brevo.campaigns.length + 1, name: body.name, status: "draft", list }); return json(201, { id: brevo.campaigns.length });
  }
  if (p === "/smtp/email") { brevo.mail.push(body); return json(201, { messageId: "1" }); }
  if (p === "/contacts" && method === "POST") {
    const c = brevo.contacts.get(body.email) || { listIds: [] };
    c.listIds = [...new Set([...c.listIds, ...body.listIds])];
    c.emailBlacklisted = !!body.emailBlacklisted;
    brevo.contacts.set(body.email, c);
    return brevo.contacts.size ? json(204) : json(201, { id: 1 });
  }
  const who = decodeURIComponent(p.replace("/contacts/", "")), c = brevo.contacts.get(who);
  if (!c) return json(404, { code: "document_not_found" });
  if (method === "GET") return json(200, { email: who, ...c });
  if (method === "PUT") { c.listIds = c.listIds.filter((id) => !body.unlinkListIds.includes(id)); return json(204); }
  if (method === "DELETE") { brevo.contacts.delete(who); return json(204); }
  return json(400, {});
};
const cache = new Map();
globalThis.caches = { default: { match: async (r) => cache.get(r.url), put: async (r, v) => { cache.set(r.url, v); } } };
const logged = [];
const consoleError = console.error;
console.error = (...a) => logged.push(a.join(" "));

const source = fs.readFileSync(path.join(SITE, "cloudflare/newsletter-worker.js"), "utf8");
const worker = (await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"))).default;
const env = { BREVO_API_KEY: "test-key" };
async function post(body, { origin = "https://jojoing.com", e = env } = {}) {
  const r = await worker.fetch(new Request("https://jojoing.com/api/newsletter", { method: "POST", headers: { origin }, body: typeof body === "string" ? body : JSON.stringify(body) }), e);
  return { status: r.status, ...(await r.json()) };
}
const linkIn = (mail, what) => new URL(new RegExp('href="([^"]*' + what + '=[^"]*)"').exec(mail.htmlContent)[1].replace(/&amp;/g, "&")).searchParams.get(what);

/* ---- The Worker ---- */
const good = await appCheck();
const ask = (email, lang = "ru", more = {}) => post({ action: "subscribe", email, lang, check: good, ...more });

check("GET says whether the key is there", (await (await worker.fetch(new Request("https://jojoing.com/api/newsletter"), {})).json()).ready === false);
check("without the key nothing works", (await post({ action: "subscribe" }, { e: {} })).status === 503);
check("another site is refused", (await post({ action: "subscribe", email: "a@b.co", check: good }, { origin: "https://evil.example" })).status === 403);
check("broken JSON", (await post("{")).status === 400);
check("null body", (await post("null")).status === 400);
for (const bad of ["", "x", "a@b", "a@b.c", "a b@c.co", "a@b.co,c@d.co", "<a@b.co>"]) check("bad address: " + bad, (await ask(bad)).error === "email");
for (const [name, token] of Object.entries({
  none: undefined, junk: "a.b.c", expired: await appCheck({ exp: 1 }), "another project": await appCheck({ aud: ["projects/1"] }),
  "another issuer": await appCheck({ iss: "https://example.com" }), "another app": await appCheck({ sub: "1:2:web:3" }), "alg none": await appCheck({}, { alg: "none" }),
  "changed": good.slice(0, -8) + "AAAAAAAA"
})) check("App Check token " + name + " is refused", (await ask("bot@example.com", "ru", { check: token })).status === 403);
check("a bot that fills the hidden field gets nothing", (await ask("bot@example.com", "ru", { website: "x" })).ok && brevo.mail.length === 0);

check("a reader's address is taken", (await ask("Reader@Example.com")).ok === true, logged.join("\n"));
check("one letter goes out, in Russian", brevo.mail.length === 1 && brevo.mail[0].to[0].email === "reader@example.com" && /Подтвердите/.test(brevo.mail[0].subject));
check("not on the list before confirming", brevo.contacts.size === 0);
await ask("reader@example.com");
check("asking again at once sends no second letter", brevo.mail.length === 1);

const link = linkIn(brevo.mail[0], "confirm");
check("a changed link is refused", (await post({ action: "confirm", token: link.slice(0, -4) + "AAAA" })).error === "link");
check("a confirmation link cannot unsubscribe", (await post({ action: "leave", token: link })).error === "link");
check("no token", (await post({ action: "confirm" })).error === "link");
check("the link confirms", (await post({ action: "confirm", token: link })).ok, logged.join("\n"));
const id = (l) => brevo.lists.find((x) => x.name === "JoJo ING · " + l).id;
check("the four lists are made", brevo.lists.length === 4 && brevo.folders.length === 1);
check("on the Russian list", String(brevo.contacts.get("reader@example.com").listIds) === String(id("RU")));
check("a welcome letter goes out", brevo.mail.length === 2 && /Добро пожаловать/.test(brevo.mail[1].subject));
await post({ action: "confirm", token: link });
check("opening the link twice: one welcome letter", brevo.mail.length === 2);

cache.clear();
await ask("reader@example.com", "he");
await post({ action: "confirm", token: linkIn(brevo.mail[2], "confirm") });
check("another language replaces the first", String(brevo.contacts.get("reader@example.com").listIds) === String(id("HE")));
check("the Hebrew letter reads right to left", /<html lang="he" dir="rtl">/.test(brevo.mail[2].htmlContent));

const leaveLink = linkIn(brevo.mail[3], "leave");
check("the welcome letter's link unsubscribes", (await post({ action: "leave", token: leaveLink })).ok && !brevo.contacts.has("reader@example.com"));
check("and once more without an error", (await post({ action: "leave", token: leaveLink })).ok);

brevo.contacts.set("back@example.com", { listIds: [], emailBlacklisted: true });
await ask("back@example.com", "uk");
await post({ action: "confirm", token: linkIn(brevo.mail.at(-1), "confirm") });
check("someone who left can come back", brevo.contacts.get("back@example.com").emailBlacklisted === false);

const now = Date.now;
await ask("late@example.com", "en");
const late = linkIn(brevo.mail.at(-1), "confirm");
Date.now = () => now() + 8 * 86400e3;
check("a link older than 7 days is refused", (await post({ action: "confirm", token: late })).error === "link");
Date.now = now;

brevo.down = true;
check("Brevo is down: an error, not a success", (await ask("down@example.com", "en")).status === 502);
check("the log has no address in it", logged.length > 0 && !logged.some((l) => /@/.test(l)), logged.join("\n"));
brevo.down = false;

/* ---- Drafts in Brevo ---- */
process.env.BREVO_API_KEY = "test-key";
const names = () => brevo.campaigns.map((c) => c.name).join(", ");
const say = console.log;
console.log = () => {};
brevo.contacts.clear();
brevo.contacts.set("ru@example.com", { listIds: [id("RU")] });
await drafts("2027-01");
check("a draft only for a language with subscribers", names() === "JoJo ING 2027-01 · RU", names());
brevo.contacts.set("he@example.com", { listIds: [id("HE")] });
await drafts("2027-01");
check("run again: only the missing language, no second copy", names() === "JoJo ING 2027-01 · RU, JoJo ING 2027-01 · HE" && brevo.campaigns[1].list === id("HE"), names());
check("a letter with blanks makes no draft", await drafts("month").then(() => false, (e) => /blanks/.test(e.message)) && brevo.campaigns.length === 2);
console.log = say;
brevo.contacts.clear();

/* ---- The letters ---- */
const letters = build(fs.mkdtempSync(path.join(os.tmpdir(), "letters-")));
const site = new Set(fs.readdirSync(SITE));
const slugs = [...fs.readFileSync(path.join(SITE, "js/stories.js"), "utf8").matchAll(/"slug": "([^"]+)"/g)].map((m) => m[1]);
for (const { file, letter } of letters) {
  const html = worker.kit.letterHTML(letter), text = worker.kit.letterText(letter);
  const flat = JSON.stringify(letter);
  check(file + ": a subject of up to 70 characters", letter.subject.length > 0 && letter.subject.length <= 70, letter.subject);
  check(file + ": no undefined", !/undefined|null|\{lang\}/.test(html + text));
  if (letter.lang === "en") check(file + ": no Cyrillic", !/[А-я]/.test(flat));
  if (letter.lang === "he") check(file + ": in Hebrew", !/[А-я]/.test(flat) && /[א-ת]/.test(letter.subject));
  if (letter.lang === "uk") check(file + ": no Russian letters", !/[ыэъё]/i.test(flat), (flat.match(/\S*[ыэъё]\S*/i) || [])[0]);
  if (letter.lang === "ru") check(file + ": no Ukrainian letters", !/[іїєґ]/i.test(flat));
  if (!file.startsWith("confirm")) check(file + ": a way to unsubscribe", /\{\{ unsubscribe \}\}|leave=/.test(html));
  for (const m of html.matchAll(/(?:href|src)="https:\/\/jojoing\.com\/([^"?#]*)/g)) {
    const page = m[1], story = /^story-(.+?)(-en|-he|-uk)?\.html$/.exec(page);
    check(file + ": the link leads somewhere: " + page, story ? slugs.includes(story[1]) : page.includes("/") ? fs.existsSync(path.join(SITE, page)) : site.has(page));
  }
}

/* ---- The site ---- */
const srv = await serve(SITE, PORT);
const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP jojoing.test 127.0.0.1"] });
const config = fs.readFileSync(path.join(SITE, "js/config.js"), "utf8");
const RECAPTCHA = 'var cbs=[];window.grecaptcha={enterprise:{ready:function(cb){setTimeout(cb,50)},render:function(el,o){cbs.push(o.callback);return 0},execute:function(){cbs.forEach(function(c){c()});return Promise.resolve("rc-token")}}};';
async function open(page, { recaptcha = true, cfg = config, worker: answerFrom = true, width = 1100 } = {}) {
  const ctx = await browser.newContext({ locale: "ru-RU", viewport: { width, height: 900 } });
  const seen = { errors: [], posts: 0 };
  await ctx.route("**/js/config.js*", (r) => r.fulfill({ contentType: "text/javascript", body: cfg }));
  await ctx.route(/www\.gstatic\.com\/firebasejs\/[\d.]+\//, (r) => r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(path.join(SDK_DIR, new URL(r.request().url()).pathname.split("/").pop())) }));
  await ctx.route(/www\.google\.com\/recaptcha\//, (r) => (recaptcha ? r.fulfill({ contentType: "text/javascript", body: RECAPTCHA }) : r.abort()));
  await ctx.route(/googleapis\.com/, (r) => (/firebaseappcheck/.test(r.request().url())
    ? r.fulfill({ contentType: "application/json", body: JSON.stringify({ token: good, ttl: "3600s" }) })
    : r.fulfill({ contentType: "application/json", body: '[{"readTime":"2026-01-01T00:00:00Z"}]' })));
  await ctx.route("**/api/newsletter", async (r) => {
    seen.posts++;
    if (!answerFrom) return r.fulfill({ status: 405, body: "<html>" });
    const res = await worker.fetch(new Request("https://jojoing.com/api/newsletter", { method: "POST", headers: { origin: "https://jojoing.com" }, body: r.request().postData() }), env);
    return r.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => seen.errors.push(e.message));
  p.on("console", (m) => { if (/violates|Content Security/.test(m.text())) seen.errors.push(m.text().slice(0, 200)); });
  await p.goto(`http://jojoing.test:${PORT}/${page}`);
  return { ctx, p, seen };
}
const shots = process.env.SHOTS;
const shot = async (p, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, name + ".png") }); } };
const message = (p, kind) => p.waitForSelector(".form-status.is-" + kind, { timeout: 15000 }).then((el) => el.textContent());

{
  const { ctx, p, seen } = await open("index.html");
  await p.fill("#sub-email", "home@example.com");
  await p.click("#subscribe-form button[type=submit]");
  check("no consent, no request", seen.posts === 0);
  await p.check("#subscribe-form [name=consent]");
  await p.click("#subscribe-form button[type=submit]");
  check("home page: subscribed", /Почти готово/.test(await message(p, "success")));
  await p.locator("#subscribe").scrollIntoViewIfNeeded();
  await shot(p, "home-form");
  check("the footer links to the newsletter", await p.locator('.site-footer a[href="newsletter.html"]').count() === 1);
  check("home page: no errors", !seen.errors.length, seen.errors.join("\n"));
  await ctx.close();
}
{
  const { ctx, p, seen } = await open("newsletter.html?lang=ru&confirm=" + linkIn(brevo.mail.at(-1), "confirm"));
  await p.waitForSelector('[data-newsletter-state="confirmed"]:not([hidden])', { timeout: 10000 });
  check("the letter's link confirms on the page", brevo.contacts.has("home@example.com"));
  check("the address leaves the address bar", !/confirm/.test(p.url()) && /lang=ru/.test(p.url()), p.url());
  check("no form after confirming", !(await p.isVisible("#subscribe-form")));
  await shot(p, "confirmed");
  check("confirming: no errors", !seen.errors.length, seen.errors.join("\n"));
  await ctx.close();
}
{
  const { ctx, p, seen } = await open("newsletter.html?lang=he&leave=" + linkIn(brevo.mail.at(-1), "leave"), { width: 390 });
  await p.waitForSelector("[data-newsletter-leave]");
  check("unsubscribing asks first", seen.posts === 0 && brevo.contacts.has("home@example.com"));
  check("no sideways scrolling on a phone", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(p, "leave-he-phone");
  await p.click("[data-newsletter-leave]");
  await p.waitForSelector('[data-newsletter-state="left"]:not([hidden])');
  check("unsubscribed", !brevo.contacts.has("home@example.com"));
  await ctx.close();
}
{
  // The form after a story: subscribe there, confirm in the same browser, and it is gone.
  const { ctx, p, seen } = await open("story.html?lang=ru#story-101", { width: 390 });
  await p.fill("#sub-email", "story@example.com");
  await p.click("#subscribe-form button[type=submit]");
  check("story: no consent, no request", seen.posts === 0);
  await p.check("#subscribe-form [name=consent]");
  await p.click("#subscribe-form button[type=submit]");
  check("story: subscribed", /Почти готово/.test(await message(p, "success")));
  check("story: the form comes after the next story and before the comments", await p.evaluate(() => {
    const el = document.querySelector("[data-story-subscribe]");
    return el.previousElementSibling.matches("[data-pager]") && el.nextElementSibling.id === "comments";
  }));
  check("story: no sideways scrolling on a phone", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.locator("[data-story-subscribe]").scrollIntoViewIfNeeded();
  await shot(p, "story-phone");
  const go = async (page) => { await p.goto("about:blank"); await p.goto(`http://jojoing.test:${PORT}/${page}`); };
  await go("story.html?lang=ru#story-101");
  check("story: still offered until confirmed", await p.isVisible("[data-story-subscribe]"));
  await go("newsletter.html?lang=ru&confirm=" + linkIn(brevo.mail.at(-1), "confirm"));
  await p.waitForSelector('[data-newsletter-state="confirmed"]:not([hidden])', { timeout: 10000 });
  await go("story.html?lang=ru#story-101");
  await p.waitForSelector("[data-pager] a");
  check("story: not offered to a subscriber", await p.locator("[data-story-subscribe]").count() === 0);
  await go("newsletter.html?lang=ru&leave=" + linkIn(brevo.mail.at(-1), "leave"));
  await p.click("[data-newsletter-leave]");
  await p.waitForSelector('[data-newsletter-state="left"]:not([hidden])');
  await go("story.html?lang=ru#story-101");
  check("story: offered again after unsubscribing", await p.isVisible("[data-story-subscribe]"));
  check("story: no errors", !seen.errors.length, seen.errors.join("\n"));
  await ctx.close();
}
for (const [lang, width] of [["he", 390], ["ru", 1200], ["en", 1200], ["uk", 390]]) {
  const { ctx, p } = await open("story.html?lang=" + lang + "#story-101", { width });
  await p.locator("[data-story-subscribe]").scrollIntoViewIfNeeded();
  check("story form fits: " + lang, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(p, "story-" + lang);
  await ctx.close();
}
{
  const { ctx, p } = await open("newsletter.html?lang=en&confirm=broken");
  await p.waitForSelector('[data-newsletter-state="expired"]:not([hidden])');
  check("the page has its own title", (await p.textContent("h1")) === "A letter from the castle");
  check("a broken link offers the form", await p.isVisible("#subscribe-form"));
  await shot(p, "expired-en");
  await ctx.close();
}
{
  const { ctx, p } = await open("newsletter.html", { recaptcha: false });
  check("a plain visit shows only the form", !(await p.isVisible("[data-newsletter-link]")) && await p.isVisible("#subscribe-form"));
  await shot(p, "page-ru");
  await p.fill("#sub-email", "blocked@example.com");
  await p.check("[name=consent]");
  await p.click("#subscribe-form button[type=submit]");
  check("reCAPTCHA is blocked: says what to do", /блокировщик/.test(await message(p, "error")));
  await ctx.close();
}
{
  const { ctx, p } = await open("newsletter.html", { worker: false });
  await p.fill("#sub-email", "a@example.com");
  await p.check("[name=consent]");
  await p.click("#subscribe-form button[type=submit]");
  check("the Worker is missing: an error", /Не получилось подписаться/.test(await message(p, "error")));
  await ctx.close();
}
{
  const { ctx, p } = await open("index.html", { cfg: config.replace(/newsletter: "[^"]*"/, 'newsletter: ""') });
  check("switched off in config.js: nothing is offered", await p.locator("#subscribe-form, [data-subscribe-link], .site-footer a[href='newsletter.html']").count() === 0);
  await ctx.close();
}
await browser.close();
srv.close();
console.error = consoleError;
console.log(`newsletter: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
