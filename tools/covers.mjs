#!/usr/bin/env node
/*
 * Draws the link-preview pictures of the classic stories: images/covers/story-<id>.png, 1200×630,
 * the story's own cover from js/art.js with the site's name. tools/build-pages.mjs puts them
 * into og:image. Readers' stories share images/covers/<genre>-<scene><sky>.png, one picture for
 * each look a cover can have (JOJO_ART.look), so nothing has to be drawn at deploy time.
 * Run again after adding a classic story or changing the covers (needs Playwright, as in tests/):
 *   node tools/covers.mjs
 */
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(SITE, "tests/"));
const { chromium } = require("playwright");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const css = fs.readFileSync(path.join(SITE, "css/fonts.css"), "utf8").replace(/url\(\.\.\/fonts\//g, "url(file://" + path.join(SITE, "fonts") + "/");
await page.setContent("<!DOCTYPE html><html><head><style>" + css +
  "html,body{margin:0;width:1200px;height:630px;overflow:hidden;background:#140f1c}#art svg{display:block;width:1200px;height:630px}" +
  "#brand{position:absolute;left:44px;bottom:36px;font:700 44px/1 Alegreya,serif;color:#fff;text-shadow:0 2px 18px rgba(0,0,0,.55);letter-spacing:.01em}" +
  "#brand b{color:#f0b36a}</style></head><body><div id=art></div><div id=brand>JoJo <b>ING</b></div></body></html>");
await page.addScriptTag({ path: path.join(SITE, "js/art.js") });
await page.addScriptTag({ path: path.join(SITE, "js/stories.js") });
fs.mkdirSync(path.join(SITE, "images/covers"), { recursive: true });
const pictures = await page.evaluate(() => {
  const list = window.JOJO_STORIES.map((s) => ({ name: "story-" + s.id, genre: s.genre, seed: s.id }));
  for (const genre of ["epic", "fairy", "dark", "myth"]) {
    const seen = {};
    for (let seed = 1; seed <= 200; seed++) {
      const l = window.JOJO_ART.look(genre, seed), name = genre + "-" + l.scene + l.sky;
      if (!seen[name]) { seen[name] = true; list.push({ name, genre, seed }); }
    }
  }
  return list;
});
for (const p of pictures) {
  await page.evaluate(({ genre, seed }) => { document.getElementById("art").innerHTML = window.JOJO_ART.cover(genre, seed, 1200, 630); }, p);
  await page.evaluate(() => document.fonts.ready);
  const file = path.join(SITE, "images/covers/" + p.name + ".png");
  await page.screenshot({ path: file });
  console.log(path.relative(SITE, file), Math.round(fs.statSync(file).size / 1024) + " KB");
}
// images/contest.jpg, the link preview of contest.html: the castle in snow on a winter evening
const scene = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await scene.route("http://scene.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!DOCTYPE html><html data-theme=dark><body></body></html>" }));
await scene.route("http://scene.test/fonts/*", (r) => r.fulfill({ path: path.join(SITE, new URL(r.request().url()).pathname) }));
await scene.goto("http://scene.test/?season=winter");
await scene.addStyleTag({ path: path.join(SITE, "css/style.css") });
await scene.addStyleTag({ content: css.replaceAll("file://" + path.join(SITE, "fonts"), "http://scene.test/fonts") + "body{margin:0;overflow:hidden}.hero{width:1200px;height:630px}*{animation:none!important}" +
  "#brand{position:absolute;left:44px;bottom:36px;font:700 44px/1 Alegreya,serif;color:#fff;text-shadow:0 2px 18px rgba(0,0,0,.55)}#brand b{color:#f0b36a}" });
await scene.addScriptTag({ path: path.join(SITE, "js/art.js") });
await scene.evaluate(() => { document.body.innerHTML = '<div class="hero night"><div class="hero-scene">' + window.JOJO_ART.hero() + "</div></div><div id=brand>JoJo <b>ING</b></div>"; });
await scene.evaluate(() => document.fonts.ready);
await scene.screenshot({ path: path.join(SITE, "images/contest.jpg"), type: "jpeg", quality: 86 });
console.log("images/contest.jpg");
// images/new-year-<year>.jpg, the link preview of the home page in the New Year days (tools/build-pages.mjs)
const today = new Date(), year = today.getFullYear() + (today.getMonth() > 5 ? 1 : 0);
await scene.addStyleTag({ content: "#year{position:absolute;left:52px;top:150px;font:700 236px/1 Alegreya,serif;font-variant-numeric:lining-nums;color:#f0b36a;text-shadow:0 0 60px rgba(240,179,106,.5)}" +
  "#fire{position:absolute;inset:0}" });
await scene.evaluate((y) => {
  let s = "";
  [[1090, 130, 105, "#ffd59a", "#f4a6c8"], [640, 105, 80, "#9fd8ff", "#fff3d6"], [905, 70, 52, "#f4a6c8", "#c9b6ff"]].forEach(([x, cy, r, a, b]) => {
    for (let i = 0; i < 40; i++) {
      const w = Math.PI * 2 * i / 40, near = i % 2, to = near ? r * 0.55 : r, from = to * 0.62;
      s += `<path d="M${x + Math.cos(w) * from} ${cy + Math.sin(w) * from}L${x + Math.cos(w) * to} ${cy + Math.sin(w) * to}" stroke="${near ? b : a}"/>`;
    }
  });
  document.body.insertAdjacentHTML("beforeend", `<svg id=fire viewBox="0 0 1200 630" stroke-width=3 stroke-linecap=round>${s}</svg><div id=year>${y}</div>`);
}, year);
await scene.evaluate(() => document.fonts.ready);
await scene.screenshot({ path: path.join(SITE, `images/new-year-${year}.jpg`), type: "jpeg", quality: 86 });
console.log(`images/new-year-${year}.jpg`);
await browser.close();
