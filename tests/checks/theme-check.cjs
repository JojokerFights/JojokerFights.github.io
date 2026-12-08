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
  console.log("data-theme after reload:", await p.getAttribute("html", "data-theme"), errs.length ? errs : "no CSP errors");
  await b.close(); srv.close();
})();
