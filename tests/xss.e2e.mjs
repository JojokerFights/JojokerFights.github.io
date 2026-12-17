// End-to-end check of an injected document id (XSS) against the Firebase emulators.
// Run: firebase emulators:exec --only auth,firestore --project demo-jojo "node tales.e2e.mjs"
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
const SERVED = path.join(os.tmpdir(), "jojoing-test-xss");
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
async function uidOf(name) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/users`, { headers: { Authorization: "Bearer owner" } });
  const { documents = [] } = await res.json();
  const doc = documents.find((d) => d.fields.name && d.fields.name.stringValue === name);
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
const EVIL = 'x" onmouseover="window.__xss=1" onfocus="window.__xss=1" autofocus tabindex="0" data-z="';
const ts = { timestampValue: new Date().toISOString() };
async function put(p, id, fields) {
  const res = await fetch(api(p) + "?documentId=" + encodeURIComponent(id), {
    method: "POST", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields })
  });
  assert(res.ok, "seed " + p + ": " + res.status + " " + (await res.text()));
}
try {
  // What a reader could write before the rules checked ids: a comment whose id breaks out of the attribute.
  await put("comments", EVIL, {
    thread: { stringValue: "story-101" }, parent: { nullValue: null }, uid: { stringValue: "u1" }, name: { stringValue: "Злодей" },
    avatar: { stringValue: "sigil-1" }, photoURL: { nullValue: null }, text: { stringValue: "наведи на меня" }, createdAt: ts,
    likedBy: { arrayValue: {} }, hidden: { booleanValue: false }, deleted: { booleanValue: false }
  });
  const page = await newPage();
  await page.goto(BASE + "story.html#story-101");
  await page.waitForSelector("#thread .c-list, #thread .c-empty", { timeout: 15000 });
  await page.waitForTimeout(1500);
  const injected = await page.evaluate(() => document.querySelectorAll("#thread [onmouseover]").length);
  const shown = await page.evaluate(() => document.querySelector("#thread").textContent.includes("наведи на меня"));
  if (injected) { await page.hover("#thread [onmouseover]").catch(() => {}); }
  const ran = await page.evaluate(() => !!window.__xss);
  console.log(`site=${SITE}\n  comment shown: ${shown}\n  elements with an injected handler: ${injected}\n  attacker's script ran: ${ran}`);
  await check("no injected handler and no script", async () => { assert(!injected && !ran, "XSS"); });

  // Links in a comment: only http(s) addresses become links, and they leave the site safely.
  await put("comments", "LinksCommentAaaaaaaa", {
    thread: { stringValue: "story-101" }, parent: { nullValue: null }, uid: { stringValue: "u2" }, name: { stringValue: "Читатель" },
    avatar: { stringValue: "sigil-1" }, photoURL: { nullValue: null }, createdAt: ts,
    text: { stringValue: 'Тут https://example.com/a?b=1. И javascript:window.__xss=1 и https://x.com@evil.com и "><img src=x onerror="window.__xss=1"> и www.wiki.org, и https://jojoing.com/map.html' },
    likedBy: { arrayValue: {} }, hidden: { booleanValue: false }, deleted: { booleanValue: false }
  });
  await page.reload();
  await page.waitForSelector("#thread .c-text a.ugc-link", { timeout: 15000 });
  await page.waitForTimeout(800);
  const links = await page.evaluate(() => Array.from(document.querySelectorAll("#thread .c-text a")).map((a) => ({ href: a.getAttribute("href"), rel: a.rel, target: a.target, text: a.textContent })));
  const imgs = await page.evaluate(() => document.querySelectorAll("#thread .c-text img").length);
  console.log("  links: " + JSON.stringify(links));
  await check("comment links: only http(s), nofollow ugc, new tab", async () => {
    assert(links.length === 3, "expected 3 links, got " + links.length);
    assert(links[0].href === "https://example.com/a?b=1" && links[0].text === "example.com/a?b=1↗", "trailing dot kept: " + links[0].href);
    assert(links.every((l) => /^https:\/\//.test(l.href)), "a link that is not https");
    assert(!links.some((l) => /evil|javascript/.test(l.href)), "a dangerous link");
    assert(links[1].href === "https://www.wiki.org/", "www link: " + links[1].href);
    links.slice(0, 2).forEach((l) => assert(/nofollow/.test(l.rel) && /ugc/.test(l.rel) && /noopener/.test(l.rel) && l.target === "_blank", "rel/target: " + JSON.stringify(l)));
    assert(links[2].target === "" && !/nofollow/.test(links[2].rel), "own site link opens in the same tab");
    assert(!imgs && !(await page.evaluate(() => !!window.__xss)), "XSS through a link");
  });
  await check("a link to another site asks first, then opens it", async () => {
    await page.click("#thread .c-text a.ugc-link >> nth=0");
    await page.waitForSelector("dialog.leave-modal[open]");
    const host = await page.textContent("dialog.leave-modal .leave-host");
    const go = await page.getAttribute("dialog.leave-modal [data-leave-go]", "href");
    assert(host.trim() === "example.com", "host shown: " + host);
    assert(go === "https://example.com/a?b=1", "go link: " + go);
    assert(page.url().includes("story.html"), "left the page at once");
    await page.click("dialog.leave-modal [data-leave-stay]");
    assert(!(await page.$("dialog.leave-modal[open]")), "dialog stays open");
  });
} finally {
  await browser.close();
  server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
