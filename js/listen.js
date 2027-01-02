/*
 * "Listen" on the reading page: the reader's own device reads the story aloud
 * (speechSynthesis). Nothing is downloaded and nothing is sent by the site; which
 * voices there are, and how good they are, is up to the browser and the device.
 *
 * The text is taken from the page itself, so it works the same on story.html and on
 * the built story-<slug>.html / tale-<id>.html. It is spoken in short pieces:
 *   - Chrome falls silent in the middle of anything longer than about 15 seconds;
 *   - pause() works as "stop" on Android, so a pause here is a stop, and "play"
 *     reads the current piece again from its beginning.
 *
 * When the author has recorded the story (js/voice.js), the same button and bar play that
 * recording instead; community.js names it with the event "jojo:voice".
 */
(function () {
  "use strict";
  var site = window.JOJO_SITE;
  var btn = document.querySelector("[data-listen]"), note = document.querySelector("[data-listen-note]");
  var title = document.querySelector("[data-reader] h1"), text = document.querySelector("[data-text]");
  if (!site || !btn || !note || !text) return;

  var synth = window.speechSynthesis, Utterance = window.SpeechSynthesisUtterance;
  var able = !!(synth && Utterance && typeof synth.speak === "function");
  var root = document.documentElement, t = site.t;
  var RATE_KEY = "jojo-rate", RATES = [1, 1.25, 1.5, 0.75], MAX = 180, START_WAIT = 12000;
  // Old and three-letter codes: Android and Firefox name languages their own way ("iw_IL", "rus-RUS-f00").
  var CODES = { iw: "he", heb: "he", rus: "ru", ukr: "uk", eng: "en" };
  var FULL = { ru: "ru-RU", en: "en-US", he: "he-IL", uk: "uk-UA" };
  // Joke and robot voices that macOS lists among the English ones.
  var ODD = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|eddy|flo|fred|good news|grandma|grandpa|hysterical|jester|junior|kathy|organ|pipe organ|ralph|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox)\b|espeak/i;

  var state = "off";           // off | playing | paused
  var units = [];              // [{ el, chunks: [{ start, end, say }] }]: the title and every paragraph
  var at = 0, piece = 0;       // the paragraph and the piece of it being read
  var seen = "";               // what the units were made from
  var voices = [], turn = 0;   // voices still worth trying; turn makes events of a cancelled piece harmless
  var current = null;          // kept, or Chrome may lose the utterance together with its events
  var timer = 0, bar = null;
  var noteKey = "", noteFor = ""; // a problem to explain, and the text it is about
  var later = null;               // a recording that came while the device's voice was reading
  var rec = null, audio = null;   // the author's recording: { story, url, secs }, and what plays it
  var rate = 1;
  try { rate = RATES.indexOf(+localStorage.getItem(RATE_KEY)) >= 0 ? +localStorage.getItem(RATE_KEY) : 1; } catch (e) { /* private mode */ }

  /* ---------- The text ---------- */
  function lang() {
    var el = text.closest("[lang]");
    return String(el ? el.getAttribute("lang") : "ru").slice(0, 2);
  }
  // The text of an element, with the places of its text nodes; a <br> (a line of a poem) counts as a new line.
  function flat(el) {
    var str = "", nodes = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT), n;
    while ((n = walk.nextNode())) {
      if (n.nodeType === 3) { nodes.push({ node: n, start: str.length }); str += n.data; }
      else if (n.nodeName === "BR") str += "\n";
    }
    return { str: str, nodes: nodes };
  }
  // Sentences, joined while they are short and cut at a comma or a space when they are long.
  function split(str) {
    var out = [], start = 0;
    while (start < str.length) {
      var end = str.length;
      if (end - start > MAX) {
        var part = str.slice(start, start + MAX), cut = 0, m;
        [/[.!?…]+["'»”’)\]]*\s+|\n+/g, /[,;:—–]\s+/g, /\s+/g].some(function (re) {
          while ((m = re.exec(part))) cut = m.index + m[0].length;
          return cut > 0;
        });
        end = start + (cut || MAX);
      }
      var say = str.slice(start, end).replace(/[<>&*_#]/g, " ").replace(/[^\S\n]+/g, " ").trim();
      if (/[\p{L}\p{N}]/u.test(say)) out.push({ start: start, end: end, say: say });
      start = end;
    }
    return out;
  }
  function elements() {
    return [title].concat(Array.prototype.slice.call(text.querySelectorAll("p, h2"))).filter(Boolean);
  }
  function signature() { return lang() + "\n" + elements().map(function (el) { return el.textContent; }).join("\n"); }
  function readUnits() {
    seen = signature();
    units = elements().map(function (el) { return { el: el, chunks: split(flat(el).str) }; }).filter(function (u) { return u.chunks.length; });
  }

  /* ---------- Voices ---------- */
  function voiceLang(v) {
    var code = String(v.lang || "").toLowerCase().split(/[-_]/)[0];
    return CODES[code] || code;
  }
  function allVoices() { return able ? Array.prototype.slice.call(synth.getVoices() || []) : []; }
  function score(v) {
    var full = String(v.lang).replace("_", "-").toLowerCase(), l = lang();
    return (/natural|neural|premium|enhanced/i.test(v.name) ? 8 : 0) + (/google|siri/i.test(v.name) ? 4 : 0) +
      (full === FULL[l].toLowerCase() ? 2 : 0) + (v.default ? 1 : 0) - (ODD.test(v.name) ? 16 : 0);
  }
  function findVoices() {
    var l = lang();
    return allVoices().filter(function (v) { return voiceLang(v) === l; })
      .map(function (v, i) { return { v: v, s: score(v), i: i }; })
      .sort(function (a, b) { return b.s - a.s || a.i - b.i; })
      .map(function (x) { return x.v; });
  }

  /* ---------- Reading ---------- */
  function hush() {
    turn++;
    clearTimeout(timer);
    current = null;
    if (able) synth.cancel();
    if (audio) audio.pause();
  }
  function speak() {
    hush();
    var mine = turn, unit = units[at], chunk = unit && unit.chunks[piece];
    if (!chunk) { stop(); return; }
    var u = current = new Utterance(chunk.say), voice = voices[0] || null, started = false, idle = 0;
    u.lang = voice && /^[a-z]{2}([-_]|$)/i.test(voice.lang) ? voice.lang.replace("_", "-") : FULL[lang()] || lang();
    if (voice) u.voice = voice;
    u.rate = rate;
    function live() { return mine === turn && state === "playing"; }
    u.onstart = function () { started = true; };
    u.onend = function () { if (live()) advance(); };
    u.onerror = function (e) {
      if (!live()) return;
      // the browser wants a tap first: the reader presses "play"
      if (e && e.error === "not-allowed") { pause(); return; }
      failed();
    };
    synth.speak(u);
    mark();
    // Some engines never answer, and some forget to say that they have finished.
    var since = Date.now();
    (function watch() {
      timer = setTimeout(function () {
        if (!live()) return;
        if (document.hidden) since = Date.now();
        else if (!started && Date.now() - since > START_WAIT) { failed(); return; }
        else if (started && !synth.speaking && !synth.pending) { if (++idle > 1) { advance(); return; } }
        else idle = 0;
        watch();
      }, 1000);
    })();
  }
  // This voice does not work (no connection, not installed): the next one, or an explanation.
  function failed() {
    voices.shift();
    if (voices.length) { speak(); return; }
    stop();
    say(allVoices().length && !findVoices().length ? "listen.noVoice" : "listen.failed");
  }
  function advance() {
    var before = visible();
    piece++;
    if (piece >= units[at].chunks.length) { at++; piece = 0; }
    if (at >= units.length) { stop(); return; }
    speak();
    // the page follows the voice, unless the reader has scrolled to another place
    if (before) follow();
  }

  /* The author's recording. The sound goes on with the screen off, and a tap on a paragraph does nothing. */
  function playRec() {
    if (state === "off") { seen = signature(); units = []; }
    if (!audio) {
      var a = audio = new Audio(rec.url);
      a.addEventListener("timeupdate", drawAt);
      a.addEventListener("ended", function () { if (a === audio) stop(); });
      // stopped from outside: headphones pulled out, a call, the lock screen
      a.addEventListener("pause", function () { if (a === audio && state === "playing" && !a.ended) pause(); });
      a.addEventListener("play", function () { if (a === audio && state === "paused") { state = "playing"; draw(); } });
      a.addEventListener("error", function () {
        if (a !== audio) return;
        var was = state;
        stop();
        rec = audio = null; // the device's voice from now on
        draw();
        if (was !== "off") say("listen.recFailed");
      });
      if (navigator.mediaSession && window.MediaMetadata) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: title ? title.textContent : "", artist: "JoJo ING" });
      }
    }
    audio.playbackRate = rate;
    state = "playing";
    var started = audio.play();
    if (started) started.catch(function (e) { if (e && e.name === "NotAllowedError" && state === "playing") pause(); });
    draw();
  }

  function play() {
    say("");
    if (rec) { playRec(); return; }
    if (!able) { say("listen.noApi"); return; }
    voices = findVoices();
    // An empty list can mean "not loaded yet" or "not told" (some Android browsers): then we try.
    if (!voices.length && allVoices().length) { stop(); say("listen.noVoice"); return; }
    if (state === "off") { readUnits(); at = 0; piece = 0; }
    if (!units.length) return;
    state = "playing";
    speak();
    draw();
  }
  function pause() { state = "paused"; hush(); draw(); }
  function stop() {
    state = "off";
    hush();
    if (audio && audio.readyState) audio.currentTime = 0;
    units = [];
    mark();
    if (bar && bar.contains(document.activeElement)) btn.focus({ preventScroll: true });
    if (later) take(later); else draw();
  }
  function skip(secs) {
    if (!audio || !audio.readyState) return;
    audio.currentTime = Math.max(0, Math.min(rec.secs, audio.currentTime + secs));
    drawAt();
  }
  function go(to) {
    at = Math.max(0, Math.min(units.length - 1, to));
    piece = 0;
    if (state === "playing") speak(); else mark();
    draw();
    follow();
  }

  /* ---------- The page ---------- */
  function mark() {
    var el = units[at] && units[at].el;
    document.querySelectorAll(".is-spoken").forEach(function (x) { if (x !== el) x.classList.remove("is-spoken"); });
    if (el) el.classList.add("is-spoken");
    drawAt();
  }
  function rect() {
    var unit = units[at], chunk = unit && unit.chunks[piece];
    if (!chunk) return null;
    var nodes = flat(unit.el).nodes, range = document.createRange();
    function put(pos, side) {
      var n = nodes[0];
      nodes.forEach(function (x) { if (x.start <= pos) n = x; });
      range[side](n.node, Math.min(n.node.length, pos - n.start));
    }
    put(chunk.start, "setStart");
    put(chunk.end, "setEnd");
    return range.getBoundingClientRect();
  }
  function visible() {
    var r = rect();
    return !!r && r.bottom > 60 && r.top < window.innerHeight - 60;
  }
  function follow() {
    var r = rect();
    if (!r || (r.top > 80 && r.bottom < window.innerHeight - 110)) return;
    var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollBy({ top: r.top - window.innerHeight * 0.3, behavior: calm ? "auto" : "smooth" });
  }

  function say(key) {
    noteKey = key;
    noteFor = key ? signature() : "";
    drawNote();
  }
  function drawNote() {
    var key = noteKey || (rec ? "listen.tipAuthor" : state === "off" ? "" : "listen.tip");
    note.hidden = !key;
    note.classList.toggle("is-problem", !!noteKey);
    var shown = key + site.lang() + (rec ? rec.secs : "");
    if (note.getAttribute("data-shown") === shown) return;
    note.setAttribute("data-shown", shown);
    note.innerHTML = key ? site.esc(t(key, { lang: t("lang." + lang()), time: rec ? clock(rec.secs) : "" })) + (rec && !noteKey ? "" : ' <a href="faq.html#listen">' + site.esc(t("listen.help")) + "</a>") : "";
  }

  function icon(paths) {
    return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + "</svg>";
  }
  var ICON = {
    play: icon('<path fill="currentColor" d="M7 4.5v15l12-7.5z"/>'),
    pause: icon('<path stroke-width="3.5" d="M8 5.5v13M16 5.5v13"/>'),
    back: icon('<path d="M18 6l-7 6 7 6zM6 6v12"/>'),
    next: icon('<path d="M6 6l7 6-7 6zM18 6v12"/>'),
    close: icon('<path d="M6 6l12 12M18 6L6 18"/>')
  };
  var JUMP = '<span class="player-jump" dir="ltr">#</span>';
  function clock(s) { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2); }
  function makeBar() {
    bar = document.createElement("div");
    bar.className = "player";
    bar.setAttribute("role", "region");
    bar.innerHTML = '<button class="icon-btn" type="button" data-do="back"></button>' +
      '<button class="icon-btn player-main" type="button" data-do="toggle"></button>' +
      '<button class="icon-btn" type="button" data-do="next"></button>' +
      '<span class="player-at" dir="ltr"></span>' +
      '<button class="icon-btn player-rate" type="button" data-do="rate"></button>' +
      '<button class="icon-btn" type="button" data-do="close"></button>';
    document.body.appendChild(bar);
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("[data-do]"), what = b && b.getAttribute("data-do");
      if (!what || state === "off") return;
      if (what === "toggle") { if (state === "playing") pause(); else play(); }
      if (rec && (what === "back" || what === "next")) { skip(what === "back" ? -15 : 15); return; }
      if (what === "back") go(piece > 0 ? at : at - 1);
      if (what === "next") { if (at + 1 < units.length) go(at + 1); else stop(); }
      if (what === "close") stop();
      if (what === "rate") {
        rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
        try { localStorage.setItem(RATE_KEY, rate); } catch (err) { /* private mode */ }
        if (rec) { if (audio) audio.playbackRate = rate; } else if (state === "playing") speak();
        draw();
      }
    });
  }
  function drawBar() {
    if (!bar) { if (state === "off") return; makeBar(); }
    bar.hidden = state === "off";
    if (bar.hidden) return;
    var playing = state === "playing";
    function put(what, html, label) {
      var b = bar.querySelector('[data-do="' + what + '"]');
      b.innerHTML = html;
      b.setAttribute("aria-label", label);
      b.title = label;
    }
    bar.setAttribute("aria-label", t("listen.player"));
    put("back", rec ? JUMP.replace("#", "−15") : ICON.back, t(rec ? "listen.back15" : "listen.back"));
    put("toggle", playing ? ICON.pause : ICON.play, t(playing ? "listen.pause" : "listen.resume"));
    put("next", rec ? JUMP.replace("#", "+15") : ICON.next, t(rec ? "listen.next15" : "listen.next"));
    put("rate", '<span dir="ltr">' + rate + "×</span>", t("listen.rate", { n: rate }));
    put("close", ICON.close, t("listen.stop"));
    drawAt();
  }
  function drawAt() {
    if (bar && rec) { bar.querySelector(".player-at").textContent = clock(audio ? audio.currentTime : 0) + " / " + clock(rec.secs); return; }
    if (bar && units.length) bar.querySelector(".player-at").textContent = Math.round(at / units.length * 100) + " %";
  }
  function draw() {
    var on = state !== "off";
    root.classList.toggle("is-listening", on);
    btn.classList.toggle("is-on", on);
    btn.querySelector("[data-listen-icon]").innerHTML = state === "playing" ? ICON.pause : ICON.play;
    btn.querySelector("[data-listen-label]").textContent = t(state === "playing" ? "listen.pause" : on ? "listen.resume" : rec ? "listen.startAuthor" : "listen.start");
    drawBar();
    drawNote();
  }

  btn.addEventListener("click", function () { if (state === "playing") pause(); else play(); });
  // While the player is open, a tap on a paragraph moves the voice there (but not selecting text or a link).
  text.addEventListener("click", function (e) {
    if (state === "off" || e.target.closest("a, button") || String(window.getSelection() || "")) return;
    for (var i = 0; i < units.length; i++) if (units[i].el.contains(e.target)) { at = i; piece = 0; play(); return; }
  });

  document.addEventListener("jojo:voice", function (e) {
    var next = e.detail || null;
    later = null;
    if ((rec && rec.url) === (next && next.url)) return;
    // whoever already listens to the device's voice is not cut off: the recording waits for the next start
    if (next && !rec && state !== "off") { later = next; return; }
    if (state !== "off") stop();
    take(next);
  });
  function take(next) {
    later = null;
    say("");
    rec = next;
    audio = null;
    draw();
  }
  document.addEventListener("jojo:hush", function () { if (state !== "off") stop(); });

  // main.js draws the text again when likes or stories arrive: the same text goes on, another one stops.
  new MutationObserver(function () {
    if (state === "off") { if (noteKey && signature() !== noteFor) say(""); return; }
    if (signature() !== seen) { stop(); say(""); return; }
    var list = elements().filter(function (el) { return split(flat(el).str).length; });
    units.forEach(function (u, i) { u.el = list[i]; });
    mark();
  }).observe(text, { childList: true, attributes: true, attributeFilter: ["lang"] });
  document.addEventListener("jojo:lang", function () {
    if (state !== "off" && signature() !== seen) stop();
    say("");
    draw();
  });

  if (able) {
    allVoices(); // asks Chrome to load the list
    if (synth.addEventListener) synth.addEventListener("voiceschanged", function () {
      if (state !== "playing" || rec || voices.length) return;
      voices = findVoices();
      if (voices.length) speak(); // started before the list came: go on with a voice of this language
      else if (allVoices().length) { stop(); say("listen.noVoice"); }
    });
    // A phone stops the voice when the screen goes off or another app opens: go on from the same place.
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && state === "playing" && !rec && !synth.speaking) speak();
    });
    window.addEventListener("pagehide", function () { if (state !== "off") stop(); });
  }
  btn.hidden = false;
  draw();
})();
