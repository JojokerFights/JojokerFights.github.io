/*
 * Site behaviour: shared header/footer, language and theme switching, mobile
 * menu, illustrations, story cards, catalog search/sort/filter, the reading
 * page, the newsletter form and Giscus comments.
 *
 * Translations: Russian text lives in the HTML itself (and in the header/footer
 * templates below). On load it is captured as the "ru" dictionary, so only
 * English and Hebrew, plus Russian strings that only scripts use, are kept in
 * translations.js. Elements opt in with:
 *   data-i18n="key"        -> textContent
 *   data-i18n-html="key"   -> innerHTML (only for our own strings with links)
 *   data-i18n-attr="attr:key,attr2:key2"
 * Story texts come from stories.js. Whenever the language changes the event
 * "jojo:lang" fires and everything built by script is drawn again.
 */
(function () {
  "use strict";

  var LANGS = ["ru", "en", "he"];
  var LANG_KEY = "jojo-lang", THEME_KEY = "jojo-theme", FONT_KEY = "jojo-font";
  var config = window.JOJO_CONFIG || {};
  var dict = window.JOJO_I18N || {};
  var STORIES = window.JOJO_STORIES || [];
  var ART = window.JOJO_ART || null;
  var ruFromPage = {};
  var currentLang = "ru";
  var root = document.documentElement;

  root.classList.add("js");

  function store(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* private mode */ } }
  function recall(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function esc(v) {
    return String(v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }

  /* ---------- Shared header & footer ---------- */

  var NAV = [
    { href: "index.html", key: "nav.home", text: "Главная", page: "home" },
    { href: "stories.html", key: "nav.stories", text: "Истории", page: "stories" },
    { href: "about.html", key: "nav.about", text: "О проекте", page: "about" },
    { href: "about.html#discussion", key: "nav.discussion", text: "Обсуждение", page: "" }
  ];

  var ICONS = {
    moon: '<svg class="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
    sun: '<svg class="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.3C1 8.4 3 5 6.4 5c2 0 3.5 1.1 4.3 2.6h2.6C14.1 6.1 15.6 5 17.6 5 21 5 23 8.4 21.6 11.7 19.5 16.4 12 21 12 21z"/></svg>'
  };

  function renderHeader() {
    var slot = document.querySelector("[data-site-header]");
    if (!slot) return;
    var page = document.body.getAttribute("data-page");
    var links = NAV.map(function (item) {
      var current = item.page && item.page === page ? ' aria-current="page"' : "";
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
      "</div>" +
      '<button class="icon-btn theme-toggle" type="button" data-i18n-attr="aria-label:a11y.theme,title:a11y.theme" aria-label="Сменить тему" title="Сменить тему">' + ICONS.moon + ICONS.sun + "</button>" +
      '<button class="icon-btn menu-toggle" type="button" aria-expanded="false" aria-controls="site-nav" data-i18n-attr="aria-label:a11y.menu" aria-label="Меню">' + ICONS.menu + "</button>" +
      "</div></header>";
  }

  function renderFooter() {
    var slot = document.querySelector("[data-site-footer]");
    if (!slot) return;
    slot.outerHTML =
      '<footer class="site-footer"><div class="strip" data-art="footer"></div><div class="footer-main"><div class="wrap">' +
      '<p>© ' + new Date().getFullYear() + ' <span dir="ltr">JoJo ING</span> — <span data-i18n="footer.tagline">Фэнтези-форум историй и легенд</span></p>' +
      "<ul>" +
      '<li><a href="stories.html" data-i18n="nav.stories">Истории</a></li>' +
      '<li><a href="about.html" data-i18n="nav.about">О проекте</a></li>' +
      '<li><a href="rules.html" data-i18n="footer.rules">Правила сообщества</a></li>' +
      '<li><a href="privacy.html" data-i18n="footer.privacy">Конфиденциальность</a></li>' +
      '<li><a href="index.html#subscribe" data-i18n="footer.subscribe">Подписка</a></li>' +
      "</ul>" +
      "</div></div></footer>";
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
      ruFromPage[el.getAttribute("data-i18n")] = el.textContent;
    });
    document.querySelectorAll("[data-i18n-html]").forEach(function (el) {
      ruFromPage[el.getAttribute("data-i18n-html")] = el.innerHTML;
    });
    document.querySelectorAll("[data-i18n-attr]").forEach(function (el) {
      parseAttrSpec(el.getAttribute("data-i18n-attr")).forEach(function (p) {
        ruFromPage[p.key] = el.getAttribute(p.attr) || "";
      });
    });
  }

  /* Text for a key in the current language; {name} placeholders are filled from vars. */
  function t(key, vars) {
    var table = dict[currentLang] || {};
    var s = table[key] != null ? table[key] : ruFromPage[key] != null ? ruFromPage[key] : dict.ru && dict.ru[key] != null ? dict.ru[key] : key;
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
    return s;
  }

  function lookup(key) {
    if (currentLang === "ru") return ruFromPage[key];
    var value = (dict[currentLang] || {})[key];
    if (value == null) {
      console.warn("[i18n] missing " + currentLang + " key:", key);
      return ruFromPage[key];
    }
    return value;
  }

  function applyLanguage(lang) {
    currentLang = LANGS.indexOf(lang) >= 0 ? lang : "ru";
    root.lang = currentLang;
    root.dir = currentLang === "he" ? "rtl" : "ltr";

    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var v = lookup(el.getAttribute("data-i18n"));
      if (v != null) el.textContent = v;
    });
    document.querySelectorAll("[data-i18n-html]").forEach(function (el) {
      var v = lookup(el.getAttribute("data-i18n-html"));
      if (v != null) el.innerHTML = v;
    });
    document.querySelectorAll("[data-i18n-attr]").forEach(function (el) {
      parseAttrSpec(el.getAttribute("data-i18n-attr")).forEach(function (p) {
        var v = lookup(p.key);
        if (v != null) el.setAttribute(p.attr, v);
      });
    });
    document.querySelectorAll(".lang-switch button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-lang") === currentLang));
    });

    store(LANG_KEY, currentLang);
    updateGiscus();
    document.dispatchEvent(new CustomEvent("jojo:lang"));
  }

  function initialLanguage() {
    var saved = recall(LANG_KEY);
    if (saved && LANGS.indexOf(saved) >= 0) return saved;
    var nav = (navigator.languages || [navigator.language || ""]).map(function (l) { return String(l).slice(0, 2).toLowerCase(); });
    for (var i = 0; i < nav.length; i++) {
      if (nav[i] === "iw") return "he";
      if (LANGS.indexOf(nav[i]) >= 0) return nav[i];
    }
    return "en";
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
      updateGiscus();
    });
  }

  /* ---------- Mobile menu ---------- */

  function initMenu() {
    var header = document.querySelector(".site-header");
    var toggle = document.querySelector(".menu-toggle");
    if (!header || !toggle) return;
    toggle.addEventListener("click", function () {
      var open = header.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    header.querySelectorAll(".nav a").forEach(function (a) {
      a.addEventListener("click", function () {
        header.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  /* ---------- Stories ---------- */

  function field(story, name) {
    var own = story[currentLang] || {};
    return own[name] != null ? own[name] : (story.ru || {})[name];
  }
  function localDate(iso) {
    var p = iso.split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function dateText(iso) {
    var locale = { ru: "ru-RU", en: "en-GB", he: "he-IL" }[currentLang];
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
  function likesHTML(story) {
    return '<span class="likes" aria-label="' + esc(t("meta.likes", { n: story.likes })) + '">' + ICONS.heart + story.likes + "</span>";
  }
  function metaHTML(story) {
    return '<div class="meta"><span class="author">' + esc(field(story, "author")) + "</span>" +
      "<span>" + esc(t("meta.min", { n: story.minutes })) + "</span>" + likesHTML(story) + "</div>";
  }
  function cardHTML(story) {
    return '<a class="card" href="story.html#story-' + story.id + '">' +
      '<div class="card-art">' + (ART ? ART.cover(story.genre, story.id, 400, 220) : "") + "</div>" +
      '<div class="card-body"><span class="genre g-' + story.genre + '">' + esc(t("genre." + story.genre)) + "</span>" +
      "<h3>" + esc(field(story, "title")) + "</h3><p>" + esc(field(story, "text")) + "</p>" + metaHTML(story) + "</div></a>";
  }
  function newestFirst(a, b) { return localDate(b.date) - localDate(a.date); }

  /* Home: the newest stories. */
  function initLatest() {
    var box = document.querySelector("[data-latest]");
    if (!box) return;
    var count = +box.getAttribute("data-latest") || 3;
    function draw() { box.innerHTML = STORIES.slice().sort(newestFirst).slice(0, count).map(cardHTML).join(""); }
    draw();
    document.addEventListener("jojo:lang", draw);
  }

  /* Catalog: search, genre filter and sorting, kept in the address bar. */
  var SORTS = {
    "new": newestFirst,
    popular: function (a, b) { return b.likes - a.likes; },
    "short": function (a, b) { return a.minutes - b.minutes; },
    "long": function (a, b) { return b.minutes - a.minutes; }
  };
  var GENRES = ["epic", "fairy", "dark", "myth"];

  function normalize(s) { return String(s).toLowerCase().replace(/ё/g, "е").trim(); }

  function initCatalog() {
    var grid = document.querySelector("[data-catalog]");
    if (!grid) return;
    var input = document.querySelector("#story-search");
    var clear = document.querySelector(".search .clear");
    var sortSel = document.querySelector("#story-sort");
    var chipsBox = document.querySelector("[data-chips]");
    var line = document.querySelector("[data-results]");
    var empty = document.querySelector("[data-empty]");

    // The genre lives in the address (#genre-epic); a search typed on the home
    // page arrives through sessionStorage, the chosen sort is kept there too.
    var params = new URLSearchParams(location.search);
    var hashGenre = (location.hash.match(/^#genre-(\w+)$/) || [])[1];
    var handoff = "", savedSort = null;
    try {
      handoff = sessionStorage.getItem("jojo-q") || "";
      sessionStorage.removeItem("jojo-q");
      savedSort = sessionStorage.getItem("jojo-sort");
    } catch (e) { /* storage unavailable */ }
    var genre0 = hashGenre || params.get("genre");
    var sort0 = params.get("sort") || savedSort;
    var state = {
      q: params.get("q") || handoff,
      genre: GENRES.indexOf(genre0) >= 0 ? genre0 : "all",
      sort: SORTS[sort0] ? sort0 : "new"
    };
    input.value = state.q;
    sortSel.value = state.sort;

    function matches(story, q) {
      if (!q) return true;
      var hay = normalize([field(story, "title"), field(story, "author"), field(story, "text"), t("genre." + story.genre)].join(" "));
      return q.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
    }

    function syncUrl() {
      try { sessionStorage.setItem("jojo-sort", state.sort); } catch (e) { /* storage unavailable */ }
      var target = location.pathname + (state.genre !== "all" ? "#genre-" + state.genre : "");
      try { history.replaceState(null, "", target); } catch (e) { /* sandboxed frame */ }
    }

    function draw() {
      var q = normalize(state.q);
      var found = STORIES.filter(function (s) { return matches(s, q); });
      var shown = found.filter(function (s) { return state.genre === "all" || s.genre === state.genre; }).sort(SORTS[state.sort]);

      chipsBox.innerHTML = ["all"].concat(GENRES).map(function (g) {
        var num = g === "all" ? found.length : found.filter(function (s) { return s.genre === g; }).length;
        var dot = g === "all" ? "" : '<span class="genre-dot g-' + g + '"></span>';
        return '<button class="chip" type="button" data-genre="' + g + '" aria-pressed="' + (state.genre === g) + '">' + dot +
          esc(t(g === "all" ? "filter.all" : "genre." + g)) + '<span class="count">' + num + "</span></button>";
      }).join("");

      grid.innerHTML = shown.map(cardHTML).join("");
      grid.hidden = shown.length === 0;
      empty.hidden = shown.length !== 0;
      line.innerHTML = "<strong>" + esc(countText(shown.length)) + "</strong>" +
        (state.q ? " <span>" + esc(t("stories.forQuery", { q: state.q })) + "</span>" : "");
      clear.hidden = !state.q;
      syncUrl();
    }

    input.addEventListener("input", function () { state.q = input.value; draw(); });
    input.closest("form").addEventListener("submit", function (e) { e.preventDefault(); input.blur(); });
    clear.addEventListener("click", function () { input.value = ""; state.q = ""; draw(); input.focus(); });
    sortSel.addEventListener("change", function () { state.sort = sortSel.value; draw(); });
    chipsBox.addEventListener("click", function (e) {
      var chip = e.target.closest(".chip");
      if (!chip) return;
      state.genre = chip.getAttribute("data-genre");
      draw();
    });
    document.querySelectorAll("[data-reset]").forEach(function (b) {
      b.addEventListener("click", function () {
        state = { q: "", genre: "all", sort: state.sort };
        input.value = "";
        draw();
      });
    });
    window.addEventListener("hashchange", function () {
      var g = (location.hash.match(/^#genre-(\w+)$/) || [])[1];
      state.genre = GENRES.indexOf(g) >= 0 ? g : "all";
      draw();
    });
    document.addEventListener("jojo:lang", draw);
    draw();
  }

  /* Reading page: story text, text size, link copying, progress bar and neighbours. */
  var SIZES = [16, 17, 18, 19, 20, 22, 24];

  function initReader() {
    var box = document.querySelector("[data-reader]");
    if (!box) return;
    var order = STORIES.slice().sort(function (a, b) { return a.id - b.id; });
    var notFound = document.querySelector("[data-not-found]");
    var cover = document.querySelector("[data-cover]");
    var story = null, prev = null, next = null;

    function currentId() {
      var m = location.hash.match(/^#story-(\d+)$/);
      return m ? +m[1] : +new URLSearchParams(location.search).get("id");
    }
    function pick() {
      var id = currentId(), index = -1;
      order.forEach(function (s, i) { if (s.id === id) index = i; });
      box.hidden = index < 0;
      notFound.hidden = index >= 0;
      if (cover) cover.hidden = index < 0;
      if (index < 0) { story = null; return; }
      story = order[index];
      prev = order[(index - 1 + order.length) % order.length];
      next = order[(index + 1) % order.length];
      if (cover && ART) cover.innerHTML = ART.cover(story.genre, story.id, 1200, 360);
      var thread = document.querySelector("#giscus");
      if (thread) thread.setAttribute("data-term", ((config.giscus || {}).storyTermPrefix || "jojoing-story-") + story.id);
    }
    var size = SIZES.indexOf(+recall(FONT_KEY));
    if (size < 0) size = 3;

    function draw() {
      if (!story) return;
      document.title = field(story, "title") + " — JoJo ING";
      box.querySelector("[data-genre-link]").innerHTML =
        '<a class="genre g-' + story.genre + '" href="stories.html#genre-' + story.genre + '">' + esc(t("genre." + story.genre)) + "</a>";
      box.querySelector("h1").textContent = field(story, "title");
      box.querySelector("[data-meta]").innerHTML = '<div class="meta"><span class="author">' + esc(field(story, "author")) + "</span>" +
        "<span>" + esc(dateText(story.date)) + "</span><span>" + esc(t("meta.min", { n: story.minutes })) + "</span>" + likesHTML(story) + "</div>";
      box.querySelector("[data-text]").innerHTML = field(story, "body").map(function (p) { return "<p>" + esc(p) + "</p>"; }).join("");
      box.querySelector("[data-pager]").innerHTML =
        '<a class="prev" href="story.html#story-' + prev.id + '"><span class="dir">' + esc(t("reader.prev")) + '</span><span class="t">' + esc(field(prev, "title")) + "</span></a>" +
        '<a class="next" href="story.html#story-' + next.id + '"><span class="dir">' + esc(t("reader.next")) + '</span><span class="t">' + esc(field(next, "title")) + "</span></a>";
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

    var copyBtn = box.querySelector("[data-copy]");
    var copyStatus = box.querySelector(".copy-status");
    var copyTimer = 0;
    copyBtn.addEventListener("click", function () {
      var url = location.href;
      function done(ok) {
        copyStatus.textContent = t(ok ? "reader.copied" : "reader.copyFail");
        copyStatus.style.color = ok ? "" : "var(--danger)";
        clearTimeout(copyTimer);
        copyTimer = setTimeout(function () { copyStatus.textContent = ""; }, 3000);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { done(true); }, function () { done(false); });
      } else {
        done(false);
      }
    });

    var bar = document.querySelector(".progress span");
    var text = box.querySelector("[data-text]");
    function progress() {
      if (!bar) return;
      var rect = text.getBoundingClientRect();
      var total = rect.height - window.innerHeight * 0.6;
      var done = total > 0 ? (window.innerHeight * 0.4 - rect.top) / total : (rect.top < window.innerHeight ? 1 : 0);
      bar.style.transform = "scaleX(" + Math.max(0, Math.min(1, done)) + ")";
    }
    window.addEventListener("scroll", progress, { passive: true });
    window.addEventListener("resize", progress);

    pick();
    draw();
    applySize();
    progress();
    document.addEventListener("jojo:lang", function () { draw(); progress(); });
    var toComments = box.querySelector("[data-to-comments]");
    if (toComments) toComments.addEventListener("click", function () {
      document.getElementById("comments").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    window.addEventListener("hashchange", function () {
      pick();
      draw();
      initGiscus();
      window.scrollTo(0, 0);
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

  /* ---------- Newsletter (MailerLite) ---------- */

  function initSubscribe() {
    var form = document.querySelector("#subscribe-form");
    if (!form) return;
    var status = form.querySelector(".form-status");
    var button = form.querySelector("button[type=submit]");
    var ml = config.mailerlite || {};

    function show(key, kind) {
      status.textContent = t(key);
      status.setAttribute("data-msg", key);
      status.className = "form-status" + (kind ? " is-" + kind : "");
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (form.querySelector(".hp-field input").value) return; // bot
      if (!form.checkValidity()) { form.reportValidity(); return; }
      if (!ml.accountId || !ml.formId) { show("subscribe.notReady", "error"); return; }

      var data = new FormData();
      var email = form.elements.namedItem("email").value.trim();
      var name = form.elements.namedItem("fname").value.trim();
      data.append("fields[email]", email);
      if (name) data.append("fields[name]", name);
      data.append("ml-submit", "1");
      data.append("anticsrf", "true");

      button.disabled = true;
      show("subscribe.sending");
      fetch("https://assets.mailerlite.com/jsonp/" + encodeURIComponent(ml.accountId) +
            "/forms/" + encodeURIComponent(ml.formId) + "/subscribe", { method: "POST", body: data })
        .then(function (r) { return r.json(); })
        .then(function (json) {
          if (json && json.success) {
            form.reset();
            show("subscribe.success", "success");
          } else {
            show("subscribe.error", "error");
          }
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

  /* ---------- Comments (Giscus) ---------- */

  var giscusLangs = { ru: "ru", en: "en", he: "he" };

  /* Loads the thread named by #giscus[data-term] (a story's own thread) or, without
     it, the project thread. Called again when the reading page switches story. */
  function initGiscus() {
    var box = document.querySelector("#giscus");
    if (!box) return;
    var g = config.giscus || {};
    if (!g.repo || !g.repoId || !g.categoryId) return; // placeholder text stays visible
    var term = box.getAttribute("data-term") || g.term || "jojoing-project";
    if (box.getAttribute("data-loaded") === term) return;
    box.setAttribute("data-loaded", term);

    box.innerHTML = "";
    var s = document.createElement("script");
    s.src = "https://giscus.app/client.js";
    s.async = true;
    s.crossOrigin = "anonymous";
    var attrs = {
      "data-repo": g.repo,
      "data-repo-id": g.repoId,
      "data-category": g.category || "",
      "data-category-id": g.categoryId,
      "data-mapping": "specific",
      "data-term": term,
      "data-strict": "1",
      "data-reactions-enabled": "1",
      "data-emit-metadata": "0",
      "data-input-position": "top",
      "data-theme": effectiveTheme(),
      "data-lang": giscusLangs[currentLang],
      "data-loading": "lazy"
    };
    Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    box.appendChild(s);
  }

  function updateGiscus() {
    var frame = document.querySelector("iframe.giscus-frame");
    if (!frame || !frame.contentWindow) return;
    frame.contentWindow.postMessage({ giscus: { setConfig: { lang: giscusLangs[currentLang], theme: effectiveTheme() } } }, "https://giscus.app");
  }

  /* ---------- Boot ---------- */

  renderHeader();
  renderFooter();
  drawArt();
  captureRussian();
  applyLanguage(initialLanguage());

  document.querySelectorAll(".lang-switch button").forEach(function (b) {
    b.addEventListener("click", function () { applyLanguage(b.getAttribute("data-lang")); });
  });
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener("change", updateGiscus);

  initTheme();
  initMenu();
  initLatest();
  initHeroSearch();
  initCatalog();
  initReader();
  initSubscribe();
  initGiscus();

  // The header is injected and images load after the browser's own jump to
  // #anchor, which leaves it short of the target; jump again once loaded.
  window.addEventListener("load", function () {
    if (!location.hash || /^#(story|genre)-/.test(location.hash)) return;
    var target = document.getElementById(location.hash.slice(1));
    if (target) target.scrollIntoView({ behavior: "instant" });
  });
})();
