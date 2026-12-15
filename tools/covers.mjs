#!/usr/bin/env node
/*
 * Draws the link-preview pictures of the classic stories: images/covers/story-<id>.png, 1200×630,
 * the story's own cover from js/art.js with the site's name. tools/build-pages.mjs puts them
 * into og:image. Run again after adding a classic story (needs Playwright, as in tests/):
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
for (const st of await page.evaluate(() => window.JOJO_STORIES.map((s) => ({ id: s.id, genre: s.genre })))) {
  await page.evaluate(({ genre, id }) => { document.getElementById("art").innerHTML = window.JOJO_ART.cover(genre, id, 1200, 630); }, st);
  await page.evaluate(() => document.fonts.ready);
  const file = path.join(SITE, "images/covers/story-" + st.id + ".png");
  await page.screenshot({ path: file });
  console.log(path.relative(SITE, file), Math.round(fs.statSync(file).size / 1024) + " KB");
}
await browser.close();
