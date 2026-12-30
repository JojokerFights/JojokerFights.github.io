// "Listen" on the reading page (js/listen.js), with a stand-in for the device's voice.
const { chromium, devices } = require("playwright");
const path = require("node:path"), fs = require("node:fs");
const { serve } = require("../serve.cjs");
const SITE = path.resolve(process.env.SITE || path.join(__dirname, "..", ".."));
const SHOTS = path.join(__dirname, "..", "shots");
const BASE = "http://127.0.0.1:8775/";

// Runs in the page: records what is said; each piece takes `ms`. mode: ok | dead voice names in `bad`.
function fake({ voices, bad = [], ms = 40, late = false }) {
  const synth = new EventTarget();
  let run = null, ready = !late;
  window.said = [];
  window.voicesArrive = () => { ready = true; synth.dispatchEvent(new Event("voiceschanged")); };
  Object.assign(synth, {
    speaking: false, pending: false,
    getVoices: () => (ready ? voices : []),
    cancel() { if (run) { clearTimeout(run.timer); const u = run.u; run = null; synth.speaking = false; setTimeout(() => u.onerror && u.onerror({ error: "interrupted" })); } },
    speak(u) {
      window.said.push({ text: u.text, lang: u.lang, voice: u.voice && u.voice.name, rate: u.rate });
      synth.speaking = true;
      run = { u, timer: setTimeout(() => {
        if (u.voice && bad.includes(u.voice.name)) { run = null; synth.speaking = false; u.onerror({ error: "network" }); return; }
        u.onstart && u.onstart();
        run.timer = setTimeout(() => { run = null; synth.speaking = false; u.onend(); }, window.hold ? 1e8 : ms);
      }, 5) };
    }
  });
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
}
const V = (name, lang, extra) => ({ name, lang, localService: true, default: false, ...extra });
const ALL = [V("Fred", "en-US"), V("Samantha", "en-US"), V("Milena", "ru-RU"), V("Google русский", "ru-RU"), V("Carmit", "iw_IL"), V("Lesya", "ukr-UKR-f00")];

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await serve(SITE, 8775), b = await chromium.launch();
  let passed = 0, failed = 0;
  async function check(name, voice, url, fn, opts = {}) {
    const ctx = await b.newContext({ locale: "ru-RU", viewport: { width: 1280, height: 800 }, ...opts });
    try {
      await ctx.route(/gstatic|firebase|googleapis|recaptcha|apis\.google/, (r) => r.abort());
      if (voice) await ctx.addInitScript(fake, voice);
      else await ctx.addInitScript(() => { delete window.speechSynthesis; Object.defineProperty(window, "speechSynthesis", { value: undefined }); });
      const p = await ctx.newPage(), errs = [];
      p.on("pageerror", (e) => errs.push(e.message));
      p.on("console", (m) => { if (/i18n|violates/.test(m.text())) errs.push(m.text()); });
      await p.goto(BASE + url);
      await p.waitForSelector("[data-listen]:visible");
      await fn(p);
      if (errs.length) throw new Error(errs.join(" | "));
      passed++; console.log("ok   " + name);
    } catch (e) { failed++; console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 6).join("\n     ")); }
    await ctx.close();
  }
  const ok = (c, m) => { if (!c) throw new Error(m); };
  const said = (p) => p.evaluate(() => window.said);
  const hold = (p) => p.evaluate(() => { window.hold = true; });
  const label = (p) => p.textContent("[data-listen-label]");
  const press = (p, what) => p.click('.player [data-do="' + what + '"]');
  const letters = (s) => s.replace(/[^\p{L}\p{N}]/gu, "");

  await check("reads the whole story, every word, in short pieces, then closes", { voices: ALL, ms: 1 }, "story.html#story-109", async (p) => {
    await p.click("[data-listen]");
    await p.waitForSelector(".player:visible");
    await p.waitForSelector(".player", { state: "hidden", timeout: 60000 });
    const s = await said(p);
    const page = await p.evaluate(() => document.querySelector("[data-reader] h1").textContent + [...document.querySelectorAll("[data-text] p, [data-text] h2")].map((x) => x.textContent).join(""));
    ok(letters(s.map((x) => x.text).join("")) === letters(page), "not the same text");
    ok(s.every((x) => x.text.length <= 180), "a piece is too long");
    ok(s.every((x) => x.voice === "Google русский" && x.lang === "ru-RU"), "voice " + JSON.stringify(s[0]));
    ok((await label(p)) === "Слушать" && !(await p.$(".is-spoken")), "not put away");
  });
  await check("pause and resume read the same piece again; speed is kept", { voices: ALL }, "story.html#story-109", async (p) => {
    await hold(p);
    await p.click("[data-listen]");
    await press(p, "next"); await press(p, "next");
    const before = (await said(p)).at(-1).text;
    await press(p, "toggle");
    ok((await label(p)) === "Дальше", "label " + (await label(p)));
    const n = (await said(p)).length;
    await press(p, "toggle");
    let s = await said(p);
    ok(s.length === n + 1 && s.at(-1).text === before, "another piece");
    await press(p, "rate");
    s = await said(p);
    ok(s.at(-1).rate === 1.25 && s.at(-1).text === before, "rate " + JSON.stringify(s.at(-1)));
    await p.screenshot({ path: path.join(SHOTS, "listen-desktop.png") });
    await p.click("[data-text] p:nth-of-type(5)");
    s = await said(p);
    ok((await p.textContent("[data-text] p:nth-of-type(5)")).startsWith(s.at(-1).text.slice(0, 20)), "a tap on a paragraph");
    await p.reload(); await hold(p);
    await p.click("[data-listen]");
    ok((await said(p)).at(-1).rate === 1.25, "speed forgotten");
  });
  await check("the page follows the voice, but not a reader who scrolled away", { voices: ALL, ms: 60 }, "story.html#story-109", async (p) => {
    await p.click("[data-listen]");
    await p.waitForFunction(() => document.querySelector(".is-spoken") && scrollY > 500, null, { timeout: 20000 });
    await p.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await p.waitForTimeout(700);
    const y = await p.evaluate(() => scrollY);
    await p.waitForTimeout(700);
    ok((await p.evaluate(() => scrollY)) === y, "scrolled the reader back");
  });
  await check("redrawing the same story goes on; another language stops", { voices: ALL }, "story.html#story-109", async (p) => {
    await hold(p);
    await p.click("[data-listen]"); await press(p, "next");
    await p.evaluate(() => document.dispatchEvent(new CustomEvent("jojo:data")));
    await p.waitForSelector("[data-text] .is-spoken");
    ok(await p.isVisible(".player"), "stopped");
    await p.click(".lang-switch [data-lang=en]");
    await p.waitForSelector("html[lang=en]");
    await p.waitForSelector(".player", { state: "hidden" });
    ok((await label(p)) === "Listen", await label(p));
    await p.click("[data-listen]");
    const s = (await said(p)).at(-1);
    ok(s.voice === "Samantha" && s.lang === "en-US", JSON.stringify(s));
  });
  for (const [l, voice, lang] of [["he", "Carmit", "iw-IL"], ["uk", "Lesya", "uk-UA"]]) {
    await check(l + ": the device's own names of languages", { voices: ALL }, "story.html?lang=" + l + "#story-109", async (p) => {
      await hold(p);
      await p.click("[data-listen]"); await press(p, "next");
      const s = (await said(p)).at(-1);
      ok(s.voice === voice && s.lang === lang, JSON.stringify(s));
      await p.waitForTimeout(500);
      await p.screenshot({ path: path.join(SHOTS, "listen-phone-" + l + ".png") });
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "wider than the screen");
    }, { ...devices["iPhone 13"], defaultBrowserType: undefined });
  }
  await check("narrow phone: the tools fit in one row", { voices: ALL }, "story.html#story-109", async (p) => {
    const tops = await p.$$eval(".tools > button, .tools .bookmark", (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.left, r.right]; }));
    ok(tops.every((r) => r[0] === tops[0][0] && r[1] >= 0 && r[2] <= 360), JSON.stringify(tops));
    await p.screenshot({ path: path.join(SHOTS, "listen-phone-360.png") });
  }, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await check("a voice that fails gives way to the next one", { voices: ALL, bad: ["Google русский"] }, "story.html#story-109", async (p) => {
    await p.click("[data-listen]");
    await p.waitForFunction(() => window.said.length > 2);
    ok((await said(p))[1].voice === "Milena", "voices " + JSON.stringify((await said(p)).slice(0, 2)));
  });
  await check("no voice for the language: says so, reads nothing", { voices: ALL.slice(0, 2) }, "story.html?lang=he#story-109", async (p) => {
    await p.click("[data-listen]");
    await p.waitForSelector(".listen-note.is-problem:has-text('עברית')");
    await p.evaluate(() => document.dispatchEvent(new CustomEvent("jojo:data")));
    await p.waitForTimeout(200);
    ok(await p.isVisible(".listen-note.is-problem"), "the note is gone after a redraw");
    ok(!(await said(p)).length && !(await p.isVisible(".player")), "spoke");
    await p.screenshot({ path: path.join(SHOTS, "listen-no-voice.png") });
    await p.click(".listen-note a");
    await p.waitForSelector("#listen[open] p");
  });
  await check("voices that arrive late: goes on with the right one", { voices: ALL, late: true }, "story.html#story-109", async (p) => {
    await hold(p);
    await p.click("[data-listen]");
    ok((await said(p))[0].lang === "ru-RU", "language");
    await p.evaluate(() => window.voicesArrive());
    ok((await said(p)).at(-1).voice === "Google русский", "voice");
  });
  await check("a browser without speech: says so", null, "story.html#story-109", async (p) => {
    await p.click("[data-listen]");
    await p.waitForSelector(".listen-note.is-problem:has-text('Chrome')");
  });
  console.log(passed + " passed, " + failed + " failed");
  await b.close(); srv.close();
  if (failed) process.exitCode = 1;
})();
