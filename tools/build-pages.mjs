#!/usr/bin/env node
/*
 * Builds a page of its own for every story, so that search engines and link previews
 * (Telegram, WhatsApp, Facebook…) see the story itself and not an empty reading page.
 *
 *   story-<slug>.html, story-<slug>-en/-he/-uk.html            classic stories (js/stories.js)
 *   tale-<id>.html                                                    readers' stories (Firestore)
 *
 * Each page is story.html with the story already written in: title, description, canonical
 * address, link-preview tags, schema.org data, the text with its chapters, and
 * <body data-story="…"> so that main.js reads that story without a #hash. The site's scripts
 * then work there as on story.html (comments, likes, bookmarks).
 * contest-en/-he/-uk.html are contest.html written in each language, for the same link previews.
 * The stories are also added to sitemap.xml, and as cards to index.html (the newest) and
 * stories.html (all), so that crawlers without scripts can follow links to them; main.js draws
 * the same cards again in the reader's language.
 *
 * Run from the site folder; the deploy (.github/workflows/static.yml) runs it on every publish:
 *   node tools/build-pages.mjs            classics and readers' stories
 *   node tools/build-pages.mjs --no-tales classics only
 * Readers' stories are read with Firestore's public REST API (catalog/tales and tales/{id},
 * which the rules let anyone read). If that fails, the build stops with an error: publishing
 * without them would take their pages off the site, so the last published version stays.
 * APPCHECK_DEBUG_TOKEN (a GitHub Actions secret) proves the build to App Check, which refuses
 * other requests once it is enforced; without it the stories are read as an unverified client.
 * FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 reads them from the local emulator (tests).
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const SITE = path.resolve(process.argv.find((a) => a.startsWith("--site="))?.slice(7) || ".");
const ORIGIN = "https://jojoing.com/";
const LANGS = ["ru", "en", "he", "uk"];
const LOCALE = { ru: "ru_RU", en: "en_US", he: "he_IL", uk: "uk_UA" };
const read = (f) => fs.readFileSync(path.join(SITE, f), "utf8");

// the site's data files set window.* globals
function load(file) {
  const ctx = { window: {} };
  vm.runInNewContext(read(file), ctx, { filename: file });
  return ctx.window;
}
const { JOJO_STORIES: STORIES } = load("js/stories.js");
const { JOJO_TEXTS: TEXTS } = load("js/story-texts.js");
const I18N = Object.assign({}, ...LANGS.map((l) => load("js/translations-" + l + ".js").JOJO_I18N));
const CONFIG = load("js/config.js").JOJO_CONFIG || {};
const { JOJO_ART: ART } = load("js/art.js");
const TEMPLATE = read("story.html");

// a literal piece of a regular expression
const reEsc = (v) => String(v).replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/* ---------- The story text: the same markup as storyHTML in js/main.js ---------- */
const WORD_RE = /[0-9A-Za-zÀ-ɏͰ-ϿЀ-ӿ֐-׿]/;
const storyWords = (text) => String(text || "").split(/\s+/).filter((w) => WORD_RE.test(w)).length;
const EM_BEFORE = "(^|[\\s(\\[«„\"—–;-])", EM_AFTER = "(?=$|[\\s.,:;!?)\\]»…—–&-])";
const EM_STAR = new RegExp(EM_BEFORE + "\\*(?=\\S)([^*]*?\\S)\\*" + EM_AFTER, "g");
const EM_LINE = new RegExp(EM_BEFORE + "_(?=\\S)([^_]*?\\S)_" + EM_AFTER, "g");
const inlineHTML = (s) => esc(s)
  .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, "<strong>$1</strong>")
  .replace(EM_STAR, "$1<em>$2</em>")
  .replace(EM_LINE, "$1<em>$2</em>");
const BREAK_RE = /^(?:\*\s*){3,}$|^(?:-\s*){3,}$|^(?:—\s*){2,}$/;
const CHAPTER_RE = /^#{1,3}\s+(\S.*)$/;
/* Poems: four or more short lines in a row, at least a third of them ending mid-sentence (prose
   paragraphs and dialogue end with a full stop). They stay lines of one stanza, not paragraphs;
   empty lines part the stanzas, unless there is one after every line. */
const isVerse = (lines) => lines.length >= 4 && lines.filter((l) => !/[.!?…:;]["»”“)\]]*$/.test(l.text)).length * 3 >= lines.length;
function linesHTML(lines) { // lines: [{ text, gap: an empty line before it }]
  let out = "", run = [];
  const flush = () => {
    if (isVerse(run)) {
      const spaced = run.slice(1).every((l) => l.gap);
      out += '<p class="verse">' + run.map((l, i) => (i ? (l.gap && !spaced ? '</p><p class="verse">' : "<br>") : "") + inlineHTML(l.text)).join("") + "</p>";
    } else out += run.map((l) => "<p>" + inlineHTML(l.text) + "</p>").join("");
    run = [];
  };
  for (const l of lines) {
    if (l.text.length <= 70) { run.push(l); continue; }
    flush();
    out += "<p>" + inlineHTML(l.text) + "</p>";
  }
  flush();
  return out;
}
export function storyHTML(paragraphs) {
  const out = [], chapters = [];
  let quote = [], plain = [], gap = false;
  const flush = () => {
    if (plain.length) out.push(linesHTML(plain));
    plain = [];
    if (quote.length) out.push("<blockquote>" + quote.join("") + "</blockquote>");
    quote = [];
  };
  for (let p of paragraphs || []) {
    p = String(p).trim();
    if (!p) { gap = true; continue; }
    const spaced = gap;
    gap = false;
    const q = /^>\s?(.*)$/.exec(p);
    if (q) { if (plain.length) flush(); if (q[1].trim()) quote.push("<p>" + inlineHTML(q[1].trim()) + "</p>"); continue; }
    if (quote.length) flush();
    if (BREAK_RE.test(p)) { flush(); out.push('<hr class="story-break">'); continue; }
    const c = CHAPTER_RE.exec(p);
    if (c) {
      flush();
      chapters.push(c[1].replace(/\*\*|[*_]/g, "").trim());
      out.push('<h2 class="story-chapter" data-chapter="' + (chapters.length - 1) + '">' + inlineHTML(c[1].trim()) + "</h2>");
      continue;
    }
    plain.push({ text: p, gap: spaced });
  }
  flush();
  return { html: out.join(""), chapters };
}

/* ---------- Words of the page in each language ---------- */
function word(lang, key, vars) {
  let s = (I18N[lang] || {})[key];
  if (s == null) s = (I18N.ru || {})[key];
  if (s == null) {
    // Russian words that live in the HTML (data-i18n) and not in translations-ru.js
    const m = TEMPLATE.match(new RegExp('data-i18n="' + reEsc(key) + '"[^>]*>([^<]*)<'));
    s = m ? m[1] : key;
  }
  return String(s).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ""));
}
function plural(lang, base, n) {
  const dict = I18N[lang] || {};
  const rule = new Intl.PluralRules(lang).select(n);
  const key = dict[base + "." + rule] != null ? base + "." + rule : base + ".other";
  return word(lang, dict[key] != null || (I18N.ru || {})[key] != null ? key : base, { n });
}
function dateText(lang, ms) {
  return new Intl.DateTimeFormat({ he: "he-IL", en: "en-GB", uk: "uk-UA" }[lang] || "ru-RU", { day: "numeric", month: "long" }).format(new Date(ms));
}

// The page's own words (data-i18n) in its language, for readers and crawlers without scripts.
function translateChrome(html, lang) {
  if (lang === "ru") return html;
  const dict = I18N[lang] || {};
  html = html.replace(/(<([a-z0-9]+)\b[^>]*\bdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/\2>)/g,
    (all, open, tag, key, text, close) => (dict[key] != null ? open + esc(dict[key]) + close : all));
  // our own HTML with links inside (data-i18n-html)
  html = html.replace(/(<([a-z0-9]+)\b[^>]*\bdata-i18n-html="([^"]+)"[^>]*>)([\s\S]*?)(<\/\2>)/g,
    (all, open, tag, key, inner, close) => (dict[key] != null ? open + dict[key] + close : all));
  return html.replace(/(<[a-z0-9]+\b[^>]*\bdata-i18n-attr="([^"]+)"[^>]*>)/g, (tag, _, spec) => {
    for (const pair of spec.split(",")) {
      const [attr, key] = pair.split(":").map((x) => x.trim());
      if (dict[key] != null) tag = tag.replace(new RegExp("(\\s" + reEsc(attr) + '=")[^"]*(")'), "$1" + esc(dict[key]).replace(/\$/g, "$$$$") + "$2");
    }
    return tag;
  });
}

/* ---------- Series, tags and content warnings: the same as in js/main.js ---------- */
const TAGS = ["dragons", "magic", "monsters", "ghosts", "gods", "beasts", "heroes", "battle", "road", "mystery", "love", "humor", "wisdom", "winter"];
const WARNS = ["violence", "horror", "death", "abuse", "selfharm"];
const known = (list, all) => (Array.isArray(list) ? all.filter((x) => list.includes(x)) : []);
const sameName = (v) => String(v).toLowerCase().replace(/ё/g, "е").trim();
const titleAttrs = (s) => (s.tale ? ' lang="' + s.lang + '" dir="' + (s.lang === "he" ? "rtl" : "ltr") + '"' : "");
function seriesHTML(s, ui) {
  const head = esc(word(ui, "series.label")) + " <b><bdi" + titleAttrs(s) + ">" + esc(s.series) + "</bdi></b> · " +
    esc(s.parts.length > 1 ? word(ui, "series.partOf", { n: s.part, total: s.parts[s.parts.length - 1].part }) : word(ui, "series.part", { n: s.part }));
  if (s.parts.length < 2) return "<p>" + head + "</p>";
  return "<details><summary>" + head + "</summary><ol>" + s.parts.map((x) => '<li value="' + x.part + '">' +
    (x === s ? '<b aria-current="page"' + titleAttrs(x) + ">" + esc(x.title) + "</b>" : '<a href="' + x.file + '"' + titleAttrs(x) + ">" + esc(x.title) + "</a>") + "</li>").join("") + "</ol></details>";
}

/* ---------- One page ---------- */
// s: { key, file, lang, pageLang (classics only), title, author, summary, paragraphs, genre, date (ms),
//      updated (ms), words, image, source, alternates: {lang: file}, tale, ai, authorUrl }
function page(s) {
  let html = TEMPLATE;
  const url = ORIGIN + s.file;
  const ui = s.pageLang || "ru"; // the words around the story
  const dir = (l) => (l === "he" ? "rtl" : "ltr");
  const text = storyHTML(s.paragraphs);
  const minutes = s.minutes || Math.max(1, Math.round(s.words / 180));
  const desc = s.summary.length > 300 ? s.summary.slice(0, 297) + "…" : s.summary;
  const title = s.title + " — JoJo ING";
  const attrs = ' lang="' + s.lang + '" dir="' + dir(s.lang) + '"';

  html = html.replace('<html lang="ru" dir="ltr">', '<html lang="' + ui + '" dir="' + dir(ui) + '"' + (s.pageLang ? ' data-page-lang="' + s.pageLang + '"' : "") + ">");
  html = html.replace('<body data-page="story">', '<body data-page="story" data-story="' + s.key + '"' + (s.cover ? ' data-story-cover="' + s.cover + '"' : "") + ">");
  html = html.replace(/<title[^>]*>[^<]*<\/title>/, "<title>" + esc(title) + "</title>");
  html = html.replace(/<meta name="claude:search"[^>]*>\n\s*/, "");
  html = html.replace(/<meta name="description"[^>]*>/, '<meta name="description" content="' + esc(desc) + '">');
  // the text is in the page: js/story-texts.js (every classic in every language) is not needed
  html = html.replace(/\n\s*<script src="js\/story-texts\.js[^>]*><\/script>/, "");
  // addresses: this page, and the same story in the other languages
  const links = ['<link rel="canonical" href="' + url + '">'];
  if (s.alternates) {
    for (const l of LANGS) links.push('<link rel="alternate" hreflang="' + l + '" href="' + ORIGIN + s.alternates[l] + '">');
    links.push('<link rel="alternate" hreflang="x-default" href="' + ORIGIN + s.alternates.ru + '">');
  }
  html = html.replace(/<link rel="canonical"[^>]*>(\n\s*<link rel="alternate"[^>]*>)*/, links.join("\n  "));
  // link previews
  const og = {
    "og:type": "article", "og:title": title, "og:description": desc, "og:url": url, "og:image": ORIGIN + s.image,
    "og:image:alt": s.title, "og:locale": LOCALE[s.lang]
  };
  for (const [k, v] of Object.entries(og)) html = html.replace(new RegExp('<meta property="' + k + '" content="[^"]*">'), '<meta property="' + k + '" content="' + esc(v) + '">');
  html = html.replace(/\n\s*<meta property="og:locale:alternate"[^>]*>/g, "");
  if (s.image !== "images/og.jpg") html = html.replace(/\n\s*<meta property="og:image:(width|height)"[^>]*>/g, "");
  // schema.org: what the page is, for search engines
  const ld = {
    "@context": "https://schema.org", "@type": "ShortStory", name: s.title, headline: s.title, description: desc,
    inLanguage: s.lang, genre: word(s.lang, "genre." + s.genre), url, image: ORIGIN + s.image,
    author: s.authorUrl && !s.sender ? { "@type": "Person", name: s.author, url: s.authorUrl } : { "@type": "Person", name: s.author },
    datePublished: new Date(s.date).toISOString().slice(0, 10), wordCount: s.words, timeRequired: "PT" + minutes + "M",
    isAccessibleForFree: true, publisher: { "@type": "Organization", name: "JoJo ING", url: ORIGIN }
  };
  if (s.updated) ld.dateModified = new Date(s.updated).toISOString().slice(0, 10);
  if (s.ai) ld.creativeWorkStatus = "AI-assisted";
  if (s.tags.length) ld.keywords = s.tags.map((x) => word(s.lang, "tag." + x)).join(", ");
  if (s.series) { ld.isPartOf = { "@type": "CreativeWorkSeries", name: s.series }; ld.position = s.part; }
  const json = JSON.stringify(ld).replace(/</g, "\\u003c");
  html = html.replace('<link rel="icon"', '<script type="application/ld+json">' + json + "</script>\n  <link rel=\"icon\"");

  // the story itself
  html = translateChrome(html, ui);
  html = html.replace("<h1></h1>", "<h1" + (s.tale ? attrs : "") + ">" + esc(s.title) + "</h1>");
  html = html.replace("<div data-genre-link></div>", '<div data-genre-link><span class="card-tags"><a class="genre g-' + s.genre + '" href="stories.html#genre-' + s.genre + '">' + esc(word(ui, "genre." + s.genre)) + "</a></span></div>");
  const profile = (name) => (s.authorUrl ? '<a href="' + esc(s.authorUrl.replace(ORIGIN, "")) + '">' + esc(name) + "</a>" : esc(name));
  const author = s.sender ? esc(s.author) : profile(s.author);
  const sender = s.sender ? '<span class="sender">' + esc(word(ui, "tale.sentBy")) + " " + profile(s.sender) + "</span>" : "";
  html = html.replace("<div data-meta></div>", '<div data-meta><div class="meta"><span class="author"' + (s.tale ? attrs : "") + ">" + author + "</span>" + sender + "<span>" +
    esc(s.tale ? dateText(ui, s.date) : word(ui, "meta.added", { date: dateText(ui, s.date) })) + "</span><span>" + esc(plural(ui, "meta.min", minutes)) + "</span></div></div>");
  if (text.chapters.length >= 2) {
    html = html.replace('<nav class="story-toc" data-toc hidden', '<nav class="story-toc" data-toc');
    html = html.replace("<ol data-toc-list></ol>", "<ol data-toc-list" + (s.tale ? attrs : "") + ">" +
      text.chapters.map((c, i) => '<li><button type="button" data-go-chapter="' + i + '">' + esc(c || word(ui, "reader.chapter", { n: i + 1 })) + "</button></li>").join("") + "</ol>");
  }
  html = html.replace('<div class="story-text" data-text></div>', '<div class="story-text" data-text' + (s.tale ? attrs : "") + ">" + text.html + "</div>");
  if (s.source) html = html.replace('<div class="source" data-source hidden></div>', '<div class="source" data-source><p class="source-line">' +
    (s.tale ? "<span" + attrs + ">" + esc(s.source) + "</span>" : esc(s.source)) + "</p></div>");
  const put = (attr, inner) => { if (inner) html = html.replace(new RegExp("(<(\\w+) [^>]*" + attr + ")(?: hidden)?([^>]*>)(</\\2>)"), (_, open, tag, rest, close) => open + rest + inner + close); };
  put("data-series", s.series ? seriesHTML(s, ui) : "");
  put("data-warns", s.warns.length ? "<b>" + esc(word(ui, "warn.label")) + "</b> " + esc(s.warns.map((x) => word(ui, "warn." + x)).join(", ")) + "." : "");
  put("data-tags", s.tags.map((x) => '<a class="tag" href="stories.html#tag-' + x + '">' + esc(word(ui, "tag." + x)) + "</a>").join(""));
  const at = s.series ? s.parts.indexOf(s) : 0, partBefore = s.series && s.parts[at - 1], partAfter = s.series && s.parts[at + 1];
  put("data-next-part", partAfter ? '<a class="btn btn-primary" href="' + partAfter.file + '">' + esc(word(ui, "series.next", { n: partAfter.part })) +
    " <bdi" + titleAttrs(partAfter) + ">" + esc(partAfter.title) + "</bdi></a>" : "");
  // links to the stories before and after it, in the order of readingOrder in js/main.js; a part of a series leads to its neighbours
  const link = (n, cls, key) => '<a class="' + cls + '" href="' + n.file + '"><span class="dir">' + esc(word(ui, key)) + '</span><span class="t"' +
    (n.tale ? ' lang="' + n.lang + '" dir="' + dir(n.lang) + '"' : "") + ">" + esc(n.title) + "</span></a>";
  html = html.replace(/(<nav class="pager" data-pager[^>]*>)(<\/nav>)/, (_, open, close) => open +
    (partBefore ? link(partBefore, "prev", "series.prevPart") : link(s.prev, "prev", "reader.prev")) +
    (partAfter ? link(partAfter, "next", "series.nextPart") : link(s.next, "next", "reader.next")) + close);
  return html;
}

/* ---------- Classic stories ---------- */
function classicFile(st, lang) { return "story-" + st.slug + (lang === "ru" ? "" : "-" + lang) + ".html"; }
const pages = [];
for (const st of STORIES) {
  if (!st.slug || !/^[a-z0-9-]+$/.test(st.slug)) { console.warn("skip story " + st.id + ": no slug"); continue; }
  const alternates = Object.fromEntries(LANGS.map((l) => [l, classicFile(st, l)]));
  const cover = "images/covers/story-" + st.id + ".png";
  for (const lang of LANGS) {
    const own = st[lang] || st.ru, body = (TEXTS[st.id] || {})[lang] || [];
    pages.push({
      key: "story-" + st.id, file: classicFile(st, lang), lang, pageLang: lang, title: own.title, author: own.author, summary: own.text,
      paragraphs: body, genre: st.genre, date: Date.parse(st.date + "T12:00:00Z"), words: storyWords(body.join("\n")),
      image: fs.existsSync(path.join(SITE, cover)) ? cover : "images/og.jpg",
      seed: st.id, source: own.source || "", minutes: st.minutes, alternates,
      tags: known(st.tags, TAGS), warns: known(st.warns, WARNS)
    });
  }
}

/* ---------- Readers' stories ---------- */
// The same seed as taleSeed in js/main.js: it chooses the look of the story's cover.
function taleSeed(id) {
  let h = 7;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 1000003;
  return h + 1;
}
// The author's pick is the name of its picture; without one the story's id chooses.
const coverPick = (d) => (/^(epic|fairy|dark|myth)-[0-4][0-2]$/.test(d.cover || "") ? d.cover : "");
function taleImage(genre, id, pick) {
  const l = ART.look(genre, taleSeed(id)), file = "images/covers/" + (pick || genre + "-" + l.scene + l.sky) + ".png";
  return fs.existsSync(path.join(SITE, file)) ? file : "images/og.jpg";
}
function plain(v) {
  if (!v || typeof v !== "object") return v;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(plain);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, plain(x)]));
  return null;
}
/* A failed connection, a busy or a broken server: two more tries before giving up. */
async function request(url, options) {
  for (let attempt = 1; ; attempt++) {
    let res = null, error = null;
    try { res = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) }); } catch (e) { error = e; }
    if (res && res.status < 500 && res.status !== 429) return res;
    if (attempt === 3) { if (res) return res; throw error; }
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
}
/* The debug token (Firebase console → App Check → Manage debug tokens) buys a short-lived App Check token.
   Google refuses the site's API key here without the site's address (Referer), before it looks at the token. */
async function appCheckToken(fb, debugToken) {
  const url = "https://firebaseappcheck.googleapis.com/v1/projects/" + fb.projectId + "/apps/" + encodeURIComponent(fb.appId) +
    ":exchangeDebugToken?key=" + encodeURIComponent(fb.apiKey);
  const res = await request(url, { method: "POST", headers: { "Content-Type": "application/json", Referer: ORIGIN }, body: JSON.stringify({ debugToken }) });
  if (!res.ok) throw new Error("App Check did not accept APPCHECK_DEBUG_TOKEN: HTTP " + res.status + " " + (await res.text()).slice(0, 600));
  const { token } = await res.json();
  if (!token) throw new Error("App Check returned no token");
  return token;
}
async function readTales() {
  const fb = CONFIG.firebase || {};
  const emu = process.env.FIRESTORE_EMULATOR_HOST;
  const project = emu ? process.env.GCLOUD_PROJECT || "demo-jojo" : fb.projectId;
  if (!project) throw new Error("no Firebase projectId in js/config.js");
  const base = (emu ? "http://" + emu : "https://firestore.googleapis.com") + "/v1/projects/" + project + "/databases/(default)/documents";
  const key = !emu && fb.apiKey ? "?key=" + encodeURIComponent(fb.apiKey) : "";
  const debugToken = emu ? "" : (process.env.APPCHECK_DEBUG_TOKEN || "").trim();
  const headers = debugToken ? { "X-Firebase-AppCheck": await appCheckToken(fb, debugToken), Referer: ORIGIN } : {};
  if (!emu) console.log("App Check: " + (debugToken ? "verified with the debug token" : "no APPCHECK_DEBUG_TOKEN, reading as an unverified client"));
  const get = async (p) => {
    const res = await request(base + "/" + p + key, { headers });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(p + ": HTTP " + res.status + " " + (await res.text()).slice(0, 200));
    return plain({ mapValue: { fields: (await res.json()).fields || {} } });
  };
  const catalog = await get("catalog/tales");
  const ids = Object.keys((catalog && catalog.items) || {}).filter((id) => /^[A-Za-z0-9]{20}$/.test(id));
  const out = [];
  for (let i = 0; i < ids.length; i += 8) {
    const docs = await Promise.all(ids.slice(i, i + 8).map((id) => get("tales/" + id).then((d) => d && Object.assign(d, { id }))));
    out.push(...docs.filter(Boolean).map((d) => Object.assign(d, { voice: catalog.items[d.id].voice === true })));
  }
  return out;
}
const SOURCE_KEYS = ["own", "folk", "classic", "retelling", "translation"];
if (!process.argv.includes("--no-tales")) {
  try {
    const tales = await readTales();
    for (const d of tales) {
      if (!LANGS.includes(d.lang) || typeof d.body !== "string" || typeof d.title !== "string") continue;
      const lang = d.lang;
      const origin = d.sourceType === "classic" && typeof d.origin === "string" ? d.origin : ""; // signed by its author
      pages.push({
        key: "tale-" + d.id, file: "tale-" + d.id + ".html", lang, tale: true, title: d.title, author: origin || d.authorName || "", sender: origin ? d.authorName || "" : "",
        summary: d.summary || "", paragraphs: d.body.replace(/\r\n?/g, "\n").split("\n"), genre: d.genre, date: d.publishedAt || Date.now(),
        updated: d.updatedAt, words: storyWords(d.body), image: taleImage(d.genre, d.id, coverPick(d)), seed: taleSeed(d.id), cover: coverPick(d), ai: d.ai === true, voice: d.voice,
        tags: known(d.tags, TAGS), warns: known(d.warns, WARNS), uid: d.uid,
        ...(typeof d.series === "string" && d.series.trim() && Number.isInteger(d.part) ? { series: d.series.trim().slice(0, 80), part: d.part } : {}),
        authorUrl: /^[A-Za-z0-9]{1,128}$/.test(d.uid || "") ? ORIGIN + "profile.html#" + d.uid : "",
        source: SOURCE_KEYS.includes(d.sourceType) ? word("ru", "src.label") + " " + word("ru", "src." + d.sourceType) + (d.sourceNote ? ". " + d.sourceNote : "") : ""
      });
    }
    console.log("readers' stories: " + tales.length);
  } catch (e) {
    console.error("::error::Readers' stories could not be read, nothing is published: " + e.message.replace(/\s+/g, " "));
    process.exit(1);
  }
}

/* ---------- Write the pages and the sitemap ---------- */
for (const p of pages.filter((x) => x.series)) {
  p.parts = pages.filter((x) => x.series && x.uid === p.uid && sameName(x.series) === sameName(p.series)).sort((a, b) => a.part - b.part || a.date - b.date);
}
for (const lang of LANGS) {
  // a classic leads to classics in its language, a reader's story (Russian page words) to the Russian ones
  const order = pages.filter((p) => p.tale || p.pageLang === lang)
    .sort((a, b) => (a.tale ? 1 : 0) - (b.tale ? 1 : 0) || (a.tale ? a.date - b.date : a.seed - b.seed));
  order.forEach((p, i) => {
    if (p.tale && lang !== "ru") return;
    p.prev = order[(i - 1 + order.length) % order.length];
    p.next = order[(i + 1) % order.length];
  });
}
for (const p of pages) fs.writeFileSync(path.join(SITE, p.file), page(p));

/* ---------- Pages with a file per language (contest.html, contest-he.html…) ---------- */
// Link previews read the HTML as it is, so a shared link shows its own language only from a page written in it.
// The addresses are the page's <link rel="alternate"> tags and its entries in sitemap.xml, both kept in git.
function languagePages(file, words) {
  const base = read(file).replace(" data-lang-pages", ""); // put there by an earlier build
  for (const lang of LANGS) {
    const url = (base.match(new RegExp('hreflang="' + lang + '" href="' + reEsc(ORIGIN) + '([^"?]+)"')) || [])[1];
    if (!url) throw new Error(file + ": no address for " + lang);
    if (lang === "ru") {
      fs.writeFileSync(path.join(SITE, file), base.replace('<html lang="ru" dir="ltr"', '<html lang="ru" dir="ltr" data-lang-pages'));
      continue;
    }
    const own = (key) => { if (!I18N[lang][key]) throw new Error(lang + ": no text for " + key); return I18N[lang][key]; };
    let html = translateChrome(base, lang)
      .replace('<html lang="ru" dir="ltr"', '<html lang="' + lang + '" dir="' + (lang === "he" ? "rtl" : "ltr") + '" data-page-lang="' + lang + '"')
      .replace(/<meta name="claude:search"[^>]*>\n\s*/, "")
      .replace(/<link rel="canonical"[^>]*>/, '<link rel="canonical" href="' + ORIGIN + url + '">')
      .replace(/\n\s*<meta property="og:locale:alternate"[^>]*>/g, "");
    const og = { "og:title": own(words.title), "og:description": own(words.description), "og:url": ORIGIN + url, "og:image:alt": own(words.imageAlt), "og:locale": LOCALE[lang] };
    for (const [k, v] of Object.entries(og)) html = html.replace(new RegExp('<meta property="' + k + '" content="[^"]*">'), () => '<meta property="' + k + '" content="' + esc(v) + '">');
    fs.writeFileSync(path.join(SITE, url), html);
  }
}
languagePages("contest.html", { title: "contest.pageTitle", description: "contest.metaDesc", imageAlt: "contest.imageAlt" });

// Cards as cardHTML in js/main.js draws them, in Russian like the rest of these pages' HTML.
const LANG_LABEL = { ru: "RU", en: "EN", he: "עב", uk: "UA" };
const GENRES = ["epic", "fairy", "dark", "myth"];
const HEADPHONES = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 17v-5a8 8 0 0 1 16 0v5"/><path d="M4 14h3v6H6a2 2 0 0 1-2-2zM20 14h-3v6h1a2 2 0 0 0 2-2z"/></svg>';
function card(s) {
  const voice = s.voice ? '<span class="card-voice">' + HEADPHONES + esc(word("ru", "voice.card")) + "</span>" : "";
  const attrs = s.tale ? ' lang="' + s.lang + '" dir="' + (s.lang === "he" ? "rtl" : "ltr") + '"' : "";
  const badge = s.tale ? '<span class="lang-badge" lang="' + s.lang + '">' + LANG_LABEL[s.lang] + "</span>" : '<span class="lang-badge">' + esc(word("ru", "badge.classic")) + "</span>";
  const ai = s.ai ? '<span class="ai-badge">' + esc(word("ru", "ai.badge")) + "</span>" : "";
  return '<a class="card" href="' + s.file + '"><div class="card-art">' + ART.cover(s.genre, s.seed, 400, 220, s.cover) + voice + "</div>" +
    '<div class="card-body"><span class="card-tags"><span class="genre g-' + s.genre + '">' + esc(word("ru", "genre." + s.genre)) + "</span>" + badge + ai + "</span>" +
    (s.series ? '<span class="card-series"><bdi' + attrs + ">" + esc(s.series) + "</bdi> · " + esc(word("ru", "series.part", { n: s.part })) + "</span>" : "") +
    "<h3" + attrs + ">" + esc(s.title) + "</h3><p" + attrs + ">" + esc(s.summary) + "</p>" +
    '<div class="meta"><span class="author">' + esc(s.author) + "</span><span>" + esc(word("ru", "meta.min", { n: s.minutes || Math.max(1, Math.round(s.words / 180)) })) + "</span></div></div></a>";
}
function putCards(file, attr, list) {
  const spot = new RegExp("(<div class=\"cards\" " + attr + ">)(?:<!-- cards -->[\\s\\S]*?<!-- /cards -->)?(</div>)");
  const html = read(file);
  if (!spot.test(html)) throw new Error(file + ": no place for the story cards (" + attr + ")");
  fs.writeFileSync(path.join(SITE, file), html.replace(spot, (_, open, close) => open + "<!-- cards -->" + list.map(card).join("") + "<!-- /cards -->" + close));
}
const listed = pages.filter((p) => GENRES.includes(p.genre) && (p.tale || p.pageLang === "ru")).sort((a, b) => b.date - a.date);
putCards("index.html", 'data-latest="3"', listed.slice(0, 3));
putCards("stories.html", "data-catalog", listed);

/* ---------- The New Year card's link preview, 29 December to 7 January (js/new-year.js) ---------- */
// Messengers keep a preview for days, so its words suit both the eve and the New Year itself.
// Only the published copy of index.html changes: the first build after 7 January brings the usual one back.
// --today=2026-12-31 builds as on that day (tests).
{
  const today = process.argv.find((a) => a.startsWith("--today="))?.slice(8) || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  const [y, m, d] = today.split("-").map(Number);
  const year = m === 12 && d >= 29 ? y + 1 : m === 1 && d <= 7 ? y : 0;
  const picture = "images/new-year-" + year + ".jpg"; // drawn once a winter by tools/covers.mjs
  if (year && fs.existsSync(path.join(SITE, picture))) {
    const og = {
      "og:title": "Вам новогодняя открытка: с " + year + " годом!",
      "og:description": "Откройте: внутри ночной замок, снег и поздравление для вас.",
      "og:image": ORIGIN + picture,
      "og:image:alt": year + ": салют над заснеженным замком"
    };
    let html = read("index.html");
    for (const [k, v] of Object.entries(og)) html = html.replace(new RegExp('<meta property="' + k + '" content="[^"]*">'), () => '<meta property="' + k + '" content="' + esc(v) + '">');
    fs.writeFileSync(path.join(SITE, "index.html"), html);
    console.log("New Year link preview: " + year);
  } else if (year) console.warn("no " + picture + ": run node tools/covers.mjs for the New Year link preview");
}

const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const entries = pages.map((p) => {
  const alt = p.alternates
    ? LANGS.map((l) => '\n    <xhtml:link rel="alternate" hreflang="' + l + '" href="' + ORIGIN + p.alternates[l] + '"/>').join("") +
      '\n    <xhtml:link rel="alternate" hreflang="x-default" href="' + ORIGIN + p.alternates.ru + '"/>'
    : "";
  return "  <url>\n    <loc>" + ORIGIN + p.file + "</loc>\n    <lastmod>" + day(p.updated || p.date) + "</lastmod>" + alt + "\n  </url>";
});
const sitemap = read("sitemap.xml").replace(/\n?<!-- stories -->[\s\S]*?<!-- \/stories -->/, "");
fs.writeFileSync(path.join(SITE, "sitemap.xml"), sitemap.replace("</urlset>", "<!-- stories -->\n" + entries.join("\n") + "\n<!-- /stories -->\n</urlset>"));
console.log("story pages: " + pages.length);
