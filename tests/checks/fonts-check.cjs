// Fonts come from this site, not Google: every page loads its fonts from
// /fonts/ (no request to fonts.googleapis.com or fonts.gstatic.com), the
// files answer 200, the Content-Security-Policy blocks nothing, and the text
// really renders in Alegreya/Onest (Russian) and Frank Ruhl Libre/Assistant
// (Hebrew).
const { chromium } = require("playwright");
const path = require("node:path");
const { serve } = require("../serve.cjs");
const SITE = path.resolve(process.env.SITE || path.join(__dirname, "..", ".."));
const PAGES = ["index.html", "stories.html", "story.html#story-101", "add.html", "write.html", "rules.html", "about.html", "privacy.html", "404.html", "faq.html", "profile.html", "support.html", "contest.html", "messages.html", "newsletter.html"];
const WANT = { ru: ["Alegreya", "Onest"], he: ["Frank Ruhl Libre", "Assistant"] };
(async () => {
  const srv = await serve(SITE, 8774);
  const b = await chromium.launch();
  const ctx = await b.newContext({ locale: "ru-RU" });
  await ctx.route(/gstatic\.com\/firebasejs|firebase|googleapis\.com\/(?!css)|google\.com\/recaptcha/, (r) => r.abort());
  const p = await ctx.newPage();
  const problems = [];
  const google = new Set(); const fontFiles = new Map();
  p.on("request", (r) => { if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) google.add(r.url().slice(0, 100)); });
  p.on("response", (r) => { if (/\/fonts\/.+\.woff2/.test(r.url())) fontFiles.set(new URL(r.url()).pathname, r.status()); });
  p.on("console", (m) => { if (/Content Security Policy|violates|Refused/.test(m.text())) problems.push("CSP: " + m.text().slice(0, 200)); });
  const loaded = () => p.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, ""));
  });
  for (const page of PAGES) {
    await p.goto("http://127.0.0.1:8774/" + page);
    for (const lang of ["ru", "he"]) {
      if (lang === "he") { await p.click(".lang-switch [data-lang=he]"); await p.waitForSelector("html[lang=he]"); }
      const got = new Set(await loaded());
      const missing = WANT[lang].filter((f) => !got.has(f));
      if (missing.length) problems.push(`${page} (${lang}): not loaded: ${missing.join(", ")}`);
      console.log(page.padEnd(20), lang, "loaded:", [...got].join(", ") || "none");
    }
    await p.click(".lang-switch [data-lang=ru]");
  }
  const bad = [...fontFiles].filter(([, s]) => s !== 200);
  if (google.size) problems.push("requests to Google Fonts: " + [...google].join(" "));
  if (bad.length) problems.push("font files not served: " + bad.map(([f, s]) => f + " " + s).join(", "));
  if (!fontFiles.size) problems.push("no font files were requested from /fonts/");
  console.log("font files fetched:", fontFiles.size);
  console.log(problems.length ? "PROBLEMS:\n  " + problems.join("\n  ") : "fonts OK: all from this site, no CSP errors");
  await b.close(); srv.close();
  if (problems.length) process.exitCode = 1; // so CI marks the run as failed
})();
