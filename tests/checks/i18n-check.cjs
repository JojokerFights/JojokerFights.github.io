const { chromium } = require("playwright");
const path = require("node:path");
const { serve } = require("../serve.cjs");
const SITE = path.resolve(process.env.SITE || path.join(__dirname, "..", ".."));
(async () => {
  const srv = await serve(SITE, 8771);
  const b = await chromium.launch();
  const ctx = await b.newContext({ locale: "ru-RU" });
  await ctx.route(/fonts\.|gstatic|firebase/, (r) => r.abort());
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => { if ((m.type() === "warning" && /i18n/.test(m.text())) || /Content Security Policy|violates/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  let bad = 0;
  // the texts of a language are loaded when it is first chosen
  const pick = async (lang) => { await p.click(".lang-switch [data-lang=" + lang + "]"); await p.waitForSelector("html[lang=" + lang + "]"); };
  for (const page of ["rules.html", "add.html", "write.html", "about.html", "index.html", "privacy.html", "stories.html", "story.html#story-101", "clubs.html", "map.html", "club.html#club-dark", "404.html", "faq.html", "profile.html", "support.html", "contest.html", "messages.html", "newsletter.html"]) {
    await p.goto("http://127.0.0.1:8771/" + page);
    const snap = () => p.$$eval("[data-i18n-html]", (els) => els.map((e) => e.innerHTML));
    const ru = await snap();
    await pick("en");
    const en = await snap();
    await pick("he");
    await pick("uk");
    const uk = await snap();
    if (ru.length && !uk.some((h, i) => h !== ru[i])) bad++;
    await pick("ru");
    const back = await snap();
    const same = JSON.stringify(ru) === JSON.stringify(back);
    const changed = ru.length === 0 || en.some((h, i) => h !== ru[i]);
    if (!same || !changed) bad++;
    console.log(page.padEnd(20), "html blocks:", ru.length, "| en differs:", changed, "| ru restored:", same, ru[0] ? "| " + (en[0] || "").slice(0, 60) : "");
  }
  console.log(errs.length ? "errors: " + errs.join(" | ") : "no errors", bad ? "\nPROBLEMS: " + bad : "");
  await b.close(); srv.close();
  if (errs.length || bad) process.exitCode = 1; // so CI marks the run as failed
})();
