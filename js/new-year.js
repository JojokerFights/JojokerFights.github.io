/*
 * The New Year card on the home page. From 29 December to 7 January the first screen becomes a
 * card: "the New Year is coming" with a countdown, and from midnight on the reader's own clock
 * "Happy New Year!" with fireworks. A page left open changes by itself. The rest of the year
 * this file does nothing, and next winter the card comes back with the new number.
 *
 * It runs in the <head>, so that the usual first screen does not flash before the card:
 * <html data-new-year="eve|new"> is what css/style.css looks at.
 * To see it at any time: ?newyear=eve, ?newyear=new, ?newyear=soon (ten seconds to midnight).
 * The link preview in these days is written by tools/build-pages.mjs.
 */
(function () {
  "use strict";
  var root = document.documentElement, SITE = "https://jojoing.com/";
  var shift = 0; // moves the clock for ?newyear=…
  function now() { return new Date(Date.now() + shift); }
  function midnight(d) { return new Date(d.getMonth() === 0 ? d.getFullYear() : d.getFullYear() + 1, 0, 1); }

  var ask = new URLSearchParams(location.search).get("newyear");
  var ahead = { eve: -5 * 3600e3, soon: -10e3, "new": 3600e3 }[ask];
  if (ahead !== undefined) shift = midnight(new Date()).getTime() + ahead - Date.now();

  function phase() {
    var d = now(), m = d.getMonth(), day = d.getDate();
    if (m === 11 && day >= 29) return "eve";
    return m === 0 && day <= 7 ? "new" : "";
  }
  var shown = phase();
  if (!shown) return;
  root.setAttribute("data-new-year", shown);

  document.addEventListener("DOMContentLoaded", function () {
    var card = document.querySelector("[data-new-year-card]");
    if (!card) return;
    card.hidden = false;
    var clock = card.querySelector("[data-ny-clock]"), left = card.querySelector("[data-ny-left]");
    var timer = 0;

    function two(v) { return (v < 10 ? "0" : "") + v; }
    function show() {
      root.setAttribute("data-new-year", shown);
      card.querySelector("[data-ny-year]").textContent = midnight(now()).getFullYear();
      card.querySelectorAll("[data-ny]").forEach(function (el) { el.hidden = el.getAttribute("data-ny") !== shown; });
      if (shown === "new") { clearInterval(timer); clock.hidden = true; fireworks(); }
    }
    function tick() {
      if (phase() !== shown) { shown = "new"; show(); return; }
      var d = now(), s = Math.ceil((midnight(d) - d) / 1000);
      clock.hidden = s > 86400; // the countdown is for the last day
      left.textContent = two(Math.floor(s / 3600)) + ":" + two(Math.floor(s / 60) % 60) + ":" + two(s % 60);
    }
    show();
    if (shown === "eve") { tick(); timer = setInterval(tick, 1000); }

    /* Send the card on: the system's share sheet, elsewhere the link is copied. */
    var status = card.querySelector("[data-ny-copied]");
    card.querySelector("[data-ny-share]").addEventListener("click", function () {
      var url = SITE + "?lang=" + root.lang;
      var text = card.querySelector("h2 [data-ny]:not([hidden])").textContent;
      function copy() {
        if (!navigator.clipboard) return;
        navigator.clipboard.writeText(url).then(function () {
          status.hidden = false;
          setTimeout(function () { status.hidden = true; }, 4000);
        }, function () { /* not allowed: the address bar still has the link */ });
      }
      if (!navigator.share) { copy(); return; }
      navigator.share({ title: text, text: text, url: url }).catch(function (e) { if (!e || e.name !== "AbortError") copy(); });
    });
  });

  /* ---------- Fireworks over the castle ---------- */
  var COLOURS = ["#ffd59a", "#ff9d7a", "#f4a6c8", "#c9b6ff", "#9fd8ff", "#fff3d6"];
  function fireworks() {
    var scene = document.querySelector(".hero-scene");
    if (!scene || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.className = "ny-fireworks";
    canvas.setAttribute("aria-hidden", "true");
    scene.after(canvas);
    var W = 0, H = 0, sparks = [], next = 0, last = 0, began = 0, visible = true, frame = 0;
    function size() {
      var k = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = W * k; canvas.height = H * k;
      g.setTransform(k, 0, 0, k, 0, 0);
    }
    function burst() {
      // beside the words on a wide screen, over the castle on a narrow one
      var wide = W > 1100, x = W * (wide ? 0.55 + Math.random() * 0.4 : 0.1 + Math.random() * 0.8);
      if (wide && root.dir === "rtl") x = W * (0.05 + Math.random() * 0.4);
      var y = H * (wide ? 0.08 + Math.random() * 0.34 : 0.54 + Math.random() * 0.16);
      var colour = COLOURS[Math.floor(Math.random() * COLOURS.length)], second = COLOURS[Math.floor(Math.random() * COLOURS.length)];
      var count = wide ? 96 : 60, power = (wide ? 150 : 90) * (0.75 + Math.random() * 0.5);
      for (var i = 0; i < count; i++) {
        var a = Math.PI * 2 * i / count, v = power * (i % 3 ? 0.9 + Math.random() * 0.15 : 0.5);
        sparks.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 1.5 + Math.random() * 0.7, c: i % 3 ? colour : second });
      }
    }
    function draw(t) {
      frame = 0;
      if (!visible || document.hidden) return;
      var dt = Math.min((t - last) / 1000, 0.05); last = t;
      if (!began) began = t;
      if (t > next) { burst(); next = t + (t - began < 40000 ? 500 + Math.random() * 700 : 2200 + Math.random() * 2500); } // lively at first, then calm
      g.clearRect(0, 0, W, H);
      g.lineCap = "round";
      sparks = sparks.filter(function (s) { return (s.age += dt) < s.life; });
      sparks.forEach(function (s) {
        var drag = Math.pow(0.22, dt);
        s.vx *= drag; s.vy = s.vy * drag + 38 * dt;
        s.x += s.vx * dt; s.y += s.vy * dt;
        g.globalAlpha = Math.pow(1 - s.age / s.life, 0.5);
        g.strokeStyle = s.c; g.lineWidth = 2.4;
        g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x - s.vx * 0.17, s.y - s.vy * 0.17 - 0.5); g.stroke();
      });
      wake();
    }
    function wake() { if (!frame) frame = requestAnimationFrame(draw); }
    size();
    window.addEventListener("resize", size);
    document.addEventListener("visibilitychange", wake);
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { visible = e[e.length - 1].isIntersecting; if (visible) wake(); }).observe(canvas);
    wake();
  }
})();
