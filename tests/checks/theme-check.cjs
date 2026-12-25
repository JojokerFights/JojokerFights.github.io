const { chromium } = require("playwright");
const path = require("node:path");
const { serve } = require("../serve.cjs");
const SITE = path.resolve(process.env.SITE || path.join(__dirname, "..", ".."));
(async () => {
  const srv = await serve(SITE, 8772);
  const b = await chromium.launch(); const p = await b.newPage();
  const errs = []; p.on("console", (m) => { if (/violates|Refused/.test(m.text())) errs.push(m.text().slice(0, 160)); });
  await p.goto("http://127.0.0.1:8772/index.html");
  await p.evaluate(() => localStorage.setItem("jojo-theme", "dark"));
  await p.reload();
  const theme = await p.getAttribute("html", "data-theme");
  console.log("data-theme after reload:", theme, errs.length ? errs : "no CSP errors");
  // Cloudflare adds its Web Analytics counter to every page on the way to the reader (a stand-in here)
  const fs = require("node:fs"), counter = [];
  await p.route("https://static.cloudflareinsights.com/**", (r) => r.fulfill({ contentType: "text/javascript", headers: { "Access-Control-Allow-Origin": "*" }, body: "window.counterRan = true" }));
  await p.route("**/*.html", async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replace("</body>", '<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v1" crossorigin="anonymous"></script></body>') });
  });
  for (const f of fs.readdirSync(SITE).filter((n) => n.endsWith(".html"))) {
    await p.goto("http://127.0.0.1:8772/" + f);
    if (!(await p.waitForFunction(() => window.counterRan, null, { timeout: 5000 }).catch(() => null))) counter.push(f);
  }
  console.log("visitor counter:", counter.length ? "blocked by the CSP on " + counter.join(", ") : "allowed on every page");
  await b.close(); srv.close();
  if (theme !== "dark" || errs.length || counter.length) process.exitCode = 1; // so CI marks the run as failed
})();
