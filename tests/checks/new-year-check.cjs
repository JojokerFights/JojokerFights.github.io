// The New Year card on the home page (js/new-year.js) and its link preview (tools/build-pages.mjs).
const { chromium } = require("playwright");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { serve } = require("../serve.cjs");
const SITE = path.resolve(process.env.SITE || path.join(__dirname, "..", ".."));
let failed = 0;
function check(name, ok, seen) { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : "\n     " + JSON.stringify(seen))); }

(async () => {
  const srv = await serve(SITE, 8776), b = await chromium.launch();
  async function open(time, { locale = "ru-RU", query = "" } = {}) {
    const ctx = await b.newContext({ locale, timezoneId: "Asia/Jerusalem", viewport: { width: 390, height: 844 } });
    await ctx.route(/gstatic|googleapis|google\.com|cloudflareinsights/, (r) => r.abort());
    const p = await ctx.newPage();
    p.errors = [];
    p.on("pageerror", (e) => p.errors.push(e.message));
    p.on("console", (m) => { if (/i18n|Content Security Policy/.test(m.text())) p.errors.push(m.text()); });
    await p.clock.install({ time: new Date(time) });
    await p.goto("http://127.0.0.1:8776/index.html" + query);
    p.seen = () => p.evaluate(() => ({
      state: document.documentElement.getAttribute("data-new-year"),
      card: document.querySelector("[data-new-year-card]").hidden ? "" : document.querySelector("[data-new-year-card]").innerText.replace(/\s+/g, " ").trim(),
      lead: getComputedStyle(document.querySelector(".hero-lead")).display !== "none",
      fire: !!document.querySelector(".ny-fireworks"), wide: document.documentElement.scrollWidth > innerWidth
    }));
    return p;
  }
  let p = await open("2026-12-31T23:59:50+02:00"), s = await p.seen();
  check("the eve: the greeting, the year and the countdown", s.state === "eve" && /^С наступающим Новым годом! 2027 .*До Нового года 00:00:(10|0\d)/.test(s.card) && !s.lead && !s.fire && !s.wide, s);
  await p.clock.runFor(12000); s = await p.seen();
  check("midnight: the open page changes by itself", s.state === "new" && /^С Новым годом! 2027/.test(s.card) && !/До Нового года/.test(s.card) && s.fire && !p.errors.length, { ...s, errors: p.errors });
  p = await open("2026-12-29T12:00:00+02:00", { locale: "he-IL" }); s = await p.seen();
  check("29 December, Hebrew: no countdown yet", s.state === "eve" && /2027/.test(s.card) && !/\d:\d/.test(s.card) && !s.wide && !p.errors.length, { ...s, errors: p.errors });
  for (const locale of ["en-US", "uk-UA"]) {
    p = await open("2027-01-07T23:00:00+02:00", { locale }); s = await p.seen();
    check("7 January, " + locale, s.state === "new" && /2027/.test(s.card) && !s.wide && !p.errors.length, { ...s, errors: p.errors });
  }
  for (const day of ["2026-12-28", "2027-01-08"]) {
    p = await open(day + "T12:00:00+02:00"); s = await p.seen();
    check(day + ": the usual home page", s.state === null && !s.card && s.lead, s);
  }
  await b.close(); srv.close();

  const site = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "jojoing-ny-")), "site");
  fs.cpSync(SITE, site, { recursive: true, filter: (f) => !/[\\/](\.git|node_modules|tests|archive)([\\/]|$)/.test(f.slice(SITE.length)) });
  const title = (day) => {
    fs.copyFileSync(path.join(SITE, "index.html"), path.join(site, "index.html"));
    const run = spawnSync(process.execPath, ["tools/build-pages.mjs", "--no-tales", "--today=" + day], { cwd: site, encoding: "utf8" });
    const html = fs.readFileSync(path.join(site, "index.html"), "utf8");
    return run.status + " " + html.match(/og:title" content="([^"]*)/)[1] + " " + html.match(/og:image" content="([^"]*)/)[1];
  };
  let t = title("2026-12-31");
  check("the link preview is the card", t === "0 Вам новогодняя открытка: с 2027 годом! https://jojoing.com/images/new-year-2027.jpg", t);
  t = title("2027-01-08");
  check("after the holidays the usual preview is back", t.startsWith("0 JoJo ING") && t.endsWith("/images/og.jpg"), t);
  fs.rmSync(path.dirname(site), { recursive: true, force: true });
  if (failed) process.exitCode = 1;
})();
