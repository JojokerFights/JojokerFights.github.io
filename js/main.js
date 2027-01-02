/*
 * Site behaviour: shared header/footer, language and theme switching, mobile
 * menu, illustrations, story cards, catalog search/sort/filter, the reading
 * page and the newsletter form. Accounts, comments and live likes are in
 * community.js, which uses window.JOJO_SITE defined below.
 *
 * Translations: Russian text lives in the HTML itself (and in the header/footer
 * templates below). On load it is captured as the "ru" dictionary, so only
 * English and Hebrew, plus Russian strings that only scripts use, are kept in
 * translations-<lang>.js. Elements opt in with:
 *   data-i18n="key"        -> textContent
 *   data-i18n-html="key"   -> innerHTML (only for our own strings with links)
 *   data-i18n-attr="attr:key,attr2:key2"
 * Story texts come from stories.js. Whenever the language changes the event
 * "jojo:lang" fires and everything built by script is drawn again.
 */
(function () {
  "use strict";

  /* The story form moved from add.html to write.html: old links to it (an edit, a place) go there. */
  if (document.body && document.body.getAttribute("data-page") === "add" &&
      (/^#(edit|tale)-/.test(location.hash) || /[?&]place=/.test(location.search))) {
    location.replace("write.html" + location.search + location.hash);
    return;
  }

  /* A story's own page (story-<slug>.html, tale-<id>.html) is built at deploy time. Until a new
     reader's story gets one, GitHub Pages answers with 404.html: send the reader to the page that
     draws any story by script. */
  if (document.body && document.body.getAttribute("data-page") === "notfound") {
    var miss = location.pathname.match(/\/(?:tale-([A-Za-z0-9]{20})|story-([a-z0-9-]+?)(?:-(?:en|he|uk))?)(?:\.html)?$/);
    var classic = miss && miss[2] && (window.JOJO_STORIES || []).filter(function (s) { return s.slug === miss[2]; })[0];
    if (miss && (miss[1] || classic)) {
      location.replace("story.html" + (miss[1] ? "#tale-" + miss[1] : "#story-" + classic.id));
      return;
    }
  }

  var LANG = window.JOJO_LANG; // js/lang.js: which language to show, and where its texts are
  var LANGS = LANG.all, LANG_KEY = LANG.key;
  var pinnedLang = LANG.pinned, urlLang = LANG.fromUrl;
  var THEME_KEY = "jojo-theme", FONT_KEY = "jojo-font";
  var config = window.JOJO_CONFIG || {};
  /* The newsletter is offered only once its Worker's address is filled in (js/config.js). */
  // The Ko-fi page from config.js, "" while there is none.
  function kofiPage() {
    var url = String(((window.JOJO_CONFIG || {}).support || {}).kofi || "").trim().replace(/\/+$/, "");
    return /^https:\/\/ko-fi\.com\/[A-Za-z0-9_]+$/.test(url) ? url : "";
  }

  var LAST_IN_BOOK = 108; // classics with a later id came to the site after the book
  // The book of classics: its cover in the reader's language, and its product in the Ko-fi shop, or the
  // whole shop while config.js has no product link. There is no Ukrainian edition: its readers get the shop.
  function bookOffer(lang) {
    var page = kofiPage();
    if (!page) return null;
    var url = String((((window.JOJO_CONFIG || {}).support || {}).books || {})[lang] || "").trim();
    return {
      cover: "images/book/cover-" + (lang === "uk" ? "en" : lang) + ".jpg",
      url: /^https:\/\/ko-fi\.com\/s\/[A-Za-z0-9]+$/.test(url) ? url : page + "/shop"
    };
  }

  // Fills in the book's block (under a classic, on support.html); it stays hidden without a Ko-fi page.
  function showBook(book, wanted) {
    if (!book) return;
    var offer = wanted ? bookOffer(document.documentElement.lang) : null;
    book.hidden = !offer;
    if (!offer) return;
    book.querySelector("[data-book-cover]").src = offer.cover;
    book.querySelector("[data-book-buy]").href = offer.url;
  }

  function newsletterReady() {
    return !!config.newsletter;
  }
  var appCheckOn = !!(config.firebase && config.firebase.appCheck && config.firebase.appCheck.siteKey);
  // Texts by language; js/lang.js loads the first one, setLanguage the others.
  var dict = window.JOJO_I18N = window.JOJO_I18N || {};
  var STORIES = window.JOJO_STORIES || [];
  // Public-domain classics are "story-N"; readers' stories, loaded by community.js, are "tale-<id>".
  STORIES.forEach(function (st) { st.key = "story-" + st.id; st.seed = st.id; });
  // the full texts come from js/story-texts.js, which only story.html loads: a story's own page
  // (tools/build-pages.mjs) has its text in the HTML already
  var TEXTS = window.JOJO_TEXTS || {};
  STORIES.forEach(function (st) {
    var tx = TEXTS[st.id] || {};
    Object.keys(tx).forEach(function (l) { if (st[l]) st[l].body = tx[l]; });
  });
  var SAMPLES = STORIES.slice();
  /* The world map (js/world.js, only on the pages that need it): classics get their place here. */
  var WORLD = window.JOJO_WORLD || null;
  // ALL_PLACES: every place, hidden ones too (the team edits them); PLACES: what readers see.
  // js/world.js holds the built-in list; once the team edits the map, world/places in
  // Firestore replaces it (community.js reads it and calls setWorld).
  var BUILT_IN = WORLD ? WORLD.places.map(function (p) { return Object.assign({ hidden: false }, p); }) : [];
  var ALL_PLACES = BUILT_IN.slice();
  var PLACES = ALL_PLACES.slice();
  var PLACE_ID = /^[a-z]{2,20}$/;
  function placeById(id) { return PLACES.filter(function (p) { return p.id === id; })[0] || null; }
  function anyPlace(id) { return ALL_PLACES.filter(function (p) { return p.id === id; })[0] || null; }
  if (WORLD) STORIES.forEach(function (st) { st.place = WORLD.classics[st.id] || ""; });
  var talesReady = !((config.firebase || {}).apiKey && (config.firebase || {}).projectId); // nothing to wait for without Firebase
  var talesFailed = false;
  var viewer = { uid: null, admin: false, owner: false, mod: false, reported: {} }; // mod: may decide about the open story
  var ART = window.JOJO_ART || null;
  // Russian taken from the page. Text is only ever written back as text; the Russian
  // of data-i18n-html elements is kept as copies of their nodes, never as an HTML string.
  var ruText = {}, ruNodes = {};
  var currentLang = "ru";
  var root = document.documentElement;

  root.classList.add("js");

  function store(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* private mode */ } }
  function recall(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function esc(v) {
    return String(v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }

  /* ---------- Story text: paragraphs with a light markup ----------
     One line is one paragraph. "## Title" starts a chapter, "* * *" (or ***, ---) is a scene break,
     "> text" is a quote; **bold**, *italic* and _italic_ work inside a line.
     Each line is escaped first, so the markup can only ever add these few tags. */
  var WORD_RE = /[0-9A-Za-zÀ-ɏͰ-ϿЀ-ӿ֐-׿]/;
  // words for reading time: "##", "*" and "* * *" are markup, not words
  function storyWords(text) { return String(text || "").split(/\s+/).filter(function (w) { return WORD_RE.test(w); }).length; }
  var EM_BEFORE = "(^|[\\s(\\[«„\"—–;-])", EM_AFTER = "(?=$|[\\s.,:;!?)\\]»…—–&-])";
  var EM_STAR = new RegExp(EM_BEFORE + "\\*(?=\\S)([^*]*?\\S)\\*" + EM_AFTER, "g");
  var EM_LINE = new RegExp(EM_BEFORE + "_(?=\\S)([^_]*?\\S)_" + EM_AFTER, "g");
  function inlineHTML(s) {
    return esc(s)
      .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, "<strong>$1</strong>")
      .replace(EM_STAR, "$1<em>$2</em>")
      .replace(EM_LINE, "$1<em>$2</em>");
  }
  /* A reader's link to another site asks first: "You are leaving for <site>". The site's
     name is shown as the browser will see it (xn--… for look-alike letters). "Go" is itself
     the link, so the browser opens it from a real click. Ctrl/middle clicks are left alone. */
  var leaveBox = null;
  function leaveAsk(a) {
    var host = a.getAttribute("data-leave"), shown = a.querySelector(".ugc-host");
    var typed = shown ? shown.textContent : host;
    if (!leaveBox) {
      leaveBox = document.createElement("dialog");
      leaveBox.className = "modal leave-modal";
      leaveBox.setAttribute("aria-labelledby", "leave-title");
      document.body.appendChild(leaveBox);
      leaveBox.addEventListener("click", function (e) {
        if (e.target === leaveBox || e.target.closest("[data-leave-stay]") || e.target.closest("[data-leave-go]")) leaveBox.close();
      });
    }
    leaveBox.innerHTML = '<div class="modal-box"><h2 id="leave-title">' + esc(t("leave.title")) + "</h2>" +
      '<p class="leave-host">' + esc(typed) + (typed.toLowerCase().replace(/^www\./, "") !== host.replace(/^www\./, "") ? " <small>(" + esc(host) + ")</small>" : "") + "</p>" +
      '<p class="leave-url">' + esc(a.href) + "</p>" +
      '<p class="modal-lede">' + esc(t("leave.note")) + "</p>" +
      '<div class="leave-actions"><a class="btn btn-primary" data-leave-go href="' + esc(a.href) + '" target="_blank" rel="nofollow ugc noopener noreferrer">' + esc(t("leave.go")) + "</a>" +
      '<button class="btn btn-quiet" type="button" data-leave-stay>' + esc(t("leave.stay")) + "</button></div></div>";
    leaveBox.showModal();
    leaveBox.querySelector("[data-leave-stay]").focus();
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a.ugc-link[data-leave]");
    if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    leaveAsk(a);
  });

  var BREAK_RE = /^(?:\*\s*){3,}$|^(?:-\s*){3,}$|^(?:—\s*){2,}$/;
  var CHAPTER_RE = /^#{1,3}\s+(\S.*)$/;
  function chapterTitle(line) { return line.replace(/\*\*|[*_]/g, "").trim(); }
  /* ---------- Links in comments and topics ----------
     Readers write plain text; web addresses in it (http://, https:// or www.) become links.
     The text is escaped piece by piece and only an <a> built here is added, so markup can
     never come from the reader. Links to other sites open in a new tab and carry
     rel="nofollow ugc", so search engines give spam no weight. Other schemes (javascript:,
     data:...) and addresses with a "user@" part (https://google.com@evil.example) stay text. */
  var MAX_LINKS = 3; // per comment or topic; the same limit is in firestore.rules (linksOk)
  var LINKS_AFTER = 24 * 3600 * 1000; // new readers post links a day after signing up (linksOk too)
  var LINK_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'«»]+/gi;
  function countLinks(text) { return (String(text || "").match(/(?:https?:\/\/)?www\.|https?:\/\//gi) || []).length; }
  function linkOf(raw) {
    // trailing punctuation belongs to the sentence; a ")" stays only when the address opened one
    var m = raw, tail = "";
    while (/[.,:;!?…)\]}*_]$/.test(m)) {
      if (m.slice(-1) === ")" && (m.match(/\(/g) || []).length >= (m.match(/\)/g) || []).length) break;
      tail = m.slice(-1) + tail;
      m = m.slice(0, -1);
    }
    var url;
    try { url = new URL(/^www\./i.test(m) ? "https://" + m : m); } catch (e) { return null; }
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    if (url.hostname.indexOf(".") < 1) return null;
    // what the reader sees: the site's name first and plain, then the rest of the address
    var host = m.replace(/^https?:\/\//i, "").replace(/[\/?#].*$/, "");
    return { href: url.href, host: host, ascii: url.hostname, rest: m.slice(m.indexOf(host) + host.length),
      text: m, tail: tail, own: /(^|\.)jojoing\.com$/i.test(url.hostname) };
  }
  function linkHTML(text) {
    text = String(text == null ? "" : text);
    var out = "", last = 0, m;
    LINK_RE.lastIndex = 0;
    while ((m = LINK_RE.exec(text))) {
      var link = linkOf(m[0]);
      if (!link) continue;
      var rest = link.rest.length > 40 ? link.rest.slice(0, 38) + "…" : link.rest;
      out += esc(text.slice(last, m.index)) +
        '<a class="ugc-link" href="' + esc(link.href) + '"' +
        (link.own ? "" : ' target="_blank" rel="nofollow ugc noopener noreferrer" data-leave="' + esc(link.ascii) + '"') +
        ' title="' + esc(link.href) + '"><span class="ugc-host">' + esc(link.host) + "</span>" +
        (rest && rest !== "/" ? '<span class="ugc-rest">' + esc(rest) + "</span>" : "") +
        (link.own ? "" : '<span class="ugc-out" aria-hidden="true">↗</span>') + "</a>" + esc(link.tail);
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }

  /* Poems: four or more short lines in a row, at least a third of them ending mid-sentence (prose
     paragraphs and dialogue end with a full stop). They stay lines of one stanza, not paragraphs;
     empty lines part the stanzas, unless there is one after every line. */
  function isVerse(lines) {
    var open = lines.filter(function (l) { return !/[.!?…:;]["»”“)\]]*$/.test(l.text); }).length;
    return lines.length >= 4 && open * 3 >= lines.length;
  }
  function linesHTML(lines) { // lines: [{ text, gap: an empty line before it }]
    var out = "", run = [];
    function flush() {
      if (isVerse(run)) {
        var spaced = run.slice(1).every(function (l) { return l.gap; });
        out += '<p class="verse">' + run.map(function (l, i) {
          return (i ? (l.gap && !spaced ? '</p><p class="verse">' : "<br>") : "") + inlineHTML(l.text);
        }).join("") + "</p>";
      } else out += run.map(function (l) { return "<p>" + inlineHTML(l.text) + "</p>"; }).join("");
      run = [];
    }
    lines.forEach(function (l) {
      if (l.text.length <= 70) { run.push(l); return; }
      flush();
      out += "<p>" + inlineHTML(l.text) + "</p>";
    });
    flush();
    return out;
  }

  // paragraphs (lines, empty ones too) -> { html, chapters: [plain titles] }
  function storyHTML(paragraphs) {
    var out = [], quote = [], chapters = [], plain = [], gap = false;
    function flush() {
      if (plain.length) out.push(linesHTML(plain));
      plain = [];
      if (quote.length) out.push("<blockquote>" + quote.join("") + "</blockquote>");
      quote = [];
    }
    (paragraphs || []).forEach(function (p) {
      p = String(p).trim();
      if (!p) { gap = true; return; }
      var spaced = gap;
      gap = false;
      var q = /^>\s?(.*)$/.exec(p);
      if (q) { if (plain.length) flush(); if (q[1].trim()) quote.push("<p>" + inlineHTML(q[1].trim()) + "</p>"); return; }
      if (quote.length) flush();
      if (BREAK_RE.test(p)) { flush(); out.push('<hr class="story-break">'); return; }
      var c = CHAPTER_RE.exec(p);
      if (c) {
        flush();
        chapters.push(chapterTitle(c[1]));
        out.push('<h2 class="story-chapter" data-chapter="' + (chapters.length - 1) + '">' + inlineHTML(c[1].trim()) + "</h2>");
        return;
      }
      plain.push({ text: p, gap: spaced });
    });
    flush();
    return { html: out.join(""), chapters: chapters };
  }

  /* ---------- Shared header & footer ---------- */

  var NAV = [
    { href: "index.html", key: "nav.home", text: "Главная", page: "home" },
    { href: "stories.html", key: "nav.stories", text: "Истории", page: "stories" },
    { href: "write.html", key: "nav.write", text: "Написать", page: "write" },
    { href: "map.html", key: "nav.map", text: "Карта мира", page: "map" },
    { href: "clubs.html", key: "nav.clubs", text: "Клубы", page: "clubs" },
    { href: "about.html", key: "nav.about", text: "О проекте", page: "about" }
  ];

  var ICONS = {
    moon: '<svg class="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
    sun: '<svg class="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.3C1 8.4 3 5 6.4 5c2 0 3.5 1.1 4.3 2.6h2.6C14.1 6.1 15.6 5 17.6 5 21 5 23 8.4 21.6 11.7 19.5 16.4 12 21 12 21z"/></svg>'
  };

  /* The contest (contest.html). A story enters it through its place on the world map, so nothing
     in the database is special about it: readers' stories without the AI mark, set in this place
     and published while the contest runs. Elements with data-contest-phase show only in the
     phases they name: "open" (stories are accepted), "vote", "done". Times are Jerusalem's. */
  var CONTEST = {
    place: "pass",
    from: Date.parse("2026-12-25T00:00:00+02:00"),
    until: Date.parse("2027-02-01T00:00:00+02:00"),
    voteUntil: Date.parse("2027-02-08T00:00:00+02:00")
  };
  function contestPhase() {
    var now = Date.now();
    return now < CONTEST.until ? "open" : now < CONTEST.voteUntil ? "vote" : "done";
  }
  function initContest() {
    var phase = contestPhase();
    document.querySelectorAll("[data-contest-phase]").forEach(function (el) {
      el.hidden = el.getAttribute("data-contest-phase").split(" ").indexOf(phase) < 0;
    });
    var box = document.querySelector("[data-contest-entries]");
    if (!box) return;
    function draw() {
      var list = STORIES.filter(function (st) {
        return st.tale && st.place === CONTEST.place && !st.ai && !st.sender && st.time >= CONTEST.from && st.time < CONTEST.voteUntil;
      }).sort(newestFirst);
      box.innerHTML = list.map(cardHTML).join("");
      box.hidden = !list.length;
      document.querySelector("[data-contest-like]").hidden = !list.length || phase === "done";
      document.querySelector("[data-contest-failed]").hidden = !talesFailed;
      document.querySelector("[data-contest-none]").hidden = !!list.length || !talesReady || talesFailed || phase !== "open";
    }
    document.addEventListener("jojo:lang", draw);
    document.addEventListener("jojo:data", draw);
    draw();
  }

  function renderHeader() {
    var slot = document.querySelector("[data-site-header]");
    if (!slot) return;
    var page = document.body.getAttribute("data-page");
    var links = NAV.map(function (item) {
      var current = item.page && (item.page === page || (item.page === "clubs" && page === "club")) ? ' aria-current="page"' : "";
      return '<li><a href="' + item.href + '"' + current + ' data-i18n="' + item.key + '">' + item.text + "</a></li>";
    }).join("");

    slot.outerHTML =
      '<a class="skip-link" href="#main" data-i18n="a11y.skip">Перейти к содержимому</a>' +
      '<header class="site-header"><div class="wrap">' +
      '<a class="brand" href="index.html"><img src="images/logo.webp" alt="" width="38" height="38"><span dir="ltr">JoJo <b>ING</b></span></a>' +
      '<nav class="nav" id="site-nav" data-i18n-attr="aria-label:a11y.nav" aria-label="Основная навигация"><ul>' + links + "</ul></nav>" +
      '<div class="lang-switch" role="group" data-i18n-attr="aria-label:a11y.lang" aria-label="Язык">' +
      '<button type="button" data-lang="ru" lang="ru">RU</button>' +
      '<button type="button" data-lang="en" lang="en">EN</button>' +
      '<button type="button" data-lang="he" lang="he">עב</button>' +
      '<button type="button" data-lang="uk" lang="uk">UA</button>' +
      "</div>" +
      '<div class="account" data-account></div>' +
      '<button class="icon-btn theme-toggle" type="button" data-i18n-attr="aria-label:a11y.theme,title:a11y.theme" aria-label="Сменить тему" title="Сменить тему">' + ICONS.moon + ICONS.sun + "</button>" +
      '<button class="icon-btn menu-toggle" type="button" aria-expanded="false" aria-controls="site-nav" data-i18n-attr="aria-label:a11y.menu" aria-label="Меню">' + ICONS.menu + "</button>" +
      "</div></header>";
  }

  function renderFooter() {
    var slot = document.querySelector("[data-site-footer]");
    if (!slot) return;
    slot.outerHTML =
      '<footer class="site-footer"><div class="strip" data-art="footer"></div><div class="footer-main"><div class="wrap">' +
      '<p>© ' + new Date().getFullYear() + ' <span dir="ltr">JoJo ING</span> — <span data-i18n="footer.tagline">Фэнтези: истории и легенды</span></p>' +
      "<ul>" +
      '<li><a href="stories.html" data-i18n="nav.stories">Истории</a></li>' +
      '<li><a href="write.html" data-i18n="footer.add">Добавить историю</a></li>' +
      '<li><a href="map.html" data-i18n="nav.map">Карта мира</a></li>' +
      '<li><a href="clubs.html" data-i18n="nav.clubs">Клубы</a></li>' +
      (contestPhase() !== "done" ? '<li><a href="contest.html" data-i18n="footer.contest">Конкурс «Зимняя легенда»</a></li>' : "") +
      '<li><a href="about.html" data-i18n="nav.about">О проекте</a></li>' +
      '<li><a href="faq.html" data-i18n="footer.faq">Частые вопросы</a></li>' +
      (kofiPage() ? '<li><a href="support.html" data-i18n="footer.support">Поддержать сайт</a></li>' : "") +
      '<li><a href="rules.html" data-i18n="footer.rules">Правила сообщества</a></li>' +
      '<li><a href="privacy.html" data-i18n="footer.privacy">Конфиденциальность</a></li>' +
      (newsletterReady() ? '<li><a href="newsletter.html" data-i18n="footer.subscribe">Рассылка</a></li>' : "") +
      "</ul>" +
      // reCAPTCHA (App Check) hides its corner badge; Google then asks for this line instead.
      (appCheckOn ? '<p class="footer-note" data-i18n-html="footer.recaptcha">Сайт защищён reCAPTCHA, действуют <a href="https://policies.google.com/privacy" rel="noopener">Политика конфиденциальности</a> и <a href="https://policies.google.com/terms" rel="noopener">Условия использования</a> Google.</p>' : "") +
      "</div></div></footer>";
    // The privacy page tells about reCAPTCHA only while it is on.
    if (appCheckOn) document.querySelectorAll("[data-appcheck-note]").forEach(function (el) { el.hidden = false; });
  }

  /* ---------- Illustrations ---------- */

  function drawArt() {
    if (!ART) return;
    document.querySelectorAll("[data-art]").forEach(function (el) {
      var kind = el.getAttribute("data-art");
      if (kind === "hero") el.innerHTML = ART.hero();
      else if (kind === "book") el.innerHTML = ART.book();
      else if (kind === "divider") el.innerHTML = ART.divider();
      else el.innerHTML = ART.strip(kind);
    });
  }

  /* ---------- i18n ---------- */

  function parseAttrSpec(spec) {
    return spec.split(",").map(function (pair) {
      var parts = pair.split(":");
      return { attr: parts[0].trim(), key: parts[1].trim() };
    });
  }

  function captureRussian() {
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      ruText[el.getAttribute("data-i18n")] = el.textContent;
    });
    document.querySelectorAll("[data-i18n-html]").forEach(function (el) {
      ruNodes[el.getAttribute("data-i18n-html")] = Array.prototype.map.call(el.childNodes, function (n) { return n.cloneNode(true); });
    });
    document.querySelectorAll("[data-i18n-attr]").forEach(function (el) {
      parseAttrSpec(el.getAttribute("data-i18n-attr")).forEach(function (p) {
        ruText[p.key] = el.getAttribute(p.attr) || "";
      });
    });
  }

  /* Text for a key in the current language; {name} placeholders are filled from vars. */
  function t(key, vars) {
    var table = dict[currentLang] || {};
    var s = table[key] != null ? table[key] : ruText[key] != null ? ruText[key] : dict.ru && dict.ru[key] != null ? dict.ru[key] : key;
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
    return s;
  }

  function lookup(key) {
    if (currentLang === "ru") return ruText[key];
    var value = (dict[currentLang] || {})[key];
    if (value == null) {
      console.warn("[i18n] missing " + currentLang + " key:", key);
      return ruText[key];
    }
    return value;
  }

  /* Elements with links inside: our own HTML from translations-<lang>.js, or the page's Russian nodes. */
  function translateHtml(el) {
    var key = el.getAttribute("data-i18n-html");
    var value = currentLang === "ru" ? null : (dict[currentLang] || {})[key];
    if (value != null) { el.innerHTML = value; return; }
    if (currentLang !== "ru") console.warn("[i18n] missing " + currentLang + " key:", key);
    var nodes = ruNodes[key];
    if (!nodes) return;
    while (el.firstChild) el.removeChild(el.firstChild);
    nodes.forEach(function (n) { el.appendChild(n.cloneNode(true)); });
  }

  function applyLanguage(lang) {
    currentLang = LANGS.indexOf(lang) >= 0 ? lang : "ru";
    root.lang = currentLang;
    root.dir = currentLang === "he" ? "rtl" : "ltr";

    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var v = lookup(el.getAttribute("data-i18n"));
      if (v != null) el.textContent = v;
    });
    document.querySelectorAll("[data-i18n-html]").forEach(translateHtml);
    document.querySelectorAll("[data-i18n-attr]").forEach(function (el) {
      parseAttrSpec(el.getAttribute("data-i18n-attr")).forEach(function (p) {
        var v = lookup(p.key);
        if (v != null) el.setAttribute(p.attr, v);
      });
    });
    document.querySelectorAll(".lang-switch button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-lang") === currentLang));
    });

    // Opening a page written in one language (a shared link) must not change the language the reader chose.
    if (!pinnedLang() || !LANG.saved()) store(LANG_KEY, currentLang);
    syncLangUrl();
    document.dispatchEvent(new CustomEvent("jojo:lang"));
  }

  /* Shows the page in another language, loading its texts first. The last language asked for wins. */
  var wantedLang = null;
  function setLanguage(wanted) {
    var lang = LANGS[LANGS.indexOf(wanted)]; // our own name of the language: it goes into a script's address
    if (!lang) return;
    wantedLang = lang;
    store(LANG_KEY, lang); // at once: the reader may leave for the next page before the texts arrive
    if (dict[lang]) { applyLanguage(lang); return; }
    var s = document.createElement("script");
    s.src = LANG.file(lang);
    s.onload = function () { if (wantedLang === lang && dict[lang]) applyLanguage(lang); };
    s.onerror = function () { s.remove(); }; // no connection: the page stays as it is, the button can be pressed again
    document.head.appendChild(s);
  }

  function langQuery() { return urlLang() ? "?lang=" + currentLang : ""; }

  /* When the address names a language, keep it and the canonical link in step with the chosen one. */
  function syncLangUrl() {
    // The deploy gives this page a file per language (contest-he.html): the address becomes that file's,
    // so that a copied link previews in the reader's language.
    var own = root.hasAttribute("data-lang-pages") && document.querySelector('link[rel="alternate"][hreflang="' + currentLang + '"]');
    if (own) {
      var rest = new URLSearchParams(location.search);
      rest.delete("lang");
      try { history.replaceState(history.state, "", new URL(own.href).pathname + (String(rest) ? "?" + rest : "") + location.hash); } catch (e) { /* sandboxed frame */ }
      document.querySelector('link[rel="canonical"]').href = own.href;
      return;
    }
    if (!urlLang()) return;
    var params = new URLSearchParams(location.search);
    params.set("lang", currentLang);
    try { history.replaceState(history.state, "", location.pathname + "?" + params + location.hash); } catch (e) { /* sandboxed frame */ }
    var canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) {
      var url = new URL(canonical.href);
      url.searchParams.set("lang", currentLang);
      canonical.href = url.href;
    }
  }

  /* ---------- Theme ---------- */

  var darkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function effectiveTheme() {
    var set = root.getAttribute("data-theme");
    if (set === "light" || set === "dark") return set;
    return darkQuery && darkQuery.matches ? "dark" : "light";
  }

  function initTheme() {
    var btn = document.querySelector(".theme-toggle");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = effectiveTheme() === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      store(THEME_KEY, next);
    });
  }

  /* ---------- Mobile menu ---------- */

  function initMenu() {
    var header = document.querySelector(".site-header");
    var toggle = document.querySelector(".menu-toggle");
    if (!header || !toggle) return;
    function close(focusToggle) {
      if (!header.classList.contains("is-open")) return;
      header.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
      if (focusToggle) toggle.focus();
    }
    toggle.addEventListener("click", function () {
      var open = header.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
      // The links come before the button in the page, so Tab would skip them: start there.
      var first = open && header.querySelector(".nav a");
      if (first) first.focus();
    });
    header.querySelectorAll(".nav a").forEach(function (a) {
      a.addEventListener("click", function () { close(false); });
    });
    header.addEventListener("keydown", function (e) {
      if (e.key === "Escape") close(true);
    });
    header.addEventListener("focusout", function (e) {
      if (e.relatedTarget && !header.contains(e.relatedTarget)) close(false);
    });
  }

  /* ---------- Stories ---------- */

  function field(story, name) {
    var own = story[currentLang] || {};
    return own[name] != null ? own[name] : (story.ru || {})[name];
  }
  /* A story's own address: its page built at deploy time (see tools/build-pages.mjs). */
  function storyHref(story) {
    if (story.tale) return "tale-" + story.id + ".html";
    if (story.slug) return "story-" + story.slug + (currentLang === "ru" ? "" : "-" + currentLang) + ".html";
    return "story.html#" + story.key;
  }
  function langAttrs(story) {
    return story.tale ? ' lang="' + story.lang + '" dir="' + (story.lang === "he" ? "rtl" : "ltr") + '"' : "";
  }
  var LANG_LABEL = { ru: "RU", en: "EN", he: "עב", uk: "UA" };
  function localDate(iso) {
    var p = iso.split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function dateText(iso) {
    var locale = { ru: "ru-RU", en: "en-GB", he: "he-IL", uk: "uk-UA" }[currentLang];
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(localDate(iso));
  }
  function countText(nStories) {
    var cat = "other";
    try { cat = new Intl.PluralRules(currentLang).select(nStories); } catch (e) { /* old browser */ }
    var key = "count." + cat;
    var table = dict[currentLang] || {};
    if (table[key] == null && !(currentLang === "ru" && dict.ru && dict.ru[key] != null)) key = "count.other";
    return t(key, { n: nStories });
  }
  // Sample counts until community.js reports the real ones (setLikes below).
  var liveLikes = false, myLikes = {}, likeCounts = {}, likeBusy = {};
  function isoDay(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }
  function taleSeed(id) {
    var h = 7;
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 1000003;
    return h + 1;
  }
  // The database rules allow nothing else; checked again because these values go into HTML attributes.
  // A story comes either whole (with its text) or as a catalog entry (a word count instead).
  function wellFormed(d) {
    return /^[A-Za-z0-9]{20}$/.test(d.id) && LANGS.indexOf(d.lang) >= 0 && GENRES.indexOf(d.genre) >= 0 &&
      (typeof d.body === "string" ? ["own", "folk", "classic", "retelling", "translation"].indexOf(d.sourceType) >= 0 : typeof d.words === "number");
  }
  var COVER_RE = /^(epic|fairy|dark|myth)-[0-4][0-2]$/;
  /* What a story is about, and what its reader is warned of before the text. The same lists are in
     firestore.rules (validLabels) and tools/build-pages.mjs; their names are tag.* and warn.* in translations. */
  var TAGS = ["dragons", "magic", "monsters", "ghosts", "gods", "beasts", "heroes", "battle", "road", "mystery", "love", "humor", "wisdom", "winter"];
  var WARNS = ["violence", "horror", "death", "abuse", "selfharm"];
  function known(list, all) { return Array.isArray(list) ? all.filter(function (x) { return list.indexOf(x) >= 0; }) : []; }
  function taleStory(d) {
    var full = typeof d.body === "string";
    var words = full ? storyWords(d.body) : d.words;
    var paragraphs = full ? String(d.body).split(/\r?\n/).map(function (p) { return p.trim(); }) : []; // empty lines part the stanzas of a poem
    var published = d.published || Date.now();
    // Someone else's classic sent by a reader is signed by its author (the catalog has "origin" only for these).
    var inSeries = typeof d.series === "string" && d.series.trim() && Math.floor(d.part) === d.part && d.part >= 1 && d.part <= 99;
    var origin = typeof d.origin === "string" && (!full || d.sourceType === "classic") ? d.origin : "";
    return {
      key: "tale-" + d.id, id: d.id, tale: true, full: full, seed: taleSeed(d.id), lang: d.lang, genre: d.genre,
      date: isoDay(published), time: published, minutes: Math.max(1, Math.round(words / 180)), likes: 0,
      uid: d.uid, sourceType: d.sourceType || "own", sourceNote: d.sourceNote || "", ai: d.ai === true, voice: d.voice === true,
      place: typeof d.place === "string" && /^[a-z]{2,20}$/.test(d.place) ? d.place : "",
      cover: COVER_RE.test(d.cover) ? d.cover : "", // the scene its author picked (js/art.js), or ""
      sender: origin ? d.authorName : "",
      series: inSeries ? d.series.trim().slice(0, 80) : "", part: inSeries ? d.part : 0,
      tags: known(d.tags, TAGS), warns: known(d.warns, WARNS),
      ru: { title: d.title, author: origin || d.authorName, text: d.summary, body: paragraphs }
    };
  }
  function likesHTML(story, asButton) {
    var label = esc(t("meta.likes", { n: story.likes }));
    if (asButton && liveLikes) {
      return '<button class="likes like-btn" type="button" data-like-story="' + story.key + '" aria-pressed="' + !!myLikes[story.key] + (likeBusy[story.key] ? '" disabled aria-busy="true' : "") +
        '" aria-label="' + label + '" title="' + esc(t("c.like")) + '">' + ICONS.heart + story.likes + "</button>";
    }
    // A row of "0" on every card reads as "nobody is here": a card shows likes only once there are some.
    if (!story.likes) return "";
    return '<span class="likes" aria-label="' + label + '">' + ICONS.heart + story.likes + "</span>";
  }
  function metaHTML(story) {
    return '<div class="meta"><span class="author">' + esc(field(story, "author")) + "</span>" +
      "<span>" + esc(t("meta.min", { n: story.minutes })) + "</span>" + likesHTML(story) + "</div>";
  }
  function langBadge(story) {
    return story.tale ? '<span class="lang-badge" lang="' + story.lang + '" title="' + esc(t("lang." + story.lang)) + '">' + LANG_LABEL[story.lang] + "</span>"
      : '<span class="lang-badge">' + esc(t("badge.classic")) + "</span>";
  }
  // Stories written with the help of AI carry a mark wherever they are listed.
  function aiBadge(story) {
    return story.ai ? '<span class="ai-badge" title="' + esc(t("ai.title")) + '">' + esc(t("ai.badge")) + "</span>" : "";
  }
  // The author's own reading, approved by a moderator (js/voice.js), is told on the cover.
  var HEADPHONES = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 17v-5a8 8 0 0 1 16 0v5"/><path d="M4 14h3v6H6a2 2 0 0 1-2-2zM20 14h-3v6h1a2 2 0 0 0 2-2z"/></svg>';
  // Finished in this browser. The build does not know it, so card() in tools/build-pages.mjs has no such badge.
  function readBadge(story) {
    return hasRead(story.key) ? '<span class="read-badge">' + esc(t("shelf.read")) + "</span>" : "";
  }
  function voiceBadge(story) {
    return story.voice ? '<span class="card-voice">' + HEADPHONES + esc(t("voice.card")) + "</span>" : "";
  }
  function cardHTML(story) {
    return '<a class="card" href="' + storyHref(story) + '">' +
      '<div class="card-art">' + (ART ? ART.cover(story.genre, story.seed, 400, 220, story.cover) : "") + voiceBadge(story) + "</div>" +
      '<div class="card-body"><span class="card-tags"><span class="genre g-' + story.genre + '">' + esc(t("genre." + story.genre)) + "</span>" + langBadge(story) + aiBadge(story) + readBadge(story) + "</span>" + seriesLine(story) +
      "<h3" + langAttrs(story) + ">" + esc(field(story, "title")) + "</h3><p" + langAttrs(story) + ">" + esc(field(story, "text")) + "</p>" + metaHTML(story) + "</div></a>";
  }
  /* A series ("Part 2 of 5"): one author's stories with the same series name, by part number. */
  function seriesOf(story) {
    if (!story.series) return [];
    var name = normalize(story.series);
    return STORIES.filter(function (s) { return s.tale && s.uid === story.uid && s.series && normalize(s.series) === name; })
      .sort(function (a, b) { return a.part - b.part || (a.time || 0) - (b.time || 0); });
  }
  function seriesLine(story) { // on a card; the same in card(), tools/build-pages.mjs
    return story.series ? '<span class="card-series"><bdi' + langAttrs(story) + ">" + esc(story.series) + "</bdi> · " + esc(t("series.part", { n: story.part })) + "</span>" : "";
  }
  // Over the text; the same in seriesHTML(), tools/build-pages.mjs
  function seriesHTML(story, parts) {
    var head = esc(t("series.label")) + " <b><bdi" + langAttrs(story) + ">" + esc(story.series) + "</bdi></b> · " +
      esc(parts.length > 1 ? t("series.partOf", { n: story.part, total: parts[parts.length - 1].part }) : t("series.part", { n: story.part }));
    if (parts.length < 2) return "<p>" + head + "</p>";
    return "<details><summary>" + head + "</summary><ol>" + parts.map(function (s) {
      var title = langAttrs(s) + ">" + esc(field(s, "title"));
      return '<li value="' + s.part + '">' + (s.key === story.key ? '<b aria-current="page"' + title + "</b>" : '<a href="' + storyHref(s) + '"' + title + "</a>") + "</li>";
    }).join("") + "</ol></details>";
  }
  function tagsHTML(story) {
    return (story.tags || []).map(function (x) { return '<a class="tag" href="stories.html#tag-' + x + '">' + esc(t("tag." + x)) + "</a>"; }).join("");
  }
  function warnsHTML(list) {
    return "<b>" + esc(t("warn.label")) + "</b> " + esc(list.map(function (x) { return t("warn." + x); }).join(", ")) + ".";
  }
  function newestFirst(a, b) { return localDate(b.date) - localDate(a.date) || (b.time || 0) - (a.time || 0); }

  /* ---------- Bookmarks and reading progress ----------
     Bookmarks (story keys, newest first) live in this browser; community.js keeps a copy in
     shelf/{uid} for a signed-in reader. How far each story was read stays in this browser. */
  var SHELF_KEY = "jojo-shelf", READING_KEY = "jojo-reading";
  var KEY_RE = /^(story-[0-9]{1,4}|tale-[A-Za-z0-9]{20})$/;
  var shelfSaver = null;
  function shelfList() {
    try {
      var a = JSON.parse(localStorage.getItem(SHELF_KEY) || "[]");
      return Array.isArray(a) ? a.filter(function (k) { return typeof k === "string" && KEY_RE.test(k); }) : [];
    } catch (e) { return []; }
  }
  function shelfHas(key) { return shelfList().indexOf(key) >= 0; }
  function shelfSet(list, quiet) {
    list = list.filter(function (k, i) { return KEY_RE.test(k) && list.indexOf(k) === i; }).slice(0, 300);
    try { localStorage.setItem(SHELF_KEY, JSON.stringify(list)); } catch (e) { /* storage off */ }
    if (!quiet && shelfSaver) shelfSaver(list);
    document.dispatchEvent(new CustomEvent("jojo:shelf"));
  }
  function shelfToggle(key) {
    var list = shelfList(), at = list.indexOf(key);
    if (at >= 0) list.splice(at, 1); else list.unshift(key);
    shelfSet(list);
    return at < 0;
  }
  function readingAll() {
    try { var o = JSON.parse(localStorage.getItem(READING_KEY) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; }
  }
  function readingOf(key) { var r = readingAll()[key]; return r && typeof r.p === "number" ? r : null; }
  function saveReading(key, p) {
    var all = readingAll(), old = all[key];
    p = Math.round(Math.max(0, Math.min(1, p)) * 100) / 100;
    if (old && old.p === p) return;
    all[key] = { p: p, at: Date.now() };
    var keys = Object.keys(all).sort(function (a, b) { return all[b].at - all[a].at; });
    keys.slice(60).forEach(function (k) { delete all[k]; }); // the 60 most recent are enough
    try { localStorage.setItem(READING_KEY, JSON.stringify(all)); } catch (e) { /* storage off */ }
  }
  /* Stories read to the end: a list of its own, since opening one again starts its place afresh. */
  var READ_KEY = "jojo-read", readKeys = null;
  function readList() {
    if (readKeys) return readKeys;
    var saved = recall(READ_KEY);
    try { readKeys = JSON.parse(saved || "[]"); } catch (e) { readKeys = []; }
    readKeys = Array.isArray(readKeys) ? readKeys.filter(function (k) { return typeof k === "string" && KEY_RE.test(k); }) : [];
    if (saved === null) { // the first visit since the list exists: what was finished before it
      var all = readingAll();
      readKeys = Object.keys(all).filter(function (k) { return KEY_RE.test(k) && all[k] && all[k].p >= 0.95; });
      store(READ_KEY, JSON.stringify(readKeys));
    }
    return readKeys;
  }
  function hasRead(key) { return readList().indexOf(key) >= 0; }
  function markRead(key) {
    if (hasRead(key)) return;
    readKeys = null; // another tab may have added to it
    if (hasRead(key)) return;
    readKeys = [key].concat(readList()).slice(0, 1000);
    store(READ_KEY, JSON.stringify(readKeys));
  }
  // started but not finished: what "Continue reading" offers
  function unfinished(r) { return r && r.p >= 0.03 && r.p < 0.95; }
  var BOOKMARK_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg>';
  function bookmarkHTML(story) {
    var on = shelfHas(story.key);
    return '<button class="btn btn-quiet bookmark' + (on ? " is-on" : "") + '" type="button" data-bookmark="' + story.key + '" aria-pressed="' + on + '">' +
      BOOKMARK_ICON + "<span>" + esc(t(on ? "shelf.saved" : "shelf.save")) + "</span></button>";
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-bookmark]");
    if (!b) return;
    var key = b.getAttribute("data-bookmark");
    var on = shelfToggle(key);
    if (window.JOJO_SITE && window.JOJO_SITE.toast) window.JOJO_SITE.toast(t(on ? "shelf.added" : "shelf.removed"));
  });
  document.addEventListener("jojo:shelf", function () {
    document.querySelectorAll("[data-bookmark]").forEach(function (b) {
      var on = shelfHas(b.getAttribute("data-bookmark"));
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-pressed", String(on));
      var label = b.querySelector("span");
      if (label) label.textContent = t(on ? "shelf.saved" : "shelf.save");
    });
  });

  /* Home: the stories the reader started and did not finish. */
  function initContinue() {
    var band = document.querySelector("[data-continue]");
    if (!band) return;
    var box = band.querySelector("[data-continue-list]");
    function draw() {
      var all = readingAll();
      var list = STORIES.filter(function (s) { return unfinished(all[s.key]); })
        .sort(function (a, b) { return all[b.key].at - all[a.key].at; }).slice(0, 3);
      band.hidden = list.length === 0;
      box.innerHTML = list.map(function (s) {
        var pct = Math.round(all[s.key].p * 100);
        return cardHTML(s).replace('<div class="card-art">', '<div class="card-progress" role="img" aria-label="' + esc(t("shelf.readPct", { n: pct })) +
          '"><span style="width:' + pct + '%"></span></div><div class="card-art">');
      }).join("");
    }
    document.addEventListener("jojo:lang", draw);
    document.addEventListener("jojo:data", draw);
    draw();
  }

  /* Home: the newest stories. */
  function initLatest() {
    var box = document.querySelector("[data-latest]");
    if (!box) return;
    var count = +box.getAttribute("data-latest") || 3;
    function draw() { box.innerHTML = STORIES.slice().sort(newestFirst).slice(0, count).map(cardHTML).join(""); }
    draw();
    document.addEventListener("jojo:lang", draw);
    document.addEventListener("jojo:data", draw);
  }

  /* A random story ([data-random]): one not read yet, in a language the reader has chosen, if there is any.
     In the catalog it is one of those shown, so the filters count. */
  var catalogShown = null;
  function randomStory() {
    var pool = catalogShown || STORIES;
    var mine = pool.filter(function (s) { return !s.tale || s.lang === currentLang; });
    if (mine.length) pool = mine;
    var unread = pool.filter(function (s) { return !hasRead(s.key); });
    if (unread.length) pool = unread;
    return pool[Math.floor(Math.random() * pool.length)];
  }
  document.addEventListener("click", function (e) {
    if (!e.target.closest("[data-random]")) return;
    var story = randomStory();
    if (!story) return;
    e.preventDefault();
    location.href = storyHref(story);
  });

  /* Stories like this one, for the end of it: the same author, place, tags, genre or part of the map,
     in a language its reader reads; those not read yet come first. The other parts of its series
     have links of their own. */
  function relatedTo(story, count) {
    var lang = story.tale ? story.lang : currentLang;
    var parts = seriesOf(story), tags = story.tags || [];
    var region = function (s) { var p = s.place && anyPlace(s.place); return p ? p.region : ""; };
    return STORIES.map(function (s) {
      var alike = (story.tale && s.tale && !s.sender && !story.sender && s.uid === story.uid ? 4 : 0) + (s.place && s.place === story.place ? 3 : 0) +
        (s.genre === story.genre ? 3 : 0) + (region(s) && region(s) === region(story) ? 1 : 0) +
        Math.min(2, (s.tags || []).filter(function (x) { return tags.indexOf(x) >= 0; }).length);
      return { story: s, alike: alike, score: alike - (hasRead(s.key) ? 5 : 0) - (!!s.ai !== !!story.ai ? 1 : 0) };
    }).filter(function (x) {
      return x.alike > 0 && x.story.key !== story.key && parts.indexOf(x.story) < 0 && (!x.story.tale || x.story.lang === lang);
    }).sort(function (a, b) { return b.score - a.score || newestFirst(a.story, b.story); })
      .slice(0, count).map(function (x) { return x.story; });
  }

  /* Catalog: search, genre filter and sorting, kept in the address bar. */
  var SORTS = {
    "new": newestFirst,
    popular: function (a, b) { return b.likes - a.likes; },
    "short": function (a, b) { return a.minutes - b.minutes; },
    "long": function (a, b) { return b.minutes - a.minutes; }
  };
  var GENRES = ["epic", "fairy", "dark", "myth"];
  // Catalog sections: every story, only those written with AI, only those without.
  var SECTIONS = ["all", "ai", "human", "shelf"];
  // The address keeps the section, the genre and the tag: #genre-epic, #ai, #ai-genre-epic, #genre-epic-tag-dragons…
  function parseHash(hash) {
    var m = String(hash).match(/^#(?:(ai|human|shelf)(?:-|$))?(?:genre-([a-z]+)(?:-|$))?(?:tag-([a-z]+))?$/) || [];
    return { section: m[1] || "all", genre: GENRES.indexOf(m[2]) >= 0 ? m[2] : "all", tag: TAGS.indexOf(m[3]) >= 0 ? m[3] : "all" };
  }
  function inSection(story, section) {
    if (section === "shelf") return shelfHas(story.key);
    return section === "all" || (section === "ai") === !!story.ai;
  }

  function normalize(s) { return String(s).toLowerCase().replace(/ё/g, "е").trim(); }

  function initCatalog() {
    var grid = document.querySelector("[data-catalog]");
    if (!grid) return;
    var input = document.querySelector("#story-search");
    var clear = document.querySelector(".search .clear");
    var sortSel = document.querySelector("#story-sort");
    var chipsBox = document.querySelector("[data-chips]");
    var sectionsBox = document.querySelector("[data-sections]");
    var aiNote = document.querySelector("[data-ai-note]");
    var line = document.querySelector("[data-results]");
    var empty = document.querySelector("[data-empty]");
    var langSel = document.querySelector("#story-lang");
    var hideRead = document.querySelector("#hide-read");
    var tagSel = document.querySelector("#story-tag");
    var emptyTitle = empty.querySelector("h3"), emptyText = empty.querySelector("p");

    // The genre lives in the address (#genre-epic); a search typed on the home
    // page arrives through sessionStorage, the chosen sort is kept there too.
    var params = new URLSearchParams(location.search);
    var fromHash = parseHash(location.hash);
    var hashGenre = fromHash.genre !== "all" ? fromHash.genre : null;
    var handoff = "", savedSort = null, savedLang = null;
    try {
      handoff = sessionStorage.getItem("jojo-q") || "";
      sessionStorage.removeItem("jojo-q");
      savedSort = sessionStorage.getItem("jojo-sort");
      savedLang = sessionStorage.getItem("jojo-text-lang");
      if (hideRead) hideRead.checked = sessionStorage.getItem("jojo-hide-read") === "1";
    } catch (e) { /* storage unavailable */ }
    var genre0 = hashGenre || params.get("genre");
    var sort0 = params.get("sort") || savedSort;
    var state = {
      q: params.get("q") || handoff,
      genre: GENRES.indexOf(genre0) >= 0 ? genre0 : "all",
      sort: SORTS[sort0] ? sort0 : "new",
      section: fromHash.section,
      tag: fromHash.tag,
      lang: LANGS.indexOf(savedLang) >= 0 ? savedLang : "all"
    };
    input.value = state.q;
    sortSel.value = state.sort;
    if (langSel) langSel.value = state.lang;

    function matches(story, q) {
      if (!q) return true;
      var hay = normalize([field(story, "title"), field(story, "author"), field(story, "text"), t("genre." + story.genre), story.series || ""]
        .concat((story.tags || []).map(function (x) { return t("tag." + x); })).join(" "));
      return q.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
    }

    function syncUrl() {
      try {
        sessionStorage.setItem("jojo-sort", state.sort);
        sessionStorage.setItem("jojo-text-lang", state.lang);
        if (hideRead) sessionStorage.setItem("jojo-hide-read", hideRead.checked ? "1" : "");
      } catch (e) { /* storage unavailable */ }
      var parts = (state.section !== "all" ? [state.section] : []).concat(state.genre !== "all" ? ["genre-" + state.genre] : [])
        .concat(state.tag !== "all" ? ["tag-" + state.tag] : []);
      var target = location.pathname + langQuery() + (parts.length ? "#" + parts.join("-") : "");
      try { history.replaceState(null, "", target); } catch (e) { /* sandboxed frame */ }
    }

    function draw() {
      var q = normalize(state.q);
      // Classics are written in every language, so they pass any language filter.
      var searched = STORIES.filter(function (s) { return matches(s, q) && (state.lang === "all" || !s.tale || s.lang === state.lang); });
      if (tagSel) {
        // only the tags that some story has
        var has = function (s, x) { return (s.tags || []).indexOf(x) >= 0; };
        var used = TAGS.filter(function (x) { return x === state.tag || STORIES.some(function (s) { return has(s, x); }); });
        tagSel.closest("label").hidden = !used.length;
        tagSel.innerHTML = '<option value="all">' + esc(t("stories.tagAll")) + "</option>" + used.map(function (x) {
          return '<option value="' + x + '">' + esc(t("tag." + x)) + "</option>";
        }).join("");
        tagSel.value = state.tag;
        if (state.tag !== "all") searched = searched.filter(function (s) { return has(s, state.tag); });
      }
      // "Hide the read ones" is offered once there is something to hide
      var readCount = STORIES.filter(function (s) { return hasRead(s.key); }).length, hidden = 0;
      if (hideRead) {
        hideRead.closest("label").hidden = !readCount;
        if (readCount && hideRead.checked) {
          hidden = searched.filter(function (s) { return hasRead(s.key) && inSection(s, state.section) && (state.genre === "all" || s.genre === state.genre); }).length;
          searched = searched.filter(function (s) { return !hasRead(s.key); });
        }
      }
      var found = searched.filter(function (s) { return inSection(s, state.section); });

      if (sectionsBox) {
        // The tabs only mean something once there is at least one AI story (or one is asked for by address).
        var anyAi = STORIES.some(function (s) { return s.ai; }), shelved = shelfList().length > 0;
        sectionsBox.hidden = state.section === "all" && !anyAi && !shelved;
        sectionsBox.innerHTML = SECTIONS.filter(function (k) {
          return k === state.section || (k === "shelf" ? shelved : k === "all" || anyAi);
        }).map(function (k) {
          var num = searched.filter(function (s) { return inSection(s, k); }).length;
          var mark = k === "ai" ? '<span class="ai-badge" aria-hidden="true">' + esc(t("ai.badge")) + "</span>" : k === "shelf" ? BOOKMARK_ICON : "";
          return '<button class="section-tab" type="button" data-section="' + k + '" aria-pressed="' + (state.section === k) + '">' + mark +
            esc(t(k === "shelf" ? "shelf.section" : "ai.section." + k)) + '<span class="count">' + num + "</span></button>";
        }).join("");
      }
      if (aiNote) aiNote.hidden = state.section !== "ai";
      var shown = found.filter(function (s) { return state.genre === "all" || s.genre === state.genre; }).sort(SORTS[state.sort]);

      chipsBox.innerHTML = ["all"].concat(GENRES).map(function (g) {
        var num = g === "all" ? found.length : found.filter(function (s) { return s.genre === g; }).length;
        var dot = g === "all" ? "" : '<span class="genre-dot g-' + g + '"></span>';
        return '<button class="chip" type="button" data-genre="' + g + '" aria-pressed="' + (state.genre === g) + '">' + dot +
          esc(t(g === "all" ? "filter.all" : "genre." + g)) + '<span class="count">' + num + "</span></button>";
      }).join("");

      grid.innerHTML = shown.map(cardHTML).join("");
      grid.hidden = shown.length === 0;
      catalogShown = shown;
      empty.hidden = shown.length !== 0;
      emptyTitle.textContent = t(hidden ? "stories.allReadTitle" : "stories.emptyTitle");
      emptyText.textContent = t(hidden ? "stories.allReadText" : "stories.emptyText");
      document.querySelector("button[data-random]").hidden = shown.length < 2;
      line.innerHTML = "<strong>" + esc(countText(shown.length)) + "</strong>" +
        (state.q ? " <span>" + esc(t("stories.forQuery", { q: state.q })) + "</span>" : "") +
        (hidden ? " <span>· " + esc(t("stories.hiddenRead", { n: hidden })) + "</span>" : "");
      clear.hidden = !state.q;
      syncUrl();
    }

    input.addEventListener("input", function () { state.q = input.value; draw(); });
    input.closest("form").addEventListener("submit", function (e) { e.preventDefault(); input.blur(); });
    clear.addEventListener("click", function () { input.value = ""; state.q = ""; draw(); input.focus(); });
    sortSel.addEventListener("change", function () { state.sort = sortSel.value; draw(); });
    if (langSel) langSel.addEventListener("change", function () { state.lang = langSel.value; draw(); });
    if (hideRead) hideRead.addEventListener("change", draw);
    if (tagSel) tagSel.addEventListener("change", function () { state.tag = tagSel.value; draw(); });
    if (sectionsBox) sectionsBox.addEventListener("click", function (e) {
      var tab = e.target.closest(".section-tab");
      if (!tab) return;
      state.section = tab.getAttribute("data-section");
      draw();
    });
    chipsBox.addEventListener("click", function (e) {
      var chip = e.target.closest(".chip");
      if (!chip) return;
      state.genre = chip.getAttribute("data-genre");
      draw();
    });
    document.querySelectorAll("[data-reset]").forEach(function (b) {
      b.addEventListener("click", function () {
        state = { q: "", genre: "all", sort: state.sort, lang: "all", section: "all", tag: "all" };
        input.value = "";
        if (langSel) langSel.value = "all";
        if (hideRead) hideRead.checked = false;
        draw();
      });
    });
    window.addEventListener("hashchange", function () {
      var h = parseHash(location.hash);
      state.genre = h.genre;
      state.section = h.section;
      state.tag = h.tag;
      draw();
    });
    document.addEventListener("jojo:lang", draw);
    document.addEventListener("jojo:data", draw);
    document.addEventListener("jojo:shelf", draw);
    draw();
  }

  /* Reading page: story text, text size, link copying, progress bar and neighbours. */
  var SIZES = [16, 17, 18, 19, 20, 22, 24];

  function initReader() {
    var box = document.querySelector("[data-reader]");
    if (!box) return;
    var notFound = document.querySelector("[data-not-found]");
    var loading = document.querySelector("[data-loading]");
    var cover = document.querySelector("[data-cover]");
    var story = null, prev = null, next = null, parts = [], coverKey = "";

    function currentKey() {
      var m = location.hash.match(/^#((?:story|tale)-[A-Za-z0-9]+)$/);
      if (m) return m[1];
      var id = new URLSearchParams(location.search).get("id");
      if (id) return "story-" + id;
      // a story's own page names it (story-<slug>.html, tale-<id>.html)
      var own = document.body.getAttribute("data-story");
      return own && /^(story-[0-9]{1,4}|tale-[A-Za-z0-9]{20})$/.test(own) ? own : "";
    }
    // What the build wrote into a reader's story's page (tale-<id>.html): its text and genre
    var ownText = /^tale-/.test(document.body.getAttribute("data-story") || "") && box.querySelector("[data-text]").innerHTML.trim();
    var ownGenre = GENRES.filter(function (g) { return box.querySelector("[data-genre-link] .g-" + g); })[0];
    var ownCover = document.body.getAttribute("data-story-cover") || "";
    function drawCover(key, genre, seed, pick) {
      if (!cover || !ART || coverKey === key + genre + pick) return;
      coverKey = key + genre + pick;
      cover.innerHTML = ART.cover(genre, seed, 1200, 360, pick);
    }
    // Classics by number, then readers' stories from the oldest.
    function readingOrder() {
      return STORIES.filter(function (s) { return !s.tale; }).sort(function (a, b) { return a.id - b.id; })
        .concat(STORIES.filter(function (s) { return s.tale; }).sort(function (a, b) { return -newestFirst(a, b); }));
    }
    function pick() {
      var key = currentKey(), order = readingOrder(), index = -1;
      order.forEach(function (s, i) { if (s.key === key) index = i; });
      // A reader's story known only from the catalog: its text is still loading.
      var waiting = (index < 0 && /^tale-/.test(key) && !talesReady) || (index >= 0 && order[index].tale && !order[index].full);
      // The story's own page has its text in the HTML: it is read at once, and also when the database cannot be reached.
      var builtIn = (waiting || (index < 0 && talesFailed)) && document.body.getAttribute("data-story") === key && !!ownText;
      box.hidden = !builtIn && (index < 0 || waiting);
      notFound.hidden = index >= 0 || waiting || builtIn;
      if (loading) loading.hidden = !waiting || builtIn;
      if (cover) cover.hidden = box.hidden;
      if (builtIn && ownGenre) drawCover(key, ownGenre, taleSeed(key.slice(5)), ownCover);
      if (index < 0 || waiting) { story = null; if (!builtIn) coverKey = ""; return; }
      story = order[index];
      // Another classic asked for by #hash on a story's own page, which has no other texts: go to its page.
      if (!story.tale && !field(story, "body") && document.body.getAttribute("data-story") !== story.key) {
        location.replace(storyHref(story));
        story = null;
        return;
      }
      prev = order[(index - 1 + order.length) % order.length];
      next = order[(index + 1) % order.length];
      // a part of a series leads to its neighbours first
      parts = seriesOf(story);
      var at = parts.indexOf(story);
      prev = parts[at - 1] || prev;
      next = parts[at + 1] || next;
      drawCover(story.key, story.genre, story.seed, story.cover || "");
      // community.js shows the comments of the thread named here
      var thread = document.querySelector("#thread");
      if (thread && thread.getAttribute("data-thread") !== story.key) {
        thread.setAttribute("data-thread", story.key);
        document.dispatchEvent(new CustomEvent("jojo:thread"));
      }
    }
    function sourceHTML() {
      var line = t("src.label") + " " + t("src." + story.sourceType) + (story.sourceNote ? ". " + story.sourceNote : "");
      var tools = "";
      if (viewer.uid && viewer.uid === story.uid) tools += '<a class="btn btn-quiet btn-sm" href="write.html#' + story.key + '">' + esc(t("tale.edit")) + "</a>";
      if (viewer.uid && viewer.uid === story.uid) {
        tools += '<button class="btn btn-quiet btn-sm" type="button" data-tale-remove="' + story.id + '">' + esc(t("tale.remove")) + "</button>";
      }
      // the team corrects someone's story, or gives it back to its author with a reason
      if (viewer.mod && viewer.uid !== story.uid) {
        tools += '<a class="btn btn-quiet btn-sm" href="write.html#fix-' + story.id + '">' + esc(t("tale.fix")) + "</a>" +
          '<button class="btn btn-quiet btn-sm" type="button" data-tale-return="' + story.id + '">' + esc(t("tale.return")) + "</button>";
      }
      // a moderator marks a story written with AI that its author did not mark (or takes a wrong mark off)
      if (viewer.mod) {
        tools += '<button class="btn btn-quiet btn-sm" type="button" data-tale-ai="' + story.id + '" data-ai-to="' + !story.ai + '">' +
          esc(t(story.ai ? "tale.aiUnmark" : "tale.aiMark")) + "</button>";
      }
      if (viewer.uid !== story.uid) {
        tools += viewer.reported[story.id]
          ? '<span class="tale-reported">' + esc(t("c.reported")) + "</span>"
          : '<button class="btn btn-quiet btn-sm" type="button" data-tale-report="' + story.id + '">' + esc(t("tale.report")) + "</button>";
      }
      return '<p class="source-line"><span' + langAttrs(story) + ">" + esc(line) + "</span></p>" + (tools ? '<p class="tale-tools">' + tools + "</p>" : "");
    }
    var size = SIZES.indexOf(+recall(FONT_KEY));
    if (size < 0) size = 3;

    function fillBox(selector, html) {
      var el = box.querySelector(selector), open = el.querySelector("details[open]");
      el.hidden = !html;
      el.innerHTML = html;
      if (open && el.querySelector("details")) el.querySelector("details").open = true; // drawn again when the data comes
    }
    function draw() {
      if (!story) return;
      document.title = field(story, "title") + " — JoJo ING";
      var canonical = document.querySelector('link[rel="canonical"]');
      if (canonical && !document.body.getAttribute("data-story")) canonical.href = new URL(storyHref(story), "https://jojoing.com/").href;
      box.querySelector("[data-genre-link]").innerHTML = '<span class="card-tags">' +
        '<a class="genre g-' + story.genre + '" href="stories.html#genre-' + story.genre + '">' + esc(t("genre." + story.genre)) + "</a>" + langBadge(story) +
        (story.ai ? '<a class="ai-badge" href="stories.html#ai" title="' + esc(t("ai.title")) + '">' + esc(t("ai.badge")) + "</a>" : "") +
        placeTag(story) + "</span>";
      if (stampNote.getAttribute("data-key") !== story.key) stampNote.hidden = true;
      // the book holds the first eight classics, so only they mention it
      showBook(box.querySelector("[data-book]"), !story.tale && story.id <= LAST_IN_BOOK);
      // Classics' authors are long gone: their threads ask the reader; readers' stories invite questions to the author.
      var lede = document.querySelector("#comments .lede");
      if (lede) lede.textContent = t(story.tale ? "reader.commentsTale" : "reader.commentsText");
      var h1 = box.querySelector("h1"), text = box.querySelector("[data-text]");
      h1.textContent = field(story, "title");
      [h1, text].forEach(function (el) {
        if (story.tale) { el.setAttribute("lang", story.lang); el.setAttribute("dir", story.lang === "he" ? "rtl" : "ltr"); }
        else { el.removeAttribute("lang"); el.removeAttribute("dir"); }
      });
      // Classics name their author, translator and public-domain status; readers' stories their source and tools.
      var source = box.querySelector("[data-source]");
      if (source) {
        source.hidden = false;
        source.innerHTML = story.tale ? sourceHTML() : '<p class="source-line">' + esc(field(story, "source")) + "</p>";
      }
      // a reader's story: the author's name leads to their profile, with their role beside it
      var author = story.tale && /^[A-Za-z0-9]{1,128}$/.test(story.uid || "")
        ? (story.sender ? '<span class="author"' + langAttrs(story) + ">" + esc(field(story, "author")) + "</span>" : "") +
          '<span class="' + (story.sender ? "sender" : "author") + '">' + (story.sender ? esc(t("tale.sentBy")) + " " : "") +
          '<a href="profile.html#' + story.uid + '">' + esc(story.sender || field(story, "author")) + "</a>" +
          (window.JOJO_SITE.roleMark ? window.JOJO_SITE.roleMark(story.uid) : "") + '<span class="follow-slot" data-follow-slot="' + story.uid + '"></span>' + "</span>"
        : '<span class="author">' + esc(field(story, "author")) + "</span>";
      var slot = box.querySelector("[data-bookmark-slot]");
      if (slot) slot.innerHTML = bookmarkHTML(story);
      setTimeout(function () { document.dispatchEvent(new CustomEvent("jojo:follow-slots")); }, 0);
      box.querySelector("[data-meta]").innerHTML = '<div class="meta">' + author +
        "<span>" + esc(story.tale ? dateText(story.date) : t("meta.added", { date: dateText(story.date) })) + "</span><span>" + esc(t("meta.min", { n: story.minutes })) + "</span>" + likesHTML(story, true) + "</div>";
      // without a body the text and its contents are the ones built into this page
      if (field(story, "body")) {
        var rendered = storyHTML(field(story, "body"));
        text.innerHTML = rendered.html;
        drawToc(rendered.chapters);
      }
      drawShare();
      fillBox("[data-series]", story.series ? seriesHTML(story, parts) : "");
      fillBox("[data-warns]", (story.warns || []).length ? warnsHTML(story.warns) : "");
      fillBox("[data-tags]", tagsHTML(story));
      var following = parts[parts.indexOf(story) + 1];
      fillBox("[data-next-part]", following ? '<a class="btn btn-primary" href="' + storyHref(following) + '">' + esc(t("series.next", { n: following.part })) +
        " <bdi" + langAttrs(following) + ">" + esc(field(following, "title")) + "</bdi></a>" : "");
      var related = box.querySelector("[data-related]"), alike = relatedTo(story, 3);
      related.hidden = !alike.length;
      related.querySelector("[data-related-list]").innerHTML = alike.map(cardHTML).join("");
      box.querySelector("[data-pager]").innerHTML =
        '<a class="prev" href="' + storyHref(prev) + '"><span class="dir">' + esc(t(parts.indexOf(prev) >= 0 ? "series.prevPart" : "reader.prev")) + '</span><span class="t"' + langAttrs(prev) + ">" + esc(field(prev, "title")) + "</span></a>" +
        '<a class="next" href="' + storyHref(next) + '"><span class="dir">' + esc(t(parts.indexOf(next) >= 0 ? "series.nextPart" : "reader.next")) + '</span><span class="t"' + langAttrs(next) + ">" + esc(field(next, "title")) + "</span></a>";
    }

    var sizeVal = box.querySelector("[data-size]");
    var smaller = box.querySelector("[data-smaller]");
    var larger = box.querySelector("[data-larger]");
    function applySize() {
      box.style.setProperty("--fs", SIZES[size] + "px");
      sizeVal.textContent = SIZES[size] + " px";
      smaller.disabled = size === 0;
      larger.disabled = size === SIZES.length - 1;
      store(FONT_KEY, SIZES[size]);
    }
    smaller.addEventListener("click", function () { if (size > 0) { size--; applySize(); } });
    larger.addEventListener("click", function () { if (size < SIZES.length - 1) { size++; applySize(); } });

    // the link to share: the story's own page, which previews well in messengers
    function storyUrl() { return story ? new URL(storyHref(story), location.href).href : location.href; }
    var copyTimer = 0;
    function copyLink(status) {
      function done(ok) {
        status.textContent = t(ok ? "reader.copied" : "reader.copyFail");
        status.style.color = ok ? "" : "var(--danger)";
        clearTimeout(copyTimer);
        copyTimer = setTimeout(function () { status.textContent = ""; }, 3000);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(storyUrl()).then(function () { done(true); }, function () { done(false); });
      } else {
        done(false);
      }
    }
    box.querySelector("[data-copy]").addEventListener("click", function () { copyLink(box.querySelector(".copy-status")); });

    /* ---------- Chapters: a table of contents when a story has two or more ---------- */
    // The address already names the story (#story-…), so chapters are reached by scrolling, not by links.
    var toc = box.querySelector("[data-toc]");
    function drawToc(chapters) {
      if (!toc) return;
      toc.hidden = chapters.length < 2;
      toc.querySelector("[data-toc-list]").outerHTML = "<ol data-toc-list" + langAttrs(story) + "></ol>";
      toc.querySelector("[data-toc-list]").innerHTML = chapters.map(function (title, i) {
        return '<li><button type="button" data-go-chapter="' + i + '">' + esc(title || t("reader.chapter", { n: i + 1 })) + "</button></li>";
      }).join("");
    }
    if (toc) toc.addEventListener("click", function (e) {
      var b = e.target.closest("[data-go-chapter]");
      if (!b) return;
      var h = box.querySelector('[data-text] [data-chapter="' + b.getAttribute("data-go-chapter") + '"]');
      if (h) { h.setAttribute("tabindex", "-1"); h.scrollIntoView({ behavior: "smooth", block: "start" }); h.focus({ preventScroll: true }); }
    });

    /* ---------- The end of the story: like it and share it ---------- */
    // Phones (and most desktop browsers) open the system share sheet; elsewhere
    // the reader gets Telegram, WhatsApp and a copy button.
    var shareBox = box.querySelector("[data-share-actions]");
    var shareStatus = box.querySelector(".share-status");
    var canShare = typeof navigator.share === "function";
    function shareText() { return field(story, "title") + " — JoJo ING"; }
    function drawShare() {
      if (!shareBox) return;
      var url = encodeURIComponent(storyUrl()), text = encodeURIComponent(shareText());
      var icon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M12 3v12"/><path d="m7 8 5-5 5 5"/></svg>';
      shareBox.innerHTML = likesHTML(story, true) + bookmarkHTML(story) + (canShare
        ? '<button class="btn btn-primary" type="button" data-share>' + icon + esc(t("share.button")) + "</button>"
        : '<a class="btn btn-quiet" href="https://t.me/share/url?url=' + url + "&text=" + text + '" target="_blank" rel="noopener">Telegram</a>' +
          '<a class="btn btn-quiet" href="https://wa.me/?text=' + text + "%20" + url + '" target="_blank" rel="noopener">WhatsApp</a>' +
          '<button class="btn btn-quiet" type="button" data-share-copy>' + esc(t("reader.copy")) + "</button>");
    }
    if (shareBox) shareBox.addEventListener("click", function (e) {
      if (e.target.closest("[data-share-copy]")) { copyLink(shareStatus); return; }
      if (!e.target.closest("[data-share]")) return;
      navigator.share({ title: shareText(), url: storyUrl() }).catch(function (err) {
        // Closing the sheet is not an error; anything else falls back to copying the link.
        if (!err || err.name !== "AbortError") copyLink(shareStatus);
      });
    });

    // Reaching the end of the story puts its place's stamp in the reader's passport (map.html#passport).
    var stampNote = document.createElement("p");
    stampNote.className = "stamp-got";
    stampNote.hidden = true;
    box.querySelector("[data-text]").insertAdjacentElement("afterend", stampNote);
    var storyEnds = box.querySelectorAll(".story-end, [data-pager]");
    if ("IntersectionObserver" in window) {
      var endSeen = new IntersectionObserver(function (entries) {
        if (!story || !entries.some(function (e) { return e.isIntersecting; })) return;
        var place = placeById(story.place);
        if (!place || !addStamp(place.id)) return;
        stampNote.innerHTML = esc(t("map.stampGot", { place: placeName(place) })) + ' <a href="map.html#passport">' + esc(t("map.openPassport")) + "</a>";
        stampNote.setAttribute("data-key", story.key);
        stampNote.hidden = false;
      });
      storyEnds.forEach(function (el) { endSeen.observe(el); });
    }

    var bar = document.querySelector(".progress span");
    var text = box.querySelector("[data-text]");
    var resume = box.querySelector("[data-resume]");
    var saveTimer = 0, resumeKey = "";
    // "Read" is a story whose end was reached by reading: a jump to the comments right after opening
    // it does not count, coming back to finish the second half does.
    var visit = { key: "", at: 0, from: 0 };
    function startVisit() {
      if (!story || visit.key === story.key) return;
      var r = readingOf(story.key);
      visit = { key: story.key, at: Date.now(), from: r ? r.p : 0 };
    }
    function finished(key, done) {
      return done >= 0.95 && story && story.key === key && visit.key === key &&
        ((visit.from >= 0.5 && visit.from < 0.95) || Date.now() - visit.at >= Math.min(60, story.minutes * 6) * 1000);
    }
    function progress() {
      startVisit();
      var rect = text.getBoundingClientRect();
      var total = rect.height - window.innerHeight * 0.6;
      var done = total > 0 ? (window.innerHeight * 0.4 - rect.top) / total : (rect.top < window.innerHeight ? 1 : 0);
      done = Math.max(0, Math.min(1, done));
      if (bar) bar.style.transform = "scaleX(" + done + ")";
      // how far the reader got: kept for "Continue reading" (never moved back by scrolling up to the title)
      if (story && rect.height > 0 && done > 0.02) {
        var key = story.key;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(function () {
          var old = readingOf(key);
          if (!old || done > old.p || old.p >= 0.95 || Date.now() - old.at > 6e4) saveReading(key, done);
          if (finished(key, done)) markRead(key);
        }, 400);
        if (resume && !resume.hidden && resumeKey === key && done > 0.02) resume.hidden = true;
      }
    }
    function offerResume() {
      if (!resume || !story) return;
      var r = readingOf(story.key);
      resumeKey = story.key;
      resume.hidden = !unfinished(r);
      if (!resume.hidden) resume.querySelector("[data-resume-btn]").textContent = t("shelf.resume", { n: Math.round(r.p * 100) });
    }
    if (resume) resume.addEventListener("click", function (e) {
      if (!e.target.closest("[data-resume-btn]") || !story) return;
      var r = readingOf(story.key);
      if (!r) return;
      var rect = text.getBoundingClientRect();
      var total = rect.height - window.innerHeight * 0.6;
      resume.hidden = true;
      window.scrollTo({ top: window.scrollY + rect.top - window.innerHeight * 0.4 + r.p * total, behavior: "smooth" });
    });
    window.addEventListener("scroll", progress, { passive: true });
    window.addEventListener("resize", progress);

    pick();
    draw();
    applySize();
    offerResume();
    progress();
    document.addEventListener("jojo:lang", function () { draw(); offerResume(); progress(); });
    document.addEventListener("jojo:data", function () {
      var was = story;
      pick();
      draw();
      if (!was && story) { offerResume(); progress(); }
    });
    var toComments = box.querySelector("[data-to-comments]");
    if (toComments) toComments.addEventListener("click", function () {
      document.getElementById("comments").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    window.addEventListener("hashchange", function () {
      pick();
      draw();
      window.scrollTo(0, 0);
      offerResume();
      progress();
    });
  }

  /* Home: the hero search opens the catalog with the query filled in. */
  function initHeroSearch() {
    var form = document.querySelector(".hero-search");
    if (!form) return;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      try { sessionStorage.setItem("jojo-q", form.elements.namedItem("q").value.trim()); } catch (err) { /* storage unavailable */ }
      location.href = "stories.html";
    });
  }

  /* ---------- Newsletter ---------- */

  var SUBSCRIBED_KEY = "jojo-subscribed"; // set when a subscription is confirmed in this browser

  /* The Worker in cloudflare/newsletter-worker.js: subscribe, confirm, leave. Resolves to { status, error }. */
  function newsletterCall(data) {
    return fetch(config.newsletter, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (json) {
          return { ok: r.ok && json.ok === true, error: json.error || "", lang: json.lang };
        });
      });
  }

  /* The App Check token that tells the Worker a reader is asking, not a script. community.js,
     which loads later, provides it; it can take a few seconds. */
  function botCheck() {
    return new Promise(function (resolve, reject) {
      if (window.JOJO_SITE.botCheck) { resolve(window.JOJO_SITE.botCheck()); return; }
      var timer = setTimeout(reject, 12000);
      document.addEventListener("jojo:botcheck", function () {
        clearTimeout(timer);
        resolve(window.JOJO_SITE.botCheck());
      }, { once: true });
    });
  }

  function initSubscribe() {
    // Until the newsletter works, it is not offered at all rather than refusing after the email is typed.
    if (!newsletterReady()) {
      document.querySelectorAll("[data-subscribe], [data-subscribe-link]").forEach(function (el) { el.remove(); });
      return;
    }
    initNewsletterLinks();
    // Already a subscriber: no form after every story. The home page and newsletter.html keep theirs.
    if (recall(SUBSCRIBED_KEY)) document.querySelectorAll("[data-story-subscribe]").forEach(function (el) { el.remove(); });
    var form = document.querySelector("#subscribe-form");
    if (!form) return;
    var status = form.querySelector(".form-status");
    var button = form.querySelector("button[type=submit]");

    function show(key, kind) {
      status.textContent = t(key);
      status.setAttribute("data-msg", key);
      status.className = "form-status" + (kind ? " is-" + kind : "");
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      button.disabled = true;
      show("subscribe.sending");
      botCheck()
        .then(function (check) {
          return newsletterCall({
            action: "subscribe",
            email: form.elements.namedItem("email").value.trim(),
            website: form.querySelector(".hp-field input").value, // only bots fill it in
            lang: currentLang,
            check: check
          });
        }, function () { return { ok: false, error: "bot" }; })
        .then(function (res) {
          if (res.ok) { form.reset(); show("subscribe.success", "success"); }
          else show(res.error === "email" ? "err.email" : res.error === "bot" ? "subscribe.bot" : "subscribe.error", "error");
        })
        .catch(function () { show("subscribe.error", "error"); })
        .then(function () { button.disabled = false; });
    });

    // Re-translate a visible status message when the language changes.
    document.addEventListener("jojo:lang", function () {
      var key = status.getAttribute("data-msg");
      if (key) status.textContent = t(key);
    });
  }

  /* newsletter.html opened from a letter: ?confirm=<token> finishes the subscription at once,
     ?leave=<token> asks first, because mail programs open links to check them. */
  function initNewsletterLinks() {
    var box = document.querySelector("[data-newsletter-link]");
    if (!box) return;
    var query = new URLSearchParams(location.search);
    var action = query.get("confirm") ? "confirm" : query.get("leave") ? "leave" : "";
    if (!action) return;
    var token = query.get(action);
    // The token carries the address: out of the address bar and the history.
    query.delete("confirm");
    query.delete("leave");
    history.replaceState(null, "", location.pathname + (String(query) ? "?" + query : ""));

    var again = box.querySelector("[data-newsletter-again]");
    function state(name) {
      box.hidden = false;
      document.querySelectorAll("[data-newsletter-form]").forEach(function (el) { el.hidden = name !== "expired" && name !== "left"; });
      box.querySelectorAll("[data-newsletter-state]").forEach(function (el) {
        el.hidden = el.getAttribute("data-newsletter-state").split(" ").indexOf(name) < 0;
      });
    }
    function run() {
      again.disabled = true;
      state("working");
      newsletterCall({ action: action, token: token })
        .then(function (res) {
          if (res.ok) store(SUBSCRIBED_KEY, action === "confirm" ? "1" : "");
          state(res.ok ? (action === "confirm" ? "confirmed" : "left") : res.error === "link" ? "expired" : "failed");
        }, function () { state("failed"); })
        .then(function () { again.disabled = false; });
    }
    again.addEventListener("click", run);
    box.querySelector("[data-newsletter-leave]").addEventListener("click", run);
    if (action === "confirm") run(); else state("ask");
  }

  /* ---------- Shared with community.js ---------- */

  /* ---------- Interest clubs ---------- */
  // Each club has its own comment thread "club-<id>" (the list is repeated in firestore.rules).
  // Names, descriptions and topics are in translations-<lang>.js: club.<id>.name, .text, .t1–.t3.
  // genre: the cover and the stories shown on the club page (null: no stories block);
  // ai: the club page shows stories written with AI instead.
  var CLUBS = [
    { id: "epic", genre: "epic", art: "epic", seed: 11 },
    { id: "fairy", genre: "fairy", art: "fairy", seed: 12 },
    { id: "dark", genre: "dark", art: "dark", seed: 13 },
    { id: "myth", genre: "myth", art: "myth", seed: 14 },
    { id: "writers", genre: null, art: "fairy", seed: 17 },
    { id: "ai", genre: null, ai: true, art: "dark", seed: 18 }
  ];

  function clubCardHTML(club) {
    return '<a class="card club-card" href="club.html#club-' + club.id + '">' +
      '<div class="card-art">' + (ART ? ART.cover(club.art, club.seed, 400, 220) : "") + "</div>" +
      '<div class="card-body">' + (club.genre ? '<span class="card-tags"><span class="genre g-' + club.genre + '">' + esc(t("genre." + club.genre)) + "</span></span>" : "") +
      (club.ai ? '<span class="card-tags">' + aiBadge(club) + "</span>" : "") +
      "<h3>" + esc(t("club." + club.id + ".name")) + "</h3><p>" + esc(t("club." + club.id + ".text")) + "</p>" +
      '<div class="meta"><span class="club-go">' + esc(t("club.open")) + "</span></div></div></a>";
  }

  function initClubs() {
    var box = document.querySelector("[data-clubs]");
    if (!box) return;
    function draw() { box.innerHTML = CLUBS.map(clubCardHTML).join(""); }
    document.addEventListener("jojo:lang", draw);
    draw();
  }

  /* club.html#club-<id>: the club (its topics and stories);
     club.html#topic-<id>: one topic of a club, drawn by topics.js (community.js loads it),
     which tells which club it belongs to through JOJO_SITE.setTopicClub. */
  var topicClub = { topic: "", club: "" };
  function initClub() {
    var box = document.querySelector("[data-club]");
    if (!box) return;
    var notFound = document.querySelector("[data-not-found]");
    var cover = document.querySelector("[data-cover]");
    var coverKey = "";

    function clubById(id) { return CLUBS.filter(function (c) { return c.id === id; })[0] || null; }
    function topicId() { var m = location.hash.match(/^#topic-([A-Za-z0-9]{20})$/); return m ? m[1] : ""; }
    function current() {
      var m = location.hash.match(/^#club-([a-z]+)$/);
      if (m) return clubById(m[1]);
      var tid = topicId();
      return tid && topicClub.topic === tid ? clubById(topicClub.club) : null;
    }
    function setThread(key) {
      // community.js shows the comments of the thread named here
      var thread = document.querySelector("#thread");
      if (thread && thread.getAttribute("data-thread") !== key) {
        thread.setAttribute("data-thread", key);
        document.dispatchEvent(new CustomEvent("jojo:thread"));
      }
    }
    function drawCover(club) {
      if (cover && ART && coverKey !== club.id) {
        coverKey = club.id;
        cover.innerHTML = ART.cover(club.art, club.seed, 1200, 360);
      }
    }
    function draw() {
      var tid = topicId();
      var club = current();
      box.classList.toggle("is-topic", !!tid);
      if (tid) {
        // the topic shows at once; its club (cover, back link) once topics.js has read it
        box.hidden = false;
        notFound.hidden = true;
        if (cover) cover.hidden = !club;
        if (club) drawCover(club);
        var back = box.querySelector("[data-topic-back]");
        if (back) {
          back.setAttribute("href", club ? "club.html#club-" + club.id : "clubs.html");
          back.textContent = club ? t("club." + club.id + ".name") : t("club.back");
        }
        setThread("topic-" + tid);
        return;
      }
      box.hidden = !club;
      notFound.hidden = !!club;
      if (cover) cover.hidden = !club;
      if (!club) { document.title = t("club.notFoundTitle") + " — JoJo ING"; return; }
      var name = t("club." + club.id + ".name");
      document.title = name + " — JoJo ING";
      drawCover(club);
      box.querySelector("[data-club-name]").textContent = name;
      box.querySelector("[data-club-text]").textContent = t("club." + club.id + ".text");
      box.querySelector("[data-club-topics]").innerHTML = ["t1", "t2", "t3"].map(function (k) {
        return "<li>" + esc(t("club." + club.id + "." + k)) + "</li>";
      }).join("");
      var storiesBox = box.querySelector("[data-club-stories-box]");
      var fits = club.genre ? function (s) { return s.genre === club.genre; } : club.ai ? function (s) { return s.ai; } : null;
      var picked = fits ? STORIES.filter(fits).sort(function (a, b) { return b.likes - a.likes; }).slice(0, 3) : [];
      storiesBox.hidden = picked.length === 0;
      box.querySelector("[data-club-stories]").innerHTML = picked.map(cardHTML).join("");
      var more = box.querySelector("[data-club-more]");
      if (fits) {
        more.setAttribute("href", club.ai ? "stories.html#ai" : "stories.html#genre-" + club.genre);
        more.textContent = t(club.ai ? "ai.allStories" : "club.moreStories");
      }
      setThread(""); // only topics have a talk
      document.dispatchEvent(new CustomEvent("jojo:club", { detail: club.id }));
    }
    window.addEventListener("hashchange", draw);
    document.addEventListener("jojo:lang", draw);
    document.addEventListener("jojo:data", draw);
    document.addEventListener("jojo:topic-club", draw);
    draw();
  }

  /* ---------- The world map: places, stamps, the map page ---------- */

  var STAMPS_KEY = "jojo-stamps", MAP_SEEN_KEY = "jojo-map-seen";
  function placeName(place) { return (place[currentLang] || place.ru).name; }
  function placeText(place) { return (place[currentLang] || place.ru).text; }
  function regionName(id) { var r = WORLD.regions[id]; return r[currentLang] || r.ru; }
  function placeGenre(place) { return WORLD.regions[place.region].genre; }
  function placeTag(story) {
    var place = placeById(story.place);
    return place ? '<a class="place-tag" href="map.html#place-' + place.id + '">' + esc(placeName(place)) + "</a>" : "";
  }

  /* The passport: places whose story the reader finished. Kept in this browser;
     community.js keeps a copy in passport/{uid} for a signed-in reader (setStamps). */
  function stamps() {
    var list = [];
    try { list = JSON.parse(recall(STAMPS_KEY) || "[]"); } catch (e) { /* broken value */ }
    return Array.isArray(list) ? list.filter(function (id) { return !!placeById(id); }) : [];
  }
  function saveStamps(list) {
    store(STAMPS_KEY, JSON.stringify(list));
    document.dispatchEvent(new CustomEvent("jojo:stamps", { detail: list.slice() }));
  }
  function rawStamps() {
    var list = [];
    try { list = JSON.parse(recall(STAMPS_KEY) || "[]"); } catch (e) { /* broken value */ }
    return Array.isArray(list) ? list.filter(function (id) { return PLACE_ID.test(id); }) : [];
  }
  function addStamp(id) {
    // the raw list: a place not loaded yet (or hidden) keeps its stamp
    var list = rawStamps();
    if (list.indexOf(id) >= 0) return false;
    list.push(id);
    saveStamps(list);
    return true;
  }

  /* write.html: the "place on the map" list, in the page's language. */
  function initPlaceSelect() {
    var select = document.querySelector("select[data-place-select]");
    if (!select || !WORLD) return;
    function draw() {
      var value = select.value;
      select.innerHTML = '<option value="">' + esc(t("add.placeNone")) + "</option>" +
        Object.keys(WORLD.regions).map(function (r) {
          return '<optgroup label="' + esc(regionName(r)) + '">' + PLACES.filter(function (p) { return p.region === r; }).map(function (p) {
            return '<option value="' + p.id + '">' + esc(placeName(p)) + "</option>";
          }).join("") + "</optgroup>";
        }).join("");
      select.value = value;
    }
    draw();
    document.addEventListener("jojo:lang", draw);
    document.addEventListener("jojo:world", draw);
  }

  /* The map drawing: sea, one continent with its regions, islands, the castle in the middle
     and fog over the unexplored east. Pins and labels are drawn on top by initMap. */
  function mapScenery() {
    var trees = "", mounts = "", reeds = "", i;
    for (i = 0; i < 46; i++) trees += '<use href="#m-tree" x="' + (120 + (i * 53) % 200 + ((i * 7) % 3) * 12) + '" y="' + (150 + (i * 37) % 170) + '" width="' + (16 + i % 3 * 4) + '" height="' + (21 + i % 3 * 5) + '"/>';
    [[380, 92], [420, 106], [520, 96], [610, 118], [650, 140], [480, 100]].forEach(function (m, k) {
      mounts += '<use href="#m-mount" x="' + m[0] + '" y="' + m[1] + '" width="' + (54 + k % 2 * 14) + '" height="' + (36 + k % 2 * 10) + '"/>';
    });
    for (i = 0; i < 22; i++) reeds += '<use href="#m-reed" x="' + (280 + (i * 41) % 140) + '" y="' + (450 + (i * 23) % 60) + '" width="16" height="14"/>';
    var label = function (region, x, y) { return '<text class="map-region" x="' + x + '" y="' + y + '">' + esc(regionName(region)) + "</text>"; };
    return '<defs>' +
      '<pattern id="m-waves" width="46" height="18" patternUnits="userSpaceOnUse"><path d="M2 12q9-7 18 0t18 0" fill="none" class="m-wave"/></pattern>' +
      '<symbol id="m-tree" viewBox="0 0 20 26"><path d="M10 0 20 18H0Z" class="m-tree"/><path d="M10 0 20 18h-10Z" class="m-tree2"/><rect x="8.5" y="18" width="3" height="7" class="m-tree2"/></symbol>' +
      '<symbol id="m-mount" viewBox="0 0 60 40"><path d="M0 40 28 0 60 40Z" class="m-mount"/><path d="M28 0 36 12 31 10 26 16 21 10Z" class="m-snow"/><path d="M28 0 60 40H40Z" class="m-coast" opacity=".35"/></symbol>' +
      '<symbol id="m-reed" viewBox="0 0 16 14"><path d="M2 14q2-8 0-13M7 14q0-9 3-14M12 14q-1-6 3-10" fill="none" class="m-reed"/></symbol>' +
      '<filter id="m-soft"><feGaussianBlur stdDeviation="14"/></filter></defs>' +
      '<rect width="1000" height="660" class="m-sea"/><rect width="1000" height="660" fill="url(#m-waves)"/>' +
      '<path d="M90 190Q120 110 230 96Q330 60 430 92Q520 70 610 104Q700 96 760 150Q820 196 800 270Q830 330 770 380Q740 450 650 470Q600 540 500 548Q410 590 330 540Q250 560 190 500Q110 470 104 390Q60 320 90 190Z" class="m-land m-edge"/>' +
      '<path d="M104 390Q60 320 90 190Q140 300 240 330Q300 420 330 540Q250 560 190 500Q110 470 104 390Z" class="m-land2"/>' +
      '<path d="M820 470Q860 430 910 450Q950 480 925 520Q890 560 840 540Q800 510 820 470Z" class="m-land m-edge"/>' +
      '<path d="M700 560Q730 530 770 548Q790 580 760 600Q720 612 700 590Z" class="m-land m-edge"/>' +
      '<path d="M470 96Q480 170 455 230Q440 300 500 340Q560 380 560 470Q580 520 600 540" class="m-river"/>' +
      "<g>" + trees + "</g><g>" + mounts + "</g><g>" + reeds + "</g>" +
      '<g transform="translate(470 272)" aria-hidden="true"><path d="M-30 30V-4h10v-10h8v10h24v-10h8v10h10v34Z" class="m-coast"/><path d="M-8 30V-30l8-14 8 14v60Z" class="m-mount"/><path d="M-4 30v-14a4 4 0 0 1 8 0v14Z" class="m-sea"/><path d="M0-44v-14l12 5-12 4" class="m-flag"/></g>' +
      label("forest", 122, 140) + label("north", 470, 74) + label("marsh", 116, 405) + label("middle", 420, 425) + label("isles", 790, 612);
  }

  function initMap() {
    var box = document.querySelector("[data-map]");
    if (!box || !WORLD) return;
    var frame = box.querySelector("[data-map-frame]"), card = box.querySelector("[data-map-card]");
    var chips = box.querySelector("[data-map-chips]"), since = box.querySelector("[data-map-since]");
    var stampsBox = document.querySelector("[data-map-stamps]"), badgesBox = document.querySelector("[data-map-badges]");
    var passNote = document.querySelector("[data-map-pass-note]");
    var filter = "all", selected = "castle";
    var tools = box.querySelector("[data-map-tools]");
    // "New" means added since this browser last opened the map; the first visit shows nothing new.
    var seenBefore = +recall(MAP_SEEN_KEY) || 0;
    store(MAP_SEEN_KEY, String(Date.now()));

    function storyTime(st) { return st.tale ? st.time || 0 : localDate(st.date).getTime(); }
    function storiesAt(id) {
      return STORIES.filter(function (st) { return st.place === id; }).sort(newestFirst);
    }
    function isNew(st) { return seenBefore > 0 && storyTime(st) > seenBefore; }

    function pinHTML(p) {
      var genre = placeGenre(p), n = storiesAt(p.id).filter(isNew).length, right = p.x > 760;
      var off = filter !== "all" && genre !== filter;
      return '<g class="map-pin' + (p.id === selected ? " sel" : "") + (off ? " off" : "") + (storiesAt(p.id).length ? "" : " empty") +
        (p.hidden ? " hid" : "") + (p.draft ? " draft" : "") +
        '" data-place="' + p.id + '" style="--c:var(--' + (genre ? "g-" + genre : "glow") + ')" tabindex="0" role="button" aria-label="' +
        esc(placeName(p) + (n ? " — " + t("map.newHere", { n: n }) : "")) + '">' +
        '<circle class="halo" cx="' + p.x + '" cy="' + p.y + '" r="14"/><circle class="dot" cx="' + p.x + '" cy="' + p.y + '" r="9"/>' +
        (n ? '<circle class="new" cx="' + (p.x + 10) + '" cy="' + (p.y - 12) + '" r="9"/><text class="new-n" x="' + (p.x + 10) + '" y="' + (p.y - 8) + '" text-anchor="middle">' + n + "</text>" : "") +
        '<text class="name" x="' + (right ? p.x - 16 : p.x + 16) + '" y="' + (p.y + 5) + '" text-anchor="' + (right ? "end" : "start") + '">' + esc(placeName(p)) + "</text></g>";
    }
    function drawMap() {
      frame.innerHTML = '<svg viewBox="0 0 1000 660" role="group" dir="ltr" aria-label="' + esc(t("map.title")) + '">' + mapScenery() +
        '<g class="map-fog" data-place="fog" tabindex="0" role="button" aria-label="' + esc(t("map.fog")) + '"><g filter="url(#m-soft)">' +
        '<ellipse cx="740" cy="250" rx="150" ry="170"/><ellipse cx="660" cy="150" rx="110" ry="80"/></g>' +
        '<text class="map-region" x="740" y="250" text-anchor="middle">' + esc(t("map.fog")) + '</text><text class="fog-note" x="740" y="276" text-anchor="middle">' + esc(t("map.fogSoon")) + "</text></g>" +
        '<g class="map-pin castle' + (selected === "castle" ? " sel" : "") + '" data-place="castle" style="--c:var(--glow)" tabindex="0" role="button" aria-label="' + esc(t("map.castle")) + '">' +
        '<circle class="halo" cx="470" cy="305" r="14"/><circle class="dot" cx="470" cy="305" r="7"/><text class="name" x="486" y="322">' + esc(t("map.castle")) + "</text></g>" +
        shownPins().map(pinHTML).join("") + "</svg>";
    }
    function taleItem(st) {
      return '<li><a href="' + storyHref(st) + '"' + langAttrs(st) + ">" + esc(field(st, "title")) + "</a>" +
        '<span class="by"' + langAttrs(st) + ">" + esc(field(st, "author")) + "</span>" +
        (st.tale ? ' <span class="map-tag">' + esc(t("map.readerStory")) + "</span>" : "") +
        (isNew(st) ? ' <span class="map-tag new">' + esc(t("map.new")) + "</span>" : "") + "</li>";
    }
    function drawCard() {
      var mine = stamps();
      if (editing && draft) { card.innerHTML = editorHTML(); return; }
      if (selected === "fog") {
        card.innerHTML = '<span class="map-kind" style="--c:var(--success)"><i></i>' + esc(t("map.fogKind")) + "</span><h2>" + esc(t("map.fog")) + "</h2><p>" + esc(t("map.fogText")) + "</p>";
        return;
      }
      var place = placeById(selected);
      if (!place) {
        var onMap = STORIES.filter(function (st) { return placeById(st.place); });
        var open = PLACES.filter(function (p) { return storiesAt(p.id).length; }).length;
        card.innerHTML = '<span class="map-kind" style="--c:var(--glow)"><i></i>' + esc(t("map.capital")) + "</span><h2>" + esc(t("map.castle")) + "</h2><p>" + esc(t("map.castleText")) + "</p>" +
          '<div class="map-stats"><div><b>' + open + "</b>" + esc(t("map.statPlaces")) + "</div><div><b>" + onMap.length + "</b>" + esc(t("map.statStories")) + "</div><div><b>" + mine.length + "</b>" + esc(t("map.statStamps")) + "</div></div>" +
          '<a class="btn btn-primary" href="write.html">' + esc(t("map.write")) + "</a>";
        return;
      }
      var genre = placeGenre(place), list = storiesAt(place.id);
      card.innerHTML = '<span class="map-kind" style="--c:var(--' + (genre ? "g-" + genre : "glow") + ')"><i></i>' + esc(regionName(place.region)) + "</span>" +
        "<h2>" + esc(placeName(place)) + "</h2><p>" + esc(placeText(place)) + "</p>" +
        '<p class="map-stamp' + (mine.indexOf(place.id) >= 0 ? " got" : "") + '">' + esc(t(mine.indexOf(place.id) >= 0 ? "map.stampHave" : list.length ? "map.stampHow" : "map.stampEmpty")) + "</p>" +
        (list.length ? '<ul class="map-tales">' + list.map(taleItem).join("") + "</ul>" : '<p class="map-empty">' + esc(t("map.emptyPlace")) + "</p>") +
        '<a class="btn btn-primary" href="write.html?place=' + place.id + '">' + esc(t("map.writeHere")) + "</a>";
    }
    /* ---------- Editing the map (the team only) ----------
       "Edit the map" shows hidden places too; a click on an empty spot starts a new place
       there, a click on a pin opens its form. Saving goes through community.js
       (JOJO_SITE.saveWorld), one place at a time; the rules check the rest. */
    var editing = false, draft = null, moving = false, editError = "", editBusy = false;
    var LANGS = ["ru", "en", "he", "uk"];
    function shownPins() {
      var list = editing ? ALL_PLACES.slice() : PLACES.slice();
      if (editing && draft) {
        list = list.filter(function (p) { return p.id !== draft.id; });
        list.push(Object.assign({}, draft, { draft: true }));
      }
      return list;
    }
    function drawTools() {
      if (!tools) return;
      tools.hidden = !(viewer.admin && saveWorld);
      if (tools.hidden) return;
      tools.innerHTML = '<button class="btn ' + (editing ? "btn-primary" : "btn-quiet") + ' btn-sm" type="button" data-map-edit aria-pressed="' + editing + '">' +
        esc(t(editing ? "map.editDone" : "map.edit")) + "</button>" +
        (editing ? '<span class="map-edit-hint">' + esc(t(moving ? "map.editMoveHint" : "map.editHint")) + "</span>" : "");
    }
    function newId() {
      var abc = "abcdefghijklmnopqrstuvwxyz", id;
      do { id = "p"; for (var i = 0; i < 9; i++) id += abc[Math.floor(Math.random() * 26)]; } while (anyPlace(id));
      return id;
    }
    function startDraft(place, x, y) {
      editError = "";
      moving = false;
      draft = place ? JSON.parse(JSON.stringify(place)) : {
        id: newId(), isNew: true, region: nearestRegion(x, y), x: x, y: y, hidden: false,
        ru: { name: "", text: "" }, en: { name: "", text: "" }, he: { name: "", text: "" }, uk: { name: "", text: "" }
      };
      delete draft.draft;
      selected = draft.id;
      drawTools(); drawMap(); drawCard();
      var first = card.querySelector("input, select");
      if (first) first.focus();
    }
    // a new place takes the region of the nearest place
    function nearestRegion(x, y) {
      var best = null, d = Infinity;
      ALL_PLACES.forEach(function (p) { var k = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y); if (k < d) { d = k; best = p; } });
      return best ? best.region : "middle";
    }
    function svgPoint(e) {
      var svg = frame.querySelector("svg");
      if (!svg || !svg.getScreenCTM()) return null;
      var pt = svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      var p = pt.matrixTransform(svg.getScreenCTM().inverse());
      return { x: Math.round(Math.min(980, Math.max(20, p.x))), y: Math.round(Math.min(640, Math.max(20, p.y))) };
    }
    function editorHTML() {
      var d = draft, used = storiesAt(d.id).length, classic = Object.keys(WORLD.classics).some(function (k) { return WORLD.classics[k] === d.id; });
      var langField = function (lang) {
        var dir = lang === "he" ? ' dir="rtl"' : "";
        return '<fieldset class="map-ed-lang"><legend>' + esc(t("map.edLang." + lang)) + "</legend>" +
          '<label>' + esc(t("map.edName")) + '<input name="name-' + lang + '" maxlength="40" value="' + esc(d[lang].name) + '"' + dir + (lang === "ru" ? " required" : "") + "></label>" +
          '<label>' + esc(t("map.edText")) + '<textarea name="text-' + lang + '" rows="2" maxlength="300"' + dir + ">" + esc(d[lang].text) + "</textarea></label></fieldset>";
      };
      var canDelete = !d.isNew && viewer.owner && !used && !classic;
      return '<form class="map-editor" data-map-form novalidate><h2>' + esc(t(d.isNew ? "map.edNew" : "map.edEdit")) + "</h2>" +
        '<label>' + esc(t("map.edRegion")) + '<select name="region">' + Object.keys(WORLD.regions).map(function (r) {
          return '<option value="' + r + '"' + (r === d.region ? " selected" : "") + ">" + esc(regionName(r)) + "</option>";
        }).join("") + "</select></label>" +
        LANGS.map(langField).join("") +
        '<p class="map-ed-where">' + esc(t("map.edWhere", { x: d.x, y: d.y })) + ' <button class="link-btn" type="button" data-map-move>' + esc(t(moving ? "map.edMoving" : "map.edMove")) + "</button></p>" +
        (d.isNew ? "" : '<label class="check"><input type="checkbox" name="hidden"' + (d.hidden ? " checked" : "") + "> <span>" + esc(t("map.edHidden")) + "</span></label>") +
        (used ? '<p class="map-ed-note">' + esc(t("map.edUsed", { n: used })) + "</p>" : "") +
        (editError ? '<p class="form-error" role="alert">' + esc(editError) + "</p>" : "") +
        '<div class="map-ed-actions"><button class="btn btn-primary btn-sm" type="submit"' + (editBusy ? " disabled" : "") + ">" + esc(t("map.edSave")) + "</button>" +
        '<button class="btn btn-quiet btn-sm" type="button" data-map-cancel>' + esc(t("auth.cancel")) + "</button>" +
        (canDelete ? '<button class="btn btn-danger btn-sm" type="button" data-map-delete>' + esc(t("map.edDelete")) + "</button>" : "") + "</div>" +
        (!d.isNew && !canDelete ? '<p class="map-ed-note">' + esc(t(!viewer.owner ? "map.edOwnerDeletes" : "map.edCantDelete")) + "</p>" : "") +
        "</form>";
    }
    // keeps what was typed when the form is drawn again
    function readForm() {
      var form = card.querySelector("[data-map-form]");
      if (!form || !draft) return;
      draft.region = form.elements.region.value;
      LANGS.forEach(function (l) {
        draft[l] = { name: form.elements["name-" + l].value.replace(/\s+/g, " ").trim(), text: form.elements["text-" + l].value.replace(/\s+/g, " ").trim() };
      });
      if (form.elements.hidden) draft.hidden = form.elements.hidden.checked;
    }
    function finishEdit(id) {
      draft = null; moving = false; editError = ""; editBusy = false;
      selected = id && anyPlace(id) ? id : "castle";
      drawTools(); drawMap(); drawCard();
    }
    function save(remove) {
      readForm();
      var d = draft;
      if (!remove && d.ru.name.length < 2) { editError = t("map.edNeedName"); drawCard(); return; }
      var entry = remove ? null : { region: d.region, x: d.x, y: d.y, hidden: !!d.hidden,
        ru: d.ru, en: d.en, he: d.he, uk: d.uk };
      editBusy = true; editError = ""; drawCard();
      saveWorld(d.id, entry, worldMap()).then(function () {
        finishEdit(remove ? null : d.id);
      }, function (e) {
        editBusy = false;
        editError = (e && e.message) || t("map.edFail");
        drawCard();
      });
    }
    if (tools) {
      tools.addEventListener("click", function (e) {
        if (!e.target.closest("[data-map-edit]")) return;
        editing = !editing;
        if (!editing) { draft = null; moving = false; }
        drawTools(); drawMap(); drawCard();
      });
    }
    card.addEventListener("click", function (e) {
      if (!draft) return;
      if (e.target.closest("[data-map-cancel]")) { finishEdit(draft.isNew ? null : draft.id); return; }
      if (e.target.closest("[data-map-move]")) { readForm(); moving = !moving; drawTools(); drawCard(); return; }
      if (e.target.closest("[data-map-delete]")) {
        readForm();
        if (window.confirm(t("map.edDeleteAsk", { name: draft.ru.name }))) save(true);
      }
    });
    // the error goes as soon as the form is changed
    card.addEventListener("input", function (e) {
      var err = e.target.closest("[data-map-form]") && card.querySelector("[data-map-form] .form-error");
      if (err) { editError = ""; err.remove(); }
    });
    card.addEventListener("submit", function (e) {
      if (!e.target.closest("[data-map-form]")) return;
      e.preventDefault();
      if (!editBusy) save(false);
    });

    function drawChips() {
      chips.innerHTML = ["all"].concat(GENRES).map(function (g) {
        return '<button class="map-chip" type="button" data-filter="' + g + '" aria-pressed="' + (filter === g) + '" style="--c:var(--' + (g === "all" ? "glow" : "g-" + g) + ')"><i></i>' +
          esc(g === "all" ? t("map.allPlaces") : t("genre." + g)) + "</button>";
      }).join("");
    }
    function drawSince() {
      var n = STORIES.filter(function (st) { return placeById(st.place) && isNew(st); }).length;
      since.hidden = !n;
      since.textContent = n ? t("map.since", { n: n }) : "";
    }
    function drawPassport() {
      var mine = stamps();
      if (passNote) passNote.textContent = t(viewer.uid ? "map.passSaved" : "map.passLocal");
      stampsBox.innerHTML = PLACES.map(function (p) {
        var got = mine.indexOf(p.id) >= 0, genre = placeGenre(p), any = storiesAt(p.id).length > 0;
        return '<a class="map-st' + (got ? " got" : "") + '" href="#place-' + p.id + '" style="--c:var(--' + (genre ? "g-" + genre : "glow") + ')"><span>' + esc(placeName(p)) + "</span>" +
          esc(t(got ? "map.stGot" : any ? "map.stNot" : "map.stEmpty")) + "</a>";
      }).join("");
      badgesBox.innerHTML = Object.keys(WORLD.regions).map(function (r) {
        var withStories = PLACES.filter(function (p) { return p.region === r && storiesAt(p.id).length; });
        var got = withStories.filter(function (p) { return mine.indexOf(p.id) >= 0; }).length, total = withStories.length;
        var genre = WORLD.regions[r].genre, done = total > 0 && got === total;
        return '<div class="map-badge' + (done ? " done" : "") + '" style="--c:var(--' + (genre ? "g-" + genre : "glow") + ");--w:" + (total ? Math.round(got / total * 100) : 0) + '%"><i></i>' +
          esc(regionName(r)) + ": " + esc(total ? t("map.badgeOf", { got: got, total: total }) : t("map.stEmpty")) + (done ? " · " + esc(t("map.badgeDone")) : "") + "</div>";
      }).join("");
    }
    function draw() {
      document.title = t("map.pageTitle");
      if (editing && !(viewer.admin && saveWorld)) { editing = false; draft = null; }
      readForm();
      drawTools(); drawChips(); drawMap(); drawCard(); drawSince(); drawPassport();
    }
    function fromHash() {
      var m = location.hash.match(/^#place-([a-z]+)$/);
      if (m && placeById(m[1])) { selected = m[1]; return true; }
      return false;
    }
    function choose(id, focus) {
      selected = id;
      if (placeById(id)) history.replaceState(null, "", location.pathname + location.search + "#place-" + id);
      drawMap(); drawCard();
      if (focus) { var pin = frame.querySelector('[data-place="' + id + '"]'); if (pin) pin.focus(); }
      if (window.matchMedia("(max-width: 900px)").matches) card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    frame.addEventListener("click", function (e) {
      var pin = e.target.closest("[data-place]");
      if (editing) {
        var at = svgPoint(e);
        if (draft && moving && at) { readForm(); draft.x = at.x; draft.y = at.y; moving = false; drawTools(); drawMap(); drawCard(); return; }
        var id = pin && pin.getAttribute("data-place");
        if (id && draft && id === draft.id) return;
        if (id && anyPlace(id)) { readForm(); startDraft(anyPlace(id)); return; }
        if (!pin && at) { readForm(); startDraft(null, at.x, at.y); return; }
      }
      if (pin) choose(pin.getAttribute("data-place"), false);
    });
    frame.addEventListener("keydown", function (e) {
      var pin = e.target.closest("[data-place]");
      if (pin && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); choose(pin.getAttribute("data-place"), true); }
    });
    chips.addEventListener("click", function (e) {
      var b = e.target.closest("[data-filter]");
      if (!b) return;
      filter = b.getAttribute("data-filter");
      drawChips(); drawMap();
    });
    window.addEventListener("hashchange", function () { if (fromHash()) { drawMap(); drawCard(); } });
    fromHash();
    draw();
    document.addEventListener("jojo:lang", draw);
    document.addEventListener("jojo:data", draw);
    document.addEventListener("jojo:stamps", function () { drawCard(); drawPassport(); });
    document.addEventListener("jojo:world", draw);
  }

  /* world/places (Firestore) → the places: anything malformed is left out. */
  function cleanText(v, max) { return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : ""; }
  function placeFromData(id, d) {
    if (!PLACE_ID.test(id) || !d || typeof d !== "object" || !WORLD.regions[d.region]) return null;
    var x = +d.x, y = +d.y;
    if (!isFinite(x) || !isFinite(y)) return null;
    var p = { id: id, region: d.region, x: Math.min(980, Math.max(20, x)), y: Math.min(640, Math.max(20, y)), hidden: d.hidden === true };
    ["ru", "en", "he", "uk"].forEach(function (l) {
      var src = d[l] || {};
      p[l] = { name: cleanText(src.name, 40), text: cleanText(src.text, 300) };
    });
    if (!p.ru.name) return null;
    // Places saved before Ukrainian was added have no "uk": a built-in place whose Russian
    // is unchanged keeps the Ukrainian from js/world.js.
    var builtIn = BUILT_IN.filter(function (b) { return b.id === id; })[0];
    if (!p.uk.name && builtIn && builtIn.uk && builtIn.ru.name === p.ru.name) p.uk = { name: builtIn.uk.name, text: p.uk.text || (builtIn.ru.text === p.ru.text ? builtIn.uk.text : "") };
    ["en", "he", "uk"].forEach(function (l) { if (!p[l].name) p[l] = { name: p.ru.name, text: p[l].text || p.ru.text }; });
    return p;
  }
  // the order: built-in places as in js/world.js, then new ones by region and name
  function setWorld(map) {
    if (!WORLD) return;
    var list = map ? Object.keys(map).map(function (id) { return placeFromData(id, map[id]); }).filter(Boolean) : BUILT_IN.slice();
    var order = BUILT_IN.map(function (p) { return p.id; }), regions = Object.keys(WORLD.regions);
    list.sort(function (a, b) {
      var ia = order.indexOf(a.id), ib = order.indexOf(b.id);
      if (ia >= 0 || ib >= 0) return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
      return regions.indexOf(a.region) - regions.indexOf(b.region) || a.ru.name.localeCompare(b.ru.name);
    });
    ALL_PLACES = list;
    PLACES = list.filter(function (p) { return !p.hidden; });
    document.dispatchEvent(new CustomEvent("jojo:world"));
  }
  // the places as world/places holds them, for the first save
  function worldMap() {
    var map = {};
    ALL_PLACES.forEach(function (p) {
      map[p.id] = { region: p.region, x: p.x, y: p.y, hidden: !!p.hidden, ru: p.ru, en: p.en, he: p.he, uk: p.uk };
    });
    return map;
  }
  var saveWorld = null; // set by community.js for the team

  /* ---------- Support (support.html) ---------- */
  // Without a Ko-fi page the buttons say "opening soon" and lead nowhere.
  function initSupport() {
    var url = kofiPage(), book = document.querySelector("[data-support-book]");
    if (book) {
      showBook(book, true);
      document.addEventListener("jojo:lang", function () { showBook(book, true); });
    }
    document.querySelectorAll("[data-support-line]").forEach(function (el) { el.hidden = !url; });
    document.querySelectorAll("[data-kofi]").forEach(function (a) {
      if (url) {
        a.href = url + (a.getAttribute("data-kofi") === "monthly" ? "/tiers" : "");
        a.target = "_blank";
        a.rel = "noopener";
        return;
      }
      a.removeAttribute("href");
      a.setAttribute("aria-disabled", "true");
      a.className = "btn btn-quiet";
      a.setAttribute("data-i18n", "support.soon");
      a.textContent = t("support.soon");
    });
  }

  window.JOJO_SITE = {
    /* the story-text markup, shared with the story form's preview (submit.js) */
    storyHTML: storyHTML,
    storyWords: storyWords,
    storyHref: storyHref,
    taleSeed: taleSeed,
    /* Where a comment thread lives: { title, href }, or null while a reader's story is not loaded yet. */
    place: function (thread) {
      var club = /^club-([a-z]+)$/.exec(thread || "");
      if (club) return { title: t("club." + club[1] + ".name"), href: "club.html#" + thread };
      if (/^topic-[A-Za-z0-9]{20}$/.test(thread || "")) return { title: t("topic.inClub"), href: "club.html#" + thread };
      if (thread === "project") return { title: t("home.recentProject"), href: "about.html#discussion" };
      var story = STORIES.filter(function (st) { return st.key === thread; })[0];
      return story ? { title: field(story, "title"), href: storyHref(story) } : null;
    },
    t: t,
    esc: esc,
    /* reader's text with web addresses turned into safe links (comments, topics) */
    linkHTML: linkHTML,
    countLinks: countLinks,
    maxLinks: MAX_LINKS,
    linksAfter: LINKS_AFTER,
    icons: ICONS,
    lang: function () { return currentLang; },
    /* counts: {"story-1": 12, ...}; mine: {"story-1": true, ...} for the signed-in reader */
    setLikes: function (counts, mine) {
      liveLikes = true;
      likeCounts = counts || {};
      myLikes = mine || {};
      STORIES.forEach(function (st) { st.likes = likeCounts[st.key] || 0; });
      document.dispatchEvent(new CustomEvent("jojo:data"));
    },
    /* Disables a story's like buttons while its like is being saved. */
    setLikeBusy: function (key, on) {
      if (on) likeBusy[key] = true; else delete likeBusy[key];
      document.querySelectorAll(".like-btn[data-like-story]").forEach(function (b) {
        if (b.getAttribute("data-like-story") !== key) return;
        b.disabled = !!on;
        if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy");
      });
    },
    /* Published readers' stories (null when they could not be loaded):
       [{ id, lang, genre, title, summary, body, sourceType, sourceNote, origin, uid, authorName, published (ms) }] */
    setTales: function (list) {
      talesReady = true;
      talesFailed = !list;
      STORIES.length = 0;
      SAMPLES.forEach(function (st) { STORIES.push(st); });
      (list || []).filter(wellFormed).forEach(function (d) { STORIES.push(taleStory(d)); });
      STORIES.forEach(function (st) { if (liveLikes) st.likes = likeCounts[st.key] || 0; });
      document.dispatchEvent(new CustomEvent("jojo:data"));
    },
    /* The signed-in reader, for the author's and moderators' tools on the reading page. */
    setViewer: function (uid, admin, reported, owner, mod) {
      reported = reported || {};
      if (viewer.uid === (uid || null) && viewer.admin === !!admin && viewer.owner === !!owner && viewer.mod === !!mod && JSON.stringify(viewer.reported) === JSON.stringify(reported)) return;
      viewer = { uid: uid || null, admin: !!admin, owner: !!owner, mod: !!mod, reported: reported };
      document.dispatchEvent(new CustomEvent("jojo:data"));
    },
    findStory: function (key) {
      return STORIES.filter(function (st) { return st.key === key; })[0] || null;
    },
    storyTitle: function (story) { return field(story, "title"); },
    /* The passport's stamps (place ids) in this browser, and the ones from the reader's
       account merged in by community.js. */
    stamps: stamps,
    placeIds: function () { return ALL_PLACES.map(function (p) { return p.id; }); },
    /* world/places from Firestore (null: not there yet, the built-in list holds) */
    setWorld: setWorld,
    /* community.js: (id, entry or null to remove, the whole current map) → Promise */
    setWorldSaver: function (fn) { saveWorld = fn; document.dispatchEvent(new CustomEvent("jojo:world")); },
    setStamps: function (list) {
      var mine = rawStamps(), more = (list || []).filter(function (id) { return PLACE_ID.test(id) && mine.indexOf(id) < 0; });
      if (more.length) saveStamps(mine.concat(more));
    },
    /* the tags and content warnings a story may have; their line over the text */
    tags: TAGS,
    warns: WARNS,
    warnsHTML: warnsHTML,
    sameName: function (a, b) { return normalize(a) === normalize(b); },
    clubName: function (id) { return t("club." + id + ".name"); },
    /* community.js: bookmarks of a signed-in reader (shelf/{uid}) */
    shelf: {
      list: shelfList,
      merge: function (server) { var both = shelfList().concat((server || []).filter(function (k) { return typeof k === "string"; })); shelfSet(both, true); return shelfList(); },
      setSaver: function (fn) { shelfSaver = fn; }
    },
    clubIds: function () { return CLUBS.map(function (c) { return c.id; }); },
    /* topics.js: the topic on the page belongs to this club (its cover and back link) */
    setTopicClub: function (topic, club) {
      if (topicClub.topic === topic && topicClub.club === club) return;
      topicClub = { topic: topic, club: club };
      document.dispatchEvent(new CustomEvent("jojo:topic-club"));
    },
    /* profile.html: a story's card, and a passport stamp shown on a reader's page */
    cardHTML: cardHTML,
    storiesBy: function (uid) {
      return STORIES.filter(function (st) { return st.tale && st.uid === uid; }).sort(newestFirst);
    },
    stampHTML: function (id) {
      var p = anyPlace(id);
      if (!WORLD || !p || p.hidden) return "";
      var genre = placeGenre(p);
      return '<a class="map-st got" href="map.html#place-' + p.id + '" style="--c:var(--' + (genre ? "g-" + genre : "glow") + ')"><span>' + esc(placeName(p)) + "</span>" +
        esc(t("map.stGot")) + "</a>";
    },
    /* set by community.js: (uid) → the small role mark beside a name */
    roleMark: null
  };

  /* The skip link moves focus itself: with <base href="/"> (404 page) "#main" would point at the home page. */
  function initSkipLink() {
    var link = document.querySelector(".skip-link");
    var main = document.getElementById("main");
    if (!link || !main) return;
    link.addEventListener("click", function (e) {
      e.preventDefault();
      if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
      main.focus();
      main.scrollIntoView();
    });
  }

  /* ---------- Boot ---------- */

  renderHeader();
  renderFooter();
  initSkipLink();
  drawArt();
  captureRussian();
  applyLanguage(LANG.initial);
  if (!dict[LANG.initial]) setLanguage(LANG.initial); // its file did not load: one more try

  document.querySelectorAll(".lang-switch button").forEach(function (b) {
    b.addEventListener("click", function () {
      var lang = b.getAttribute("data-lang");
      var other = pinnedLang() && lang !== currentLang && document.querySelector('link[rel="alternate"][hreflang="' + lang + '"]');
      if (other) {
        store(LANG_KEY, lang);
        var u = new URL(other.href);
        location.href = u.pathname + location.hash; // same site, also when it is served from elsewhere (tests)
        return;
      }
      setLanguage(lang);
    });
  });

  initTheme();
  initMenu();
  initLatest();
  initContinue();
  initHeroSearch();
  initCatalog();
  initReader();
  initClubs();
  initClub();
  initSupport();
  initContest();
  initSubscribe();
  initPlaceSelect();
  initMap();

  // The header is injected and images load after the browser's own jump to
  // #anchor, which leaves it short of the target; jump again once loaded.
  window.addEventListener("load", function () {
    if (!location.hash || /^#(story|tale|genre|club)-/.test(location.hash)) return;
    var target = document.getElementById(location.hash.slice(1));
    if (target && target.nodeName === "DETAILS") target.open = true; // a question of the FAQ
    if (target) target.scrollIntoView({ behavior: "instant" });
  });
})();
