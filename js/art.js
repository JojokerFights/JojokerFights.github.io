/*
 * Illustrations, drawn as SVG strings. Every picture is generated from a seed,
 * so it looks the same on every visit.
 *   JOJO_ART.hero()                - the home page twilight forest with the castle
 *   JOJO_ART.strip(kind)           - a band of forest: "page" (bottom of a night band) or "footer"
 *   JOJO_ART.cover(genre, seed, W, H) - a landscape cover for a story card or the reading page
 *   JOJO_ART.book()                - the open book with a forest growing out of it (about page)
 *   JOJO_ART.divider()             - a small ornament between story and notes
 */
(function () {
  "use strict";

  function rng(seed) {
    var s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; };
  }
  function n(v) { return Math.round(v * 10) / 10; }

  /* A pine whose trunk stands at (x, y), h tall. */
  var PINE = [[0, -1], [0.3, -0.7], [0.17, -0.7], [0.42, -0.42], [0.26, -0.42], [0.5, -0.13], [0.06, -0.13], [0.06, 0],
    [-0.06, 0], [-0.06, -0.13], [-0.5, -0.13], [-0.26, -0.42], [-0.42, -0.42], [-0.17, -0.7], [-0.3, -0.7]];
  function pine(x, y, h) {
    var w = h * 0.5;
    return "M" + PINE.map(function (p) { return n(x + p[0] * w) + " " + n(y + p[1] * h); }).join("L") + "Z";
  }
  /* A row of pines from x=from to x=to; height(x) gives the nominal height there. */
  function pines(r, from, to, base, gap, height) {
    var d = "", x = from;
    while (x < to) {
      d += pine(x, base + r() * 6, height(x) * (0.75 + r() * 0.5));
      x += gap[0] + r() * (gap[1] - gap[0]);
    }
    return d;
  }
  /* A soft ridge through points p (each [x, y]); closed down to the bottom edge. */
  function ridge(p, bottom) {
    var d = "M" + n(p[0][0]) + " " + bottom + "L" + n(p[0][0]) + " " + n(p[0][1]);
    for (var i = 0; i < p.length - 1; i++) {
      var mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
      d += "Q" + n(p[i][0]) + " " + n(p[i][1]) + " " + n(mx) + " " + n(my);
    }
    var last = p[p.length - 1];
    return d + "L" + n(last[0]) + " " + n(last[1]) + "L" + n(last[0]) + " " + bottom + "Z";
  }

  /* ---------- Home hero: a castle in mist, reflected in still water ----------
     Colours are classes (s-…): css/style.css gives each a light and a dark value, so the
     theme button repaints the scene at once: misty morning in the light theme, dusk in the dark. */

  var sid = 0;
  function cls(c, extra) { return ' class="' + c + '"' + (extra || ""); }

  /* Winter: snow on the castle and falling snow, from 1 December to 31 January.
     ?season=winter or ?season=none in the address shows or hides it at any time. */
  var WINTER = (function () {
    try {
      var q = new URLSearchParams(location.search).get("season");
      if (q === "winter") return true;
      if (q === "none") return false;
    } catch (e) { /* old browser */ }
    var m = new Date().getMonth();
    return m === 11 || m === 0;
  })();
  /* A point on the roof's curve: t = 0 at the eave, 1 at the tip. */
  function bez(a, c, b, t) { return (1 - t) * (1 - t) * a + 2 * (1 - t) * t * c + t * t * b; }

  /* The castle, standing on y=600; mono = one class for its reflection. */
  function castle(mono) {
    function k(c) { return mono || c; }
    var s = "";
    function roof(cx, y, w, h) {
      var d = '<path' + cls(k("s-roof")) + ' d="M' + n(cx - w / 2 - 6) + " " + y + "Q" + n(cx - w * 0.28) + " " + n(y - h * 0.45) + " " + cx + " " + (y - h) +
        "Q" + n(cx + w * 0.28) + " " + n(y - h * 0.45) + " " + n(cx + w / 2 + 6) + " " + y + 'Z"/>';
      if (!mono) d += '<path class="s-roof-lit" d="M' + cx + " " + (y - h) + "Q" + n(cx + w * 0.28) + " " + n(y - h * 0.45) + " " + n(cx + w / 2 + 6) + " " + y +
        "H" + n(cx + w * 0.12) + "Q" + n(cx + w * 0.1) + " " + n(y - h * 0.45) + " " + cx + " " + (y - h) + 'Z"/>';
      if (WINTER && !mono) {
        // a cap of snow over the top of the roof, its lower edge in soft scallops
        var t = 0.6, lx = bez(cx - w / 2 - 6, cx - w * 0.28, cx, t), ly = bez(y, y - h * 0.45, y - h, t), rx = 2 * cx - lx;
        var step = (rx - lx) / 3, dip = Math.max(3, h * 0.05);
        d += '<path class="s-snowcap" d="M' + cx + " " + (y - h) + "Q" + n(cx - w * 0.06) + " " + n(ly - h * 0.18) + " " + n(lx) + " " + n(ly) +
          "q" + n(step / 2) + " " + n(dip) + " " + n(step) + " 0q" + n(step / 2) + " " + n(dip * 1.4) + " " + n(step) + " 0q" + n(step / 2) + " " + n(dip) + " " + n(step) + " 0" +
          "Q" + n(cx + w * 0.06) + " " + n(ly - h * 0.18) + " " + cx + " " + (y - h) + 'Z"/>';
      }
      return d;
    }
    function merlons(x0, x1, y) {
      var d = "";
      for (var x = x0; x < x1 - 4; x += 14) d += "M" + x + " " + y + "h8v-10h-8Z";
      var out = '<path' + cls(k("s-body")) + ' d="' + d + '"/>';
      if (WINTER && !mono) {
        var cap = "M" + x0 + " " + (y + 2) + "h" + (x1 - x0) + "v-4h" + (x0 - x1) + "Z";
        for (x = x0; x < x1 - 4; x += 14) cap += "M" + (x - 1) + " " + (y - 8) + "q5 -5 10 0v1h-10Z";
        out += '<path class="s-snowcap" d="' + cap + '"/>';
      }
      return out;
    }
    function tower(cx, top, w, roofH, flag) {
      var x = cx - w / 2, t = '<rect' + cls(k("s-body")) + ' x="' + x + '" y="' + top + '" width="' + w + '" height="' + (600 - top) + '"/>';
      if (!mono) t += '<rect class="s-lit" x="' + cx + '" y="' + top + '" width="' + w / 2 + '" height="' + (600 - top) + '"/>' +
        '<rect class="s-dim" x="' + x + '" y="' + top + '" width="' + n(w * 0.18) + '" height="' + (600 - top) + '"/>';
      t += '<rect' + cls(k("s-body")) + ' x="' + (x - 5) + '" y="' + (top - 6) + '" width="' + (w + 10) + '" height="10"/>';
      t += roof(cx, top - 4, w, roofH);
      if (flag) {
        var fy = top - 4 - roofH + 2;
        t += '<path' + cls(k("s-trim-line")) + ' d="M' + cx + " " + fy + 'v-46"/>' +
          '<path' + cls(k("s-flag")) + ' d="M' + cx + " " + (fy - 46) + "q" + 14 * flag + " -6 " + 28 * flag + " 2q" + (-12 * flag) + " 6 " + (-28 * flag) + ' 12Z"/>';
      }
      return t;
    }
    function turret(cx, top, w, h) {
      return '<path' + cls(k("s-body")) + ' d="M' + (cx - w / 2) + " " + (top + h) + "h" + w + "l-" + w / 2 + ' 22Z"/>' +
        '<rect' + cls(k("s-body")) + ' x="' + (cx - w / 2) + '" y="' + top + '" width="' + w + '" height="' + h + '"/>' + roof(cx, top, w, n(w * 1.7));
    }
    function win(x, y, w, h, lit) {
      var c = mono || (lit ? "s-win" : "s-dark-win");
      var halo = lit && !mono ? '<circle class="s-win-halo" cx="' + n(x + w / 2) + '" cy="' + n(y + h / 2) + '" r="16"/>' : "";
      return halo + '<rect' + cls(c) + ' x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + w / 2 + '"/>';
    }
    // the rock it stands on, low walls with battlements
    s += '<path' + cls(k("s-rock")) + ' d="M880 640Q900 600 950 598L1380 596Q1420 610 1440 640Z"/>';
    if (WINTER && !mono) s += '<path class="s-snowcap" d="M890 622Q904 600 950 597L1380 595Q1412 605 1428 624Q1392 610 1300 608Q1150 614 1000 608Q930 608 890 622Z"/>';
    s += '<rect' + cls(k("s-body")) + ' x="900" y="520" width="90" height="80"/>' + merlons(900, 990, 520);
    s += '<rect' + cls(k("s-body")) + ' x="1290" y="490" width="80" height="110"/>' + merlons(1290, 1370, 490);
    // towers and the keep
    s += tower(1005, 410, 62, 120, -1) + tower(1272, 392, 70, 130) + tower(1340, 470, 36, 60) + tower(1140, 300, 124, 160, 1);
    // the keep's half-timbered top storey
    s += '<rect' + cls(k("s-timber")) + ' x="1078" y="300" width="124" height="58"/>';
    if (!mono) s += '<path class="s-beams" d="M1078 300h124M1078 358h124M1100 300v58M1140 300v58M1180 300v58M1100 300l40 58M1140 300l40 58M1180 300l22 30"/>';
    // hanging turrets
    s += turret(1074, 380, 26, 46) + turret(1210, 430, 24, 40) + turret(1238, 300, 22, 34);
    // the gatehouse
    s += '<rect' + cls(k("s-body")) + ' x="1092" y="528" width="98" height="72"/>' + merlons(1092, 1190, 528);
    s += '<path' + cls(k("s-gate")) + ' d="M1118 600v-34q0-22 23-34q23 12 23 34v34Z"/>';
    if (!mono) s += '<path class="s-grille" d="M1124 600v-30M1131 600v-34M1141 600v-38M1151 600v-34M1158 600v-30"/>';
    // windows and arrow slits
    [[1104, 380, 1], [1128, 380, 0], [1152, 380, 1], [1176, 380, 0], [1110, 430, 0], [1150, 440, 1], [1124, 480, 1], [1170, 480, 0]]
      .forEach(function (o) { s += win(o[0], o[1], 10, 20, o[2]); });
    [[994, 450, 1], [1012, 450, 0], [1000, 500, 0], [1262, 430, 1], [1280, 430, 1], [1268, 490, 0], [1306, 520, 1], [1334, 500, 0], [918, 550, 0], [950, 550, 1]]
      .forEach(function (o) { s += win(o[0], o[1], 9, 17, o[2]); });
    [[1003, 545], [1270, 545], [1338, 520], [1205, 455], [1072, 400]].forEach(function (o) {
      s += '<rect' + cls(k("s-dark-win")) + ' x="' + o[0] + '" y="' + o[1] + '" width="3" height="14"/>';
    });
    return s;
  }

  /* Falling snow in three layers, near ones bigger and faster. Each layer is drawn twice,
     900 apart, and slides down by 900 (css/style.css): the loop has no seam. */
  function snowfall(r) {
    var s = '<g class="s-snow" aria-hidden="true">';
    [[44, 1.3, 2.1, 0.55, 76], [30, 2.1, 3.1, 0.75, 52], [16, 3.1, 4.4, 0.9, 34]].forEach(function (L) {
      var flakes = "";
      for (var i = 0; i < L[0]; i++) {
        flakes += '<circle cx="' + Math.round(r() * 1600) + '" cy="' + Math.round(r() * 900) + '" r="' + n(L[1] + r() * (L[2] - L[1])) + '"/>';
      }
      s += '<g class="s-snow-fall" opacity="' + L[3] + '" style="animation-duration:' + L[4] + 's"><g>' + flakes + '</g><g transform="translate(0 -900)">' + flakes + "</g></g>";
    });
    return s + "</g>";
  }

  function hero() {
    var r = rng(7), i, id = "sc" + (++sid), s = "";
    s += '<svg class="scene" viewBox="0 0 1600 900" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false"><defs>' +
      '<linearGradient id="' + id + 'sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="s-sky0"/><stop offset=".6" class="s-sky1"/><stop offset="1" class="s-sky2"/></linearGradient>' +
      '<linearGradient id="' + id + 'wt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="s-water0"/><stop offset=".4" class="s-water1"/><stop offset="1" class="s-water2"/></linearGradient>' +
      '<radialGradient id="' + id + 'gl"><stop offset="0" class="s-glow"/><stop offset="1" class="s-glow-out"/></radialGradient>' +
      '<linearGradient id="' + id + 'fd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>' +
      '<mask id="' + id + 'rf" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="900"><rect y="640" width="1600" height="260" fill="url(#' + id + 'fd)"/></mask>' +
      '<linearGradient id="' + id + 'sh" x1="0" x2="1"><stop offset="0" class="s-shade" stop-opacity=".9"/><stop offset=".55" class="s-shade" stop-opacity=".4"/><stop offset="1" class="s-shade" stop-opacity="0"/></linearGradient></defs>';
    s += '<rect width="1600" height="900" fill="url(#' + id + 'sky)"/>';
    // the moon at dusk, a pale sun in the morning
    s += '<circle cx="1180" cy="250" r="330" fill="url(#' + id + 'gl)"/><circle class="s-disc" cx="1180" cy="250" r="104"/>';
    s += '<path class="s-hill-far" d="M600 640Q760 510 900 560T1250 510T1600 560V640Z"/>';
    s += '<path class="s-hill-near" d="M0 640Q200 560 420 600T820 580V640Z"/>';
    s += castle();
    s += '<rect y="638" width="1600" height="262" fill="url(#' + id + 'wt)"/>';
    s += '<g mask="url(#' + id + 'rf)"><g class="s-refl-g" transform="translate(0 1278) scale(1 -1)">' + castle("s-refl") + "</g></g>";
    // the stone causeway to the gate
    s += '<path class="s-bridge" d="M380 900Q820 700 1080 640L1200 640Q1000 730 820 900Z"/>';
    s += '<path class="s-edge" d="M380 900Q820 700 1080 640M0 680H1600"/>';
    // drifting mist
    s += '<g class="s-mist">';
    for (i = 0; i < 7; i++) {
      s += '<ellipse class="s-fog" cx="' + Math.round(600 + r() * 1000) + '" cy="' + (400 + i * 55) + '" rx="' + Math.round(420 + r() * 300) +
        '" ry="' + Math.round(22 + r() * 20) + '" opacity="' + n(0.75 + r() * 0.5) + '" style="animation-delay:-' + n(r() * 30) + 's"/>';
    }
    s += "</g>";
    // a soft wash behind the title
    s += '<rect class="s-wash" width="840" height="900" fill="url(#' + id + 'sh)"/>';
    if (WINTER) s += snowfall(r);
    return s + "</svg>";
  }

  /* ---------- Bands under page headers and above the footer ---------- */

  function strip(kind) {
    var r = rng(kind === "footer" ? 5 : 23), s;
    if (kind === "footer") {
      s = '<svg class="scene" viewBox="0 0 1600 90" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">';
      s += '<path class="s-foot-far" d="M0 90V52Q200 30 420 46T860 40T1300 34T1600 44V90Z"/>';
      s += '<path class="s-foot-near" d="' + pines(r, -20, 1620, 94, [22, 40], function () { return 40; }) + 'M0 90V70Q400 60 800 72T1600 66V90Z"/>';
      return s + "</svg>";
    }
    // inner pages: misty hills, a far castle, the mist settling onto the page
    s = '<svg class="scene" viewBox="0 0 1600 200" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">';
    s += '<path class="s-hill-far" d="M0 200V128Q220 96 460 116T920 98T1380 104T1600 92V200Z"/>';
    s += '<g class="s-body"><path d="M1290 110V64h12v-14l10-28 10 28v14h12v46Z"/><path d="M1270 110V80l8-20 8 20v30Z"/><path d="M1340 110V74l7-18 7 18v36Z"/></g>';
    s += '<rect class="s-win" x="1310" y="72" width="4" height="8" rx="2"/>';
    s += '<path class="s-hill-near" d="M0 200V150Q300 126 620 144T1240 132T1600 142V200Z"/>';
    s += '<ellipse class="s-fog" cx="900" cy="150" rx="900" ry="26"/>';
    s += '<path class="s-page" d="M0 200V176Q400 160 800 172T1600 168V200Z"/>';
    return s + "</svg>";
  }

  /* ---------- Story covers ---------- */

  var PAL = {
    epic: { sky: ["#2a1b2c", "#c27a3a"], orb: "#f7cf7a", land: ["#6a3a28", "#43241b", "#24140f"] },
    fairy: { sky: ["#111f3b", "#4a6c9a"], orb: "#f3ecd2", land: ["#2f5468", "#1e3a48", "#10232c"] },
    dark: { sky: ["#110c18", "#4a3252"], orb: "#ddd2e3", land: ["#2c2036", "#1b1424", "#0d0912"] },
    myth: { sky: ["#0a1d27", "#2f7378"], orb: "#e6f3ef", land: ["#1d4b53", "#12333a", "#081b20"] }
  };
  /* Extra skies for each genre: a story picks one of PAL + VARIANTS by its seed, so cards of one
     genre that stand side by side do not repeat (dawn, dusk, night, a red or a cold moon). */
  var VARIANTS = {
    epic: [{ sky: ["#1d1a33", "#b4583e"], orb: "#ffd9a0", land: ["#55304a", "#36203a", "#1c1120"] },
      { sky: ["#3a2a1c", "#e3a64e"], orb: "#fff1c4", land: ["#7a5530", "#4c3320", "#271a10"] }],
    fairy: [{ sky: ["#1f1638", "#7b5f9e"], orb: "#fbe7c6", land: ["#45406b", "#2c2a4a", "#16152a"] },
      { sky: ["#0f2a2a", "#4f8a74"], orb: "#f4f1d0", land: ["#2c5a4c", "#1d3e35", "#0f221d"] }],
    dark: [{ sky: ["#170a0d", "#5e2430"], orb: "#e9a08e", land: ["#3a1c24", "#251218", "#12080b"] },
      { sky: ["#0b1118", "#34495a"], orb: "#d8e4ec", land: ["#22303c", "#151f28", "#0a1015"] }],
    myth: [{ sky: ["#101634", "#4b5ba0"], orb: "#e8ecff", land: ["#2c3768", "#1c2448", "#0e1228"] },
      { sky: ["#1e1a10", "#8a7a3e"], orb: "#fff4cf", land: ["#4f4a2c", "#34301c", "#1a180e"] }]
  };
  /* Spreads neighbouring seeds (101, 102, …) far apart: the generator's first numbers for close seeds are close too. */
  function mix(seed) {
    var h = Math.imul(Math.abs(Math.floor(seed)) + 1, 2654435761);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return (h ^ (h >>> 16)) >>> 0;
  }
  /* Which of its genre's looks a cover gets: { sky: number of PAL + VARIANTS, flip: 0 or 1 }.
     tools/covers.mjs draws one link-preview picture per look, tools/build-pages.mjs picks by it. */
  function look(genre, seed) {
    var skies = 1 + (VARIANTS[genre] || VARIANTS.epic).length;
    return { sky: Math.abs(Math.floor(seed)) % skies, flip: (mix(seed) >>> 4) & 1 };
  }
  var uid = 0;

  function landmark(genre, x, y, u, fill) {
    function R(a, b, w, h) { return '<rect x="' + n(x + a * u) + '" y="' + n(y + b * u) + '" width="' + n(w * u) + '" height="' + n(h * u) + '"/>'; }
    function P(pts) { return '<polygon points="' + pts.map(function (p) { return n(x + p[0] * u) + "," + n(y + p[1] * u); }).join(" ") + '"/>'; }
    var glow = '<g fill="#f6c266">', s = '<g fill="' + fill + '">';
    if (genre === "epic") {
      s += R(-28, -22, 56, 26) + R(-9, -50, 18, 30) + P([[-12, -50], [0, -74], [12, -50]]) +
        R(-30, -36, 12, 16) + P([[-33, -36], [-24, -54], [-15, -36]]) + R(18, -40, 12, 20) + P([[15, -40], [24, -60], [33, -40]]);
      glow += R(-2.5, -42, 5, 7) + R(-18, -14, 4, 6) + R(13, -14, 4, 6);
    } else if (genre === "fairy") {
      s += R(-18, -20, 36, 24) + P([[-24, -19], [0, -40], [24, -19]]) + R(8, -38, 6, 12);
      glow += R(-6, -13, 9, 8);
      s += '</g><path d="M' + n(x + 11 * u) + " " + n(y - 42 * u) + "q" + n(-6 * u) + " " + n(-8 * u) + " 0 " + n(-14 * u) + "t0 " + n(-14 * u) +
        '" fill="none" stroke="#f3ecd2" stroke-width="' + n(1.6 * u) + '" stroke-linecap="round" opacity=".45"/><g fill="' + fill + '">';
    } else if (genre === "dark") {
      s += R(-8, -62, 16, 66) + P([[-11, -62], [0, -88], [11, -62]]) + R(8, -26, 28, 30) + P([[6, -26], [22, -40], [38, -26]]);
      glow += '<path d="M' + n(x - 4 * u) + " " + n(y - 44 * u) + "v" + n(-6 * u) + "a" + n(4 * u) + " " + n(4 * u) + " 0 0 1 " + n(8 * u) + " 0v" + n(6 * u) + 'z" opacity=".85"/>';
    } else {
      [[-30, 30, 9], [-12, 44, 11], [8, 36, 10], [26, 26, 8]].forEach(function (st) {
        s += '<path d="M' + n(x + st[0] * u) + " " + n(y + 4 * u) + "v" + n(-st[1] * u) + "q" + n(st[2] / 2 * u) + " " + n(-6 * u) + " " + n(st[2] * u) + " 0v" + n(st[1] * u) + 'z"/>';
      });
    }
    return s + "</g>" + glow + "</g>";
  }

  function cover(genre, seed, W, H) {
    W = W || 400; H = H || 220;
    var h = mix(seed), all = [PAL[genre] || PAL.epic].concat(VARIANTS[genre] || VARIANTS.epic);
    var pal = all[look(genre, seed).sky], flip = look(genre, seed).flip, r = rng(h % 2147483000 + W), u = H / 220, id = "jj" + (++uid), s = "", i;
    r(); r();
    // mirrored covers keep the sun or moon and the landmark on the other side
    function X(v) { return flip ? W - v : v; }
    s += '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">';
    s += '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + pal.sky[0] + '"/><stop offset="1" stop-color="' + pal.sky[1] + '"/></linearGradient>';
    if (genre === "dark") {
      s += '<mask id="' + id + 'm"><rect width="' + W + '" height="' + H + '" fill="#fff"/><circle cx="' + n(X(W * 0.78) + (flip ? -9 : 9) * u) + '" cy="' + n(H * 0.22 - 5 * u) + '" r="' + n(18 * u) + '" fill="#000"/></mask>';
    }
    // haze over the horizon: the same mist as the castle scene
    s += '<linearGradient id="' + id + 'h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3e9f0" stop-opacity="0"/>' +
      '<stop offset=".55" stop-color="#f3e9f0" stop-opacity=".22"/><stop offset="1" stop-color="#f3e9f0" stop-opacity="0"/></linearGradient>';
    s += "</defs>";
    s += '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + ')"/>';

    // sky: stars, sun or moon, aurora
    if (genre !== "epic") {
      s += '<g fill="#fff">';
      var stars = genre === "fairy" ? 40 : 18;
      for (i = 0; i < stars * (W / 400); i++) {
        s += '<circle cx="' + n(r() * W) + '" cy="' + n(r() * H * 0.55) + '" r="' + n((0.5 + r() * 1.1) * u) + '" opacity="' + n(0.3 + r() * 0.6) + '"/>';
      }
      s += "</g>";
    }
    if (genre === "epic") {
      s += '<circle cx="' + n(X(W * 0.74)) + '" cy="' + n(H * 0.6) + '" r="' + n(52 * u) + '" fill="' + pal.orb + '" opacity=".18"/>';
      s += '<circle cx="' + n(X(W * 0.74)) + '" cy="' + n(H * 0.6) + '" r="' + n(30 * u) + '" fill="' + pal.orb + '"/>';
    } else if (genre === "fairy") {
      s += '<circle cx="' + n(X(W * 0.78)) + '" cy="' + n(H * 0.24) + '" r="' + n(34 * u) + '" fill="' + pal.orb + '" opacity=".12"/>';
      s += '<circle cx="' + n(X(W * 0.78)) + '" cy="' + n(H * 0.24) + '" r="' + n(19 * u) + '" fill="' + pal.orb + '"/>';
    } else if (genre === "dark") {
      s += '<circle cx="' + n(X(W * 0.78)) + '" cy="' + n(H * 0.22) + '" r="' + n(17 * u) + '" fill="' + pal.orb + '" mask="url(#' + id + 'm)"/>';
    } else {
      ["#8fe6c4", "#5fc7b0", "#b6f0dc"].forEach(function (c, k) {
        var y0 = H * (0.16 + k * 0.1), d = "M" + -20 + " " + n(y0);
        for (var x = 0; x <= W + 40; x += W / 4) d += "Q" + n(x + W / 8) + " " + n(y0 + (r() - 0.5) * 50 * u) + " " + n(x + W / 4) + " " + n(y0);
        s += '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="' + n((10 - k * 2) * u) + '" stroke-linecap="round" opacity="' + (0.32 - k * 0.07) + '"/>';
      });
    }

    // three layers of land; the middle one has a flat shoulder for the landmark
    var mark = null;
    pal.land.forEach(function (fill, k) {
      var base = H * (0.6 + k * 0.13), amp = H * (0.11 - k * 0.03), pts = [], step = W * 1.2 / 5;
      for (i = 0; i < 6; i++) pts.push([-W * 0.1 + i * step, base + (r() - 0.5) * 2 * amp]);
      if (k === 1) {
        var at = 1 + (h >>> 5) % 3;
        pts[at][1] = pts[at + 1][1] = base - amp * 0.7;
        mark = [(pts[at][0] + pts[at + 1][0]) / 2, base - amp * 0.7 + 2 * u, fill];
      }
      s += '<path d="' + ridge(pts, H + 2) + '" fill="' + fill + '"/>';
      if (k === 1) s += landmark(genre, mark[0], mark[1], u, fill);
      // a band of mist in front of the far and the middle layer
      if (k < 2) {
        s += '<ellipse cx="' + n(W * (0.3 + r() * 0.4)) + '" cy="' + n(base + amp * 0.4) + '" rx="' + n(W * 0.62) + '" ry="' + n((9 - k * 2) * u) +
          '" fill="#f3e9f0" opacity="' + (k ? 0.13 : 0.18) + '"/>';
        s += '<ellipse cx="' + n(W * (0.1 + r() * 0.3)) + '" cy="' + n(base + amp * 0.9) + '" rx="' + n(W * 0.4) + '" ry="' + n(5 * u) + '" fill="#f3e9f0" opacity=".1"/>';
      }
      if (k === 0) s += '<rect y="' + n(H * 0.36) + '" width="' + W + '" height="' + n(H * 0.42) + '" fill="url(#' + id + 'h)"/>';
    });

    // trees on the nearest layer
    var front = pal.land[2], fy = H * 0.86 + 6 * u, d = "";
    var count = Math.round(5 * W / 400);
    for (i = 0; i < count; i++) {
      var tx = (i + 0.2 + r() * 0.6) * W / count, th = (28 + r() * 26) * u;
      if (Math.abs(tx - mark[0]) < 50 * u) continue;
      if (genre === "fairy") {
        s += '<rect x="' + n(tx - 1.5 * u) + '" y="' + n(fy - th * 0.6) + '" width="' + n(3 * u) + '" height="' + n(th * 0.6) + '" fill="' + front + '"/>';
        s += '<circle cx="' + n(tx) + '" cy="' + n(fy - th * 0.7) + '" r="' + n(th * 0.32) + '" fill="' + front + '"/>';
      } else if (genre === "dark") {
        var b = "M" + n(tx) + " " + n(fy) + "v" + n(-th) + "M" + n(tx) + " " + n(fy - th * 0.55) + "l" + n(-th * 0.3) + " " + n(-th * 0.3) +
          "M" + n(tx) + " " + n(fy - th * 0.7) + "l" + n(th * 0.28) + " " + n(-th * 0.26) + "M" + n(tx - th * 0.18) + " " + n(fy - th * 0.73) + "l" + n(-th * 0.06) + " " + n(-th * 0.16);
        s += '<path d="' + b + '" fill="none" stroke="' + front + '" stroke-width="' + n(2.2 * u) + '" stroke-linecap="round"/>';
      } else {
        d += pine(tx, fy, th * 1.2);
      }
    }
    if (d) s += '<path d="' + d + '" fill="' + front + '"/>';
    return s + "</svg>";
  }

  /* ---------- About page: a forest growing out of an open book ---------- */

  function book() {
    var r = rng(41), s = "";
    s += '<svg viewBox="0 0 600 480" aria-hidden="true" focusable="false">';
    s += '<circle cx="300" cy="235" r="210" fill="var(--mist)"/>';
    s += '<circle cx="420" cy="112" r="30" fill="var(--glow)" opacity=".2"/><circle cx="420" cy="112" r="18" fill="var(--glow)"/>';
    s += '<g fill="var(--glow)" opacity=".7"><circle cx="190" cy="120" r="2.2"/><circle cx="240" cy="86" r="1.6"/><circle cx="350" cy="70" r="2"/><circle cx="470" cy="190" r="1.6"/><circle cx="140" cy="200" r="1.6"/></g>';
    s += '<path d="M120 392L180 300 230 330 300 236 360 318 410 282 480 392z" fill="var(--sage)"/>';
    s += '<g fill="var(--forest)"><rect x="276" y="300" width="48" height="60"/><rect x="290" y="246" width="20" height="60"/><polygon points="286,248 300,206 314,248"/>' +
      '<rect x="262" y="282" width="16" height="78"/><polygon points="258,284 270,252 282,284"/><rect x="322" y="276" width="16" height="84"/><polygon points="318,278 330,242 342,278"/></g>';
    s += '<g fill="var(--glow)"><rect x="297" y="262" width="6" height="10" rx="3"/><rect x="267" y="300" width="5" height="9" rx="2.5"/><rect x="327" y="296" width="5" height="9" rx="2.5"/><rect x="294" y="330" width="12" height="30" rx="6" opacity=".9"/></g>';
    s += '<path fill="var(--forest)" d="' + pines(r, 150, 262, 392, [16, 26], function () { return 70; }) + pines(r, 346, 460, 392, [16, 26], function () { return 70; }) + '"/>';
    // the book
    s += '<path d="M300 402C240 372 150 368 80 386V430C150 414 240 420 300 452Z" fill="var(--page)" stroke="var(--line)" stroke-width="2"/>';
    s += '<path d="M300 402C360 372 450 368 520 386V430C450 414 360 420 300 452Z" fill="var(--page)" stroke="var(--line)" stroke-width="2"/>';
    s += '<path d="M70 392V440C150 424 240 430 300 462C360 430 450 424 530 440V392" fill="none" stroke="var(--forest)" stroke-width="8" stroke-linejoin="round"/>';
    s += '<path d="M300 404V452" stroke="var(--line)" stroke-width="3"/>';
    s += '<g fill="none" stroke="var(--line)" stroke-width="3" stroke-linecap="round"><path d="M112 406q70-14 150 6M112 420q70-12 150 8M338 412q80-20 150-6M338 426q80-18 150-6"/></g>';
    return s + "</svg>";
  }

  function divider() {
    return '<svg viewBox="0 0 160 20" aria-hidden="true" focusable="false"><path d="M0 10H60M100 10H160" stroke="currentColor" stroke-width="1.5"/>' +
      '<path d="M80 1l3 6 6 3-6 3-3 6-3-6-6-3 6-3z" fill="currentColor"/><circle cx="66" cy="10" r="2" fill="currentColor"/><circle cx="94" cy="10" r="2" fill="currentColor"/></svg>';
  }

  window.JOJO_ART = { hero: hero, strip: strip, cover: cover, look: look, book: book, divider: divider };
})();
