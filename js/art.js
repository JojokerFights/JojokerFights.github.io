/*
 * Illustrations, drawn as SVG strings. Every picture is generated from a seed,
 * so it looks the same on every visit.
 *   JOJO_ART.hero()                - the home page twilight forest with the castle
 *   JOJO_ART.strip(kind)           - a band of forest: "page" (bottom of a night band) or "footer"
 *   JOJO_ART.cover(genre, seed, W, H, pick) - a cover for a story card or the reading page: the one its
 *                                    author picked ("<genre>-<scene><sky>"), a classic's own scene
 *                                    (seed = its number) or one of its genre's scenes
 *   JOJO_ART.look(genre, seed)     - which of its genre's scenes and skies a cover gets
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

  /* ---------- Story covers ----------
     A cover is a scene in one of its genre's three skies. A reader's story gets scene and sky from
     its seed (look); every classic has a scene of its own, drawn after its plot (CLASSICS).
     Scenes are drawn on a stage 400 wide and 220 high. Wider covers (the reading page) keep the
     height and show more of the land on both sides: from c.A to c.B. On a wide screen the top and
     the bottom are cut off, so what matters stays between y=45 and y=175. */

  var GLOW = "#f6c266";
  var SKIES = {
    epic: [{ sky: ["#2a1b2c", "#c27a3a"], orb: "#f7cf7a", land: ["#6a3a28", "#43241b", "#24140f"] },
      { sky: ["#1d1a33", "#b4583e"], orb: "#ffd9a0", land: ["#55304a", "#36203a", "#1c1120"] },
      { sky: ["#35566e", "#e8c48a"], orb: "#fff4d2", land: ["#64798a", "#3f5363", "#1f2d38"] }],
    fairy: [{ sky: ["#111f3b", "#4a6c9a"], orb: "#f3ecd2", land: ["#2f5468", "#1e3a48", "#10232c"] },
      { sky: ["#2a1a48", "#b0729e"], orb: "#fbe7c6", land: ["#5d4680", "#3a2d58", "#1c1631"] },
      { sky: ["#1b4a48", "#a9c88a"], orb: "#fbf6d6", land: ["#4c8468", "#2b5a48", "#123029"] }],
    dark: [{ sky: ["#110c18", "#5c4168"], orb: "#ddd2e3", land: ["#2c2036", "#1b1424", "#0d0912"] },
      { sky: ["#170a0d", "#7a2a34"], orb: "#efa48f", land: ["#3f1c25", "#271218", "#12080b"] },
      { sky: ["#0b1118", "#46606e"], orb: "#d8e4ec", land: ["#28394a", "#17232c", "#0a1015"] }],
    myth: [{ sky: ["#0a1d27", "#2f7378"], orb: "#e6f3ef", land: ["#1d4b53", "#12333a", "#081b20"] },
      { sky: ["#101634", "#5a63ad"], orb: "#e8ecff", land: ["#2f3a72", "#1c2448", "#0e1228"] },
      { sky: ["#3a2416", "#d09a52"], orb: "#fff4cf", land: ["#7d5630", "#4d341f", "#251910"] }]
  };

  /* Spreads neighbouring seeds (101, 102, …) far apart: the generator's first numbers for close seeds are close too. */
  function mix(seed) {
    var h = Math.imul(Math.abs(Math.floor(seed)) + 1, 2654435761);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return (h ^ (h >>> 16)) >>> 0;
  }

  /* The pen of one cover: collects shapes in c.s. p = its colours, A and B = the left and right edge. */
  function pen(r, A, B, p, id) {
    var c = { s: "", r: r, A: A, B: B, p: p, id: id };
    function op(o) { return o === undefined ? "" : ' opacity="' + o + '"'; }
    c.path = function (fill, d, o) { c.s += '<path fill="' + fill + '" d="' + d + '"' + op(o) + "/>"; };
    c.line = function (stroke, w, d, o) {
      c.s += '<path fill="none" stroke="' + stroke + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round" d="' + d + '"' + op(o) + "/>";
    };
    c.dot = function (fill, x, y, rad, o) { c.s += '<circle fill="' + fill + '" cx="' + n(x) + '" cy="' + n(y) + '" r="' + n(rad) + '"' + op(o) + "/>"; };
    c.oval = function (fill, x, y, rx, ry, o) {
      c.s += '<ellipse fill="' + fill + '" cx="' + n(x) + '" cy="' + n(y) + '" rx="' + n(rx) + '" ry="' + n(ry) + '"' + op(o) + "/>";
    };
    /* Shapes drawn around (0, 0), put at (x, y) and scaled; a negative sx turns them round. */
    c.at = function (x, y, k, draw, sx) {
      c.s += '<g transform="translate(' + n(x) + " " + n(y) + ") scale(" + (sx || 1) * k + " " + k + ')">';
      draw();
      c.s += "</g>";
    };
    /* A soft light: the colour fades out to the edge. */
    c.light = function (color, x, y, rad, o) {
      var g = id + "g" + (++c.g);
      c.s += '<radialGradient id="' + g + '"><stop offset="0" stop-color="' + color + '"/><stop offset="1" stop-color="' + color + '" stop-opacity="0"/></radialGradient>';
      c.dot("url(#" + g + ")", x, y, rad, o);
    };
    c.g = 0;
    c.sky = function (top, bottom) {
      c.s += '<linearGradient id="' + id + 's" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + (top || p.sky[0]) + '"/><stop offset="1" stop-color="' + (bottom || p.sky[1]) + '"/></linearGradient>';
      c.path("url(#" + id + "s)", "M" + n(A) + " 0H" + n(B) + "V220H" + n(A) + "Z");
    };
    c.stars = function (many, low) {
      var d = "", big = "";
      for (var i = 0; i < many * (B - A) / 400; i++) {
        var x = n(A + r() * (B - A)), y = n(r() * (low || 110));
        if (i % 5) d += "M" + x + " " + y + "h0"; else big += "M" + x + " " + y + "h0";
      }
      c.line("#fff", 1.3, d, 0.55);
      c.line("#fff", 2.3, big, 0.85);
    };
    c.orb = function (x, y, rad, o) {
      c.light(p.orb, x, y, rad * 2.6, 0.4);
      c.dot(p.orb, x, y, rad, o);
    };
    c.moon = function (x, y, rad) { // a crescent
      c.light(p.orb, x, y, rad * 3, 0.28);
      c.path(p.orb, "M" + n(x + rad * 0.3) + " " + n(y - rad) + "A" + rad + " " + rad + " 0 1 0 " + n(x + rad) + " " + n(y + rad * 0.3) + "A" + n(rad * 0.85) + " " + n(rad * 0.85) + " 0 0 1 " + n(x + rad * 0.3) + " " + n(y - rad) + "Z");
    };
    c.hills = function (fill, y, amp) {
      var pts = [], many = Math.round((B - A) / 90) + 1;
      for (var i = 0; i <= many; i++) pts.push([A - 20 + i * (B - A + 40) / many, y + (r() - 0.5) * 2 * amp]);
      c.path(fill, ridge(pts, 222));
    };
    /* A mountain range; snow = the colour of its caps. */
    c.peaks = function (fill, y, h, snow) {
      var d = "M" + n(A - 60) + " 222", caps = "", x = A - 60;
      while (x < B + 60) {
        var w = 70 + r() * 60, t = h * (0.6 + r() * 0.5), m = x + w * (0.4 + r() * 0.2);
        d += "L" + n(x) + " " + y + "L" + n(m) + " " + n(y - t);
        var lx = m - (m - x) * 0.34, rx = m + (x + w * 0.9 - m) * 0.34, cy = y - t * 0.66;
        caps += "M" + n(m) + " " + n(y - t) + "L" + n(lx) + " " + n(cy) + "l" + n((m - lx) * 0.6) + " -4L" + n(m) + " " + n(cy + 6) + "l" + n((rx - m) * 0.4) + " -8L" + n(rx) + " " + n(cy) + "Z";
        x += w * 0.9;
      }
      c.path(fill, d + "L" + n(x) + " " + y + "V222Z");
      if (snow) c.path(snow, caps, 0.8);
    };
    c.mist = function (y, o) {
      c.oval("#f3e9f0", A + (B - A) * (0.2 + r() * 0.25), y, (B - A) * 0.45, 8, o || 0.16);
      c.oval("#f3e9f0", A + (B - A) * (0.6 + r() * 0.25), y + 7, (B - A) * 0.4, 6, (o || 0.16) * 0.7);
    };
    /* Trees in a row, except between x0 and x1 where the scene stands. */
    c.trees = function (kind, fill, y, h, gap, x0, x1) {
      var d = "";
      for (var x = A + r() * gap; x < B; x += gap * (0.7 + r() * 0.6)) {
        var t = h * (0.7 + r() * 0.6);
        if (x > x0 && x < x1) continue;
        if (kind === "pine") d += pine(x, y, t);
        else if (kind === "bare") c.bare(fill, x, y, t);
        else {
          d += "M" + n(x - 1.6) + " " + y + "v" + n(-t * 0.6) + "h3.2v" + n(t * 0.6) + "Z";
          c.dot(fill, x, y - t * 0.7, t * 0.32); c.dot(fill, x - t * 0.2, y - t * 0.55, t * 0.2);
        }
      }
      if (d) c.path(fill, d);
    };
    c.bare = function (fill, x, y, h) {
      c.line(fill, n(h * 0.06), "M" + n(x) + " " + y + "q" + n(h * 0.05) + " " + n(-h * 0.5) + " 0 " + n(-h));
      c.line(fill, n(h * 0.035), "M" + n(x + h * 0.02) + " " + n(y - h * 0.45) + "q" + n(-h * 0.2) + " " + n(-h * 0.08) + " " + n(-h * 0.32) + " " + n(-h * 0.34) + "m" + n(h * 0.32) + " " + n(h * 0.16) +
        "q" + n(h * 0.2) + " " + n(-h * 0.08) + " " + n(h * 0.28) + " " + n(-h * 0.3) + "m" + n(-h * 0.45) + " " + n(h * 0.355) + "l" + n(-h * 0.02) + " " + n(-h * 0.2) + "m" + n(h * 0.36) + " " + n(h * 0.03) + "l" + n(h * 0.16) + " " + n(-h * 0.02));
    };
    /* Rows of waves down to the bottom edge. */
    c.sea = function (fill, y, crest) {
      c.path(fill, "M" + n(A) + " " + y + "H" + n(B) + "V222H" + n(A) + "Z");
      for (var k = 0; k < 5; k++) {
        var d = "";
        for (var i = 0; i < (B - A) / 55; i++) d += "M" + n(A + r() * (B - A)) + " " + n(y + 6 + k * k * 4 + r() * 6) + "h" + n(10 + k * 5 + r() * 16);
        c.line(crest, 1.4, d, n(0.2 + k * 0.05));
      }
    };
    c.snow = function (many) {
      var d = "", big = "";
      for (var i = 0; i < many * (B - A) / 400; i++) {
        var x = n(A + r() * (B - A)), y = n(r() * 215);
        if (i % 3) d += "M" + x + " " + y + "h0"; else big += "M" + x + " " + y + "h0";
      }
      c.line("#fff", 2, d, 0.6);
      c.line("#fff", 3.6, big, 0.75);
    };
    /* Someone in a long cloak, h tall, standing at (x, y). */
    c.person = function (fill, x, y, h) {
      c.at(x, y, n(h / 40), function () {
        c.path(fill, "M-10 0Q-8 -20 -5 -29Q0 -33 5 -29Q8 -20 10 0Z");
        c.dot(fill, 0, -34.5, 5.2);
      });
    };
    c.house = function (fill, x, y, k) {
      c.at(x, y, k, function () {
        c.path(fill, "M-18 2V-20H-24L0 -42L8 -34.6V-44H14V-29L24 -20H18V2Z");
        c.path(GLOW, "M-8 -14h8v9h-8ZM6 -14h6v9h-6Z");
        c.line(fill, 1, "M-4 -14v9M-8 -9.5h8");
      });
    };
    c.birds = function (fill, x, y, k) {
      c.at(x, y, k || 1, function () { c.line(fill, 1.8, "M0 0q5 -6 9 0q4 -6 9 0M26 -12q4 -5 7 0q3 -5 7 0M34 8q4 -5 7 0q3 -5 7 0"); });
    };
    /* A dragon in flight, its head to the left, about 130 wide. */
    c.dragon = function (fill, x, y, k, sx) {
      c.at(x, y, k, function () {
        c.path(fill, "M-14 2Q-38 -22 -30 -58Q-20 -50 -12 -50Q-8 -40 0 -36Q-6 -22 2 0Z", 0.75);
        c.path(fill, "M-66 -8L-52 -17L-55 -26L-44 -17Q-32 -12 -22 -3Q-8 -8 8 -2Q30 4 44 16Q56 25 68 16L66 8L80 14L70 26Q56 36 38 25Q22 15 4 13Q-20 14 -34 2Q-42 -6 -48 -6L-63 -3Z");
        c.path(fill, "M-8 0Q-8 -40 26 -66Q26 -52 40 -48Q36 -38 48 -30Q36 -26 38 -14Q26 -14 22 4Z");
      }, sx);
    };
    return c;
  }

  /* Scenes readers' stories and clubs share, five for each genre. */
  // Authors pick covers by these positions ("dark-42" is kept in the database and checked in
  // firestore.rules): add new scenes at the end of a genre, never reorder them.
  var SCENES = {
    epic: [
      function castleOnHill(c, p) {
        c.sky(); c.orb(292, 108, 40); c.hills(p.land[0], 140, 14); c.mist(140);
        c.path(p.land[1], "M" + n(c.A) + " 222V176Q90 168 130 140Q180 118 236 142Q300 172 " + n(c.B) + " 166V222Z");
        c.path(p.land[1], "M132 146V104h8v-6h8v6h8v-6h6V74h-4l15 -30l15 30h-4v24h8v-6h8v6h7V84h-4l12 -26l12 26h-4v62Z");
        c.path(p.land[1], "M108 150V112h-4l11 -22l11 22h-4v38Z");
        c.path(GLOW, "M170 82h6v9h-6ZM112 118h5v8h-5ZM210 92h5v8h-5ZM146 116h5v8h-5ZM170 142v-14q5 -8 10 0v14Z");
        c.line(p.land[1], 1.5, "M173 46V32"); c.path("#c8432f", "M173 32l14 4l-14 5Z");
        c.mist(172, 0.12); c.trees("pine", p.land[2], 200, 44, 26, 150, 230); c.path(p.land[2], "M" + n(c.A) + " 222V196H" + n(c.B) + "V222Z");
      },
      function dragonAtSunset(c, p) {
        c.sky(); c.orb(170, 92, 62, 0.95); c.dragon(p.land[2], 190, 100, 1.25);
        c.peaks(p.land[0], 196, 60); c.mist(168); c.peaks(p.land[1], 214, 46); c.trees("pine", p.land[2], 222, 34, 17);
      },
      function longship(c, p) {
        c.sky(); c.orb(96, 112, 30); c.hills(p.land[0], 134, 8); c.sea(p.land[1], 140, p.orb);
        c.path(p.orb, "M66 144h60l-8 5h-44ZM78 154h38l-6 4h-26Z", 0.4);
        c.birds(p.land[2], 140, 56);
        c.line(p.land[2], 4, "M250 150V44");
        c.path("#efe0c0", "M204 58Q250 48 298 58Q308 92 296 124Q250 114 206 124Q216 92 204 58Z");
        c.path("#a8362a", "M223 54.5l18 -2q6 34 0 65l-18 2q8 -32 0 -65ZM262 52.5l18 2q8 34 0 65l-18 -2q6 -32 0 -65Z");
        c.path(p.land[2], "M168 118Q160 104 172 96Q184 96 180 106Q178 128 196 140H306Q326 130 326 100Q338 94 340 106Q340 146 312 166H200Q172 152 168 118Z");
        c.s += '<g stroke="' + p.land[2] + '" stroke-width="1.5">';
        for (var x = 206; x < 306; x += 17) c.dot(x % 2 ? "#a8362a" : "#d8a544", x, 143, 7);
        c.s += "</g>";
        c.line(p.land[2], 2, "M206 158l-14 22M236 160l-14 22M266 160l-14 22M296 160l-14 22");
        c.line(p.orb, 2, "M170 172q18 -8 36 0t36 0t36 0t36 0t36 0", 0.5);
      },
      function mountainPass(c, p) {
        c.sky(); c.stars(14, 70); c.orb(206, 70, 16); c.peaks(p.land[0], 180, 96, "#f4eee6");
        c.path(p.land[1], "M" + n(c.A) + " 222V130L-10 102L40 70L92 118L134 176L160 222Z"); c.path(p.land[1], "M" + n(c.B) + " 222V130L412 108L352 62L300 120L262 172L236 222Z");
        c.path("#f4eee6", "M40 70L92 118L70 108L56 112L42 96L22 104L12 88ZM352 62L300 120L322 108L336 114L352 92L372 102L384 87Z", 0.85);
        c.path("#f4eee6", "M150 222Q176 200 204 190Q226 178 204 168Q190 160 208 150Q204 162 224 168Q252 180 224 196Q206 208 214 222Z", 0.7);
        c.path(p.land[2], "M86 134V84h-4v-8h6v4h5v-4h6v4h5v-4h6v8h-4v62Z"); c.light("#ff9a3c", 96, 66, 34, 0.8); c.path("#ffc35a", "M90 76q-3 -10 6 -20q9 10 6 20Z");
        c.path(p.land[2], "M306 122V86h-3v-7h5v3h4v-3h5v3h4v-3h5v7h-3v26Z"); c.light("#ff9a3c", 315, 70, 28, 0.8); c.path("#ffc35a", "M310 79q-2 -8 5 -16q7 8 5 16Z");
        c.person(p.land[2], 196, 204, 22); c.person(p.land[2], 208, 201, 19); c.snow(26);
      },
      function campAtDawn(c, p) {
        c.sky(p.sky[1], p.orb); c.hills(p.land[0], 128, 12); c.mist(132, 0.3); c.hills(p.land[1], 164, 6);
        [[60, 1, "#a8362a"], [142, 0.8, "#e9d9b8"], [330, 1.05, "#2f5f86"], [262, 0.75, "#e9d9b8"], [-60, 0.9, "#2f5f86"], [450, 0.9, "#a8362a"], [-150, 0.8, "#e9d9b8"], [540, 0.8, "#e9d9b8"]].forEach(function (t) {
          c.at(t[0], 178, t[1], function () {
            c.path(t[2], "M-36 0L0 -56L36 0Z"); c.path("#000", "M0 -56L36 0H10Z", 0.2); c.path(p.land[2], "M0 -40L9 0H-9Z");
            c.line(p.land[2], 1.5, "M0 -56v-16"); c.path(t[2], "M0 -72l16 4l-16 5Z");
          });
        });
        for (var x = Math.ceil(c.A / 26) * 26; x < c.B; x += 26) {
          var h = 60 + c.r() * 40;
          c.line(p.land[2], 1.8, "M" + x + " 214V" + n(214 - h)); c.path(p.land[2], "M" + (x - 3) + " " + n(214 - h) + "l3 -12l3 12Z");
        }
        c.line(p.land[2], 3, "M200 214V38"); c.path("#a8362a", "M201 40Q226 50 252 40V84Q240 94 226 86Q212 80 201 90Z"); c.path("#f0c766", "M226 52l4 8l9 1l-7 6l2 9l-8 -5l-8 5l2 -9l-7 -6l9 -1Z");
        c.path(p.land[2], "M" + n(c.A) + " 222V204Q200 192 " + n(c.B) + " 206V222Z");
      }
    ],
    fairy: [
      function cottage(c, p) {
        c.sky(); c.stars(30); c.orb(312, 62, 22); c.hills(p.land[0], 138, 14); c.mist(142); c.trees("round", p.land[1], 168, 52, 30, 90, 220); c.hills(p.land[1], 168, 5);
        c.light(GLOW, 150, 150, 70, 0.45); c.house(p.land[2], 150, 172, 1.7);
        c.line("#f3ecd2", 3.5, "M168 94q-12 -12 0 -24t0 -28", 0.4);
        c.path(GLOW, "M136 222Q150 196 144 176H154Q166 196 176 222Z", 0.25);
        c.trees("round", p.land[2], 206, 46, 44, 96, 226); c.path(p.land[2], "M" + n(c.A) + " 222V204Q60 194 132 204L128 222ZM180 222L172 204Q300 192 " + n(c.B) + " 206V222Z");
      },
      function mushrooms(c, p) {
        c.sky(); c.trees("round", p.land[0], 190, 120, 34); c.mist(150, 0.2); c.hills(p.land[1], 178, 6);
        [[210, 190, 1.25, "#c8443a"], [120, 194, 0.8, "#d98a3c"], [300, 194, 0.7, "#9a5fb0"], [340, 200, 0.45, "#c8443a"], [68, 200, 0.42, "#9a5fb0"], [-50, 196, 0.9, "#c8443a"], [-130, 198, 0.55, "#d98a3c"], [450, 196, 0.85, "#d98a3c"], [530, 198, 0.55, "#9a5fb0"]].forEach(function (m) {
          c.light(GLOW, m[0], m[1] - 40 * m[2], 80 * m[2], 0.35);
          c.at(m[0], m[1], m[2], function () {
            c.path("#efe2c8", "M-17 4Q-10 -30 -13 -62H13Q10 -30 17 4Z"); c.path("#000", "M13 -62Q10 -30 17 4H4Q6 -30 4 -62Z", 0.14);
            c.path(m[3], "M-52 -56Q-46 -110 0 -112Q46 -110 52 -56Q0 -40 -52 -56Z"); c.path("#000", "M-52 -56Q0 -72 52 -56Q0 -40 -52 -56Z", 0.28);
            c.path("#fff6e2", "M-30 -78a7 6 0 1 1 14 0a7 6 0 1 1 -14 0M-6 -96a8 6 0 1 1 16 0a8 6 0 1 1 -16 0M18 -76a7 6 0 1 1 14 0a7 6 0 1 1 -14 0", 0.9);
            c.path("#6b4128", "M-7 3V-14q7 -10 14 0V3Z"); c.path(GLOW, "M-5 -38a5 5 0 1 1 10 0v6h-10Z");
          });
        });
        c.path(p.land[2], "M" + n(c.A) + " 222V200Q200 188 " + n(c.B) + " 200V222Z");
        for (var i = 0; i < 16; i++) { var x = c.A + c.r() * (c.B - c.A), y = 60 + c.r() * 120; c.dot("#fff0a8", x, y, 5, 0.25); c.dot("#fff0a8", x, y, 1.8); }
      },
      function floatingIslands(c, p) {
        c.sky(); c.stars(20, 80); c.orb(318, 54, 18); c.hills(p.land[0], 190, 10); c.mist(176, 0.3); c.mist(196, 0.4);
        [[176, 122, 1.35, 1], [320, 146, 0.65, 0], [62, 88, 0.6, 0], [-90, 120, 0.9, 0], [480, 104, 0.9, 0]].forEach(function (t, i) {
          c.at(t[0], t[1], t[2], function () {
            c.path(p.land[1], "M-62 0Q-50 22 -28 28Q-20 46 -4 58Q6 44 20 34Q46 24 62 0Z"); c.path(p.land[2], "M-20 6Q-14 34 -4 58Q6 44 20 34L30 4Z", 0.6);
            c.path("#7fb277", "M-64 0Q-40 -12 0 -11Q42 -12 64 0Q40 8 0 7Q-40 8 -64 0Z");
            if (t[3]) {
              c.path("#d8f0f6", "M42 0q10 2 11 12v66h-7v-62q-2 -8 -10 -12Z", 0.75);
              c.path(p.land[2], "M-26 -6V-46h-3l12 -24l12 24h-3v18h22v-8h-3l9 -18l9 18h-3v32Z"); c.path(GLOW, "M-19 -38h5v8h-5ZM-4 -20h5v7h-5ZM8 -20h5v7h-5ZM18 -30h4v6h-4Z");
            } else { c.path(p.land[2], pine(-16, -6, 40) + pine(6, -6, 52) + pine(24, -5, 32)); }
          });
        });
        c.birds("#fff", 232, 74, 0.8); c.trees("round", p.land[2], 222, 26, 22);
      },
      function lanternBoat(c, p) {
        c.sky(); c.stars(26, 90); c.orb(110, 58, 30); c.hills(p.land[0], 116, 12); c.trees("pine", p.land[1], 128, 34, 15); c.sea(p.land[1], 126, p.orb);
        c.path(p.orb, "M84 134h52v3h-52ZM92 144h38v3h-38ZM80 156h58v3h-58ZM98 170h28v3h-28Z", 0.45);
        c.light(GLOW, 262, 128, 80, 0.6); c.path(GLOW, "M244 176h40v3h-40ZM250 184h26v3h-26Z", 0.5);
        c.path(p.land[2], "M184 146Q234 162 292 144Q284 172 268 172H210Q192 170 184 146Z"); c.person(p.land[2], 222, 158, 44); c.line(p.land[2], 2, "M228 130L200 182");
        c.line(p.land[2], 2, "M278 152V112q0 -6 -8 -6"); c.path("#ffe2a0", "M264 108h11l2 14h-15Z"); c.line(p.land[2], 1.5, "M263 108h13M261 122h17");
        [[60, 196], [96, 204], [330, 190], [360, 202], [-80, 196], [470, 194], [172, 206]].forEach(function (l) {
          c.oval(p.land[2], l[0], l[1], 17, 4.5); c.path("#f5cfe0", "M" + (l[0] - 8) + " " + (l[1] - 2) + "q0 -8 5 -8q3 -8 6 0q5 0 5 8q-8 4 -16 0Z");
        });
        c.line(p.land[2], 2, "M20 222q4 -40 -4 -64M30 222q0 -30 8 -52M380 222q-2 -40 6 -70M370 222q0 -30 -8 -46"); c.line(p.land[2], 5, "M16 158v-12M38 170v-10M386 152v-12M362 176v-10");
      },
      function lanternTree(c, p) {
        c.sky(); c.stars(24, 90); c.hills(p.land[0], 160, 10); c.mist(160, 0.2); c.light(GLOW, 200, 110, 130, 0.4);
        c.path(p.land[2], "M150 208Q180 186 178 140Q174 116 140 96L146 90Q176 104 186 112Q190 84 180 60L188 58Q200 80 200 104Q212 80 236 66L240 72Q220 92 216 118Q236 104 270 100L271 107Q232 118 224 146Q222 186 254 208Z");
        [[128, 78, 36], [166, 50, 38], [214, 42, 38], [258, 66, 38], [288, 98, 28], [106, 104, 26], [196, 70, 34]].forEach(function (b, i) { c.dot(i % 2 ? p.land[1] : p.land[0], b[0], b[1], b[2], 0.92); });
        [[110, 122, 14], [140, 100, 22], [168, 86, 10], [236, 92, 16], [262, 102, 22], [292, 120, 12], [212, 78, 10]].forEach(function (l) {
          c.line(p.land[2], 1, "M" + l[0] + " " + l[1] + "v" + l[2]); c.dot(GLOW, l[0], l[1] + l[2] + 5, 11, 0.3); c.dot("#ffe2a0", l[0], l[1] + l[2] + 5, 4.5);
        });
        c.path("#6b4128", "M191 206v-26q10 -16 20 0v26Z"); c.dot(GLOW, 201, 184, 4); c.path(GLOW, "M196 146a5 5 0 1 1 10 0v7h-10Z");
        c.trees("round", p.land[1], 206, 40, 38, 96, 304); c.path(p.land[2], "M" + n(c.A) + " 222V206Q200 192 " + n(c.B) + " 206V222Z"); c.person(p.land[2], 282, 206, 26); c.dot(GLOW, 272, 192, 3);
      }
    ],
    dark: [
      function towerOnRock(c, p) {
        c.sky(); c.stars(12); c.moon(92, 62, 22); c.hills(p.land[0], 158, 12); c.mist(156); c.light(p.orb, 236, 110, 130, 0.35);
        c.path(p.land[2], "M" + n(c.A) + " 222V196L170 186L206 150L232 142H284L306 158L330 190L" + n(c.B) + " 198V222Z");
        c.path(p.land[2], "M240 146L243 66H236V54h7v5h6v-5h8v5h6v-5h8v5h6v-5h7V66h-7L280 146Z"); c.path(p.land[2], "M238 56L258 20L282 56Z");
        c.light(GLOW, 260, 84, 34, 0.6); c.path(GLOW, "M255 92V80q5 -8 10 0v12Z"); c.birds(p.land[2], 174, 60); c.birds(p.land[2], 298, 46, 0.7);
        c.line(p.land[0], 3, "M262 146q-6 16 -26 22t-34 28"); c.trees("bare", p.land[2], 214, 74, 46, 130, 300); c.path(p.land[2], "M" + n(c.A) + " 222V208Q200 198 " + n(c.B) + " 210V222Z");
      },
      function graveyard(c, p) {
        c.sky(); c.orb(268, 82, 48, 0.9); c.hills(p.land[0], 156, 8); c.mist(156, 0.2); c.bare(p.land[2], 306, 200, 160); c.hills(p.land[1], 176, 4);
        for (var x = c.A + 8, i = 0; x < c.B; x += 38, i++) {
          var y = 188 + c.r() * 14, t = i % 3;
          c.at(x, y, n(0.8 + c.r() * 0.5), function () {
            if (t === 0) c.path(p.land[2], "M-11 6V-22q11 -14 22 0V6Z"); else if (t === 1) c.path(p.land[2], "M-3 6V-20h-10v-6h10v-12h6v12h10v6h-10V6Z"); else c.path(p.land[2], "M-12 6L-7 -24L10 -20L11 6Z");
          });
        }
        c.at(196, 118, 1, function () { c.path(p.land[2], "M0 0q-4 -10 6 -14q2 -8 10 -6l7 3l-7 2q2 10 -6 15l-14 8Z"); }); c.path(p.land[2], "M189 206V118h12v88ZM174 146v-10h42v10Z");
        c.light("#9fd6c4", 110, 168, 26, 0.6); c.dot("#d8fff2", 110, 168, 2.5); c.light("#9fd6c4", 146, 156, 18, 0.5); c.dot("#d8fff2", 146, 156, 1.8);
        c.mist(202, 0.14); c.path(p.land[2], "M" + n(c.A) + " 222V206H" + n(c.B) + "V222Z");
      },
      function oldMansion(c, p) {
        c.sky(); c.path("#fff", "M" + n(c.A) + " 40q90 -22 200 0t240 0t240 0v16q-120 22 -240 0t-240 2t-200 -4Z", 0.06); c.moon(320, 58, 16); c.trees("bare", p.land[0], 180, 110, 40, 96, 290); c.mist(172);
        c.path(p.land[2], "M114 190V106h-6l18 -34h22l8 14h12V50h-4l18 -30l18 30h-4v36h16l8 -14h22l18 34h-6v84Z"); c.path(p.land[2], "M226 84V58h9v26ZM138 76V54h8v22Z");
        c.path(p.land[1], "M126 118h12v18h-12ZM150 118h12v18h-12ZM222 118h12v18h-12ZM126 152h12v18h-12ZM222 152h12v18h-12ZM246 152h-4v18h4ZM177 60h10v14h-10Z");
        c.light(GLOW, 204, 127, 40, 0.7); c.path(GLOW, "M196 118h16v18h-16Z"); c.path(p.land[2], "M201 136v-9q3 -6 6 0v9Z"); c.path(p.land[1], "M176 190v-28q8 -10 16 0v28Z");
        c.path(p.land[1], "M" + n(c.A) + " 222V190H" + n(c.B) + "V222Z");
        var d = ""; for (var x = Math.ceil(c.A / 13) * 13; x < c.B; x += 13) if (x < 158 || x > 212) d += "M" + x + " 214V178"; c.line(p.land[2], 2, d + "M" + n(c.A) + " 186H156M212 186H" + n(c.B) + "M" + n(c.A) + " 206H156M212 206H" + n(c.B));
        c.path(p.land[2], "M152 218V168h8v50ZM208 218V168h8v50Z"); c.dot(p.land[2], 156, 165, 5); c.dot(p.land[2], 212, 165, 5);
      },
      function eyesInTheWood(c, p) {
        c.sky(p.sky[1], p.sky[0]); c.light(p.orb, 200, 96, 150, 0.35);
        function trunks(fill, gap, w, x0, x1) {
          var d = "";
          for (var x = c.A - 10 + c.r() * gap; x < c.B + 20; x += gap * (0.7 + c.r() * 0.6)) {
            if (x > x0 && x < x1) continue;
            var t = w * (0.7 + c.r() * 0.6), y = 50 + c.r() * 60, side = c.r() < 0.5 ? -1 : 1;
            d += "M" + n(x - t) + " 222Q" + n(x - t * 0.5) + " 120 " + n(x - t * 0.7) + " 0H" + n(x + t * 0.7) + "Q" + n(x + t * 0.4) + " 120 " + n(x + t) + " 222Z" +
              "M" + n(x) + " " + n(y + 10) + "q" + n(side * t * 2) + " -8 " + n(side * t * 3) + " -40q0 24 " + n(-side * t * 2.4) + " 56Z";
          }
          c.path(fill, d);
        }
        trunks(p.land[0], 26, 5, 0, 0); c.mist(150, 0.12); trunks(p.land[1], 52, 9, 170, 232); c.path(p.land[1], "M" + n(c.A) + " 222V186Q200 176 " + n(c.B) + " 188V222Z");
        c.light(GLOW, 212, 158, 62, 0.75); c.person(p.land[2], 198, 194, 48); c.line(p.land[2], 2, "M202 166l11 -4v5"); c.path("#ffe2a0", "M209 167h8l1 11h-10Z");
        trunks(p.land[2], 120, 15, 130, 276);
        [[96, 96, 1], [300, 74, 1.2], [330, 130, 0.8], [58, 140, 0.8], [276, 112, 0.6], [-70, 100, 1], [470, 96, 1]].forEach(function (e) {
          c.at(e[0], e[1], e[2], function () { c.path("#ffd75e", "M-13 0q5 -8 11 0q-6 5 -11 0ZM13 0q-5 -8 -11 0q6 5 11 0Z"); c.line("#1a0d10", 1.8, "M-7 -2v3M7 -2v3"); });
        });
        c.path(p.land[2], "M" + n(c.A) + " 222V206Q200 192 " + n(c.B) + " 204V222Z");
      },
      function lighthouse(c, p) {
        c.sky();
        [[60, 40, 60], [150, 28, 70], [250, 44, 76], [350, 30, 70], [-70, 36, 90], [480, 38, 90], [20, 20, 60]].forEach(function (o) { c.oval(p.land[0], o[0], o[1], o[2], 20, 0.75); });
        c.line("#f4f0ff", 5, "M330 44l-14 34l12 2l-20 42", 0.25); c.line("#f4f0ff", 2, "M330 44l-14 34l12 2l-20 42m8 -20l12 14");
        c.path("#ffe9a8", "M132 72L" + n(c.A) + " 40V104Z", 0.35); c.path("#ffe9a8", "M132 72L" + n(c.B) + " 60V130Z", 0.22);
        c.sea(p.land[1], 158, p.orb); c.path(p.land[2], "M70 190Q84 156 110 152H158Q180 160 200 192Z");
        c.path("#e6dcd6", "M114 154L121 84H143L150 154Z"); c.path("#a03a34", "M119.2 102h25.6l2 18h-29.6ZM115.4 140h33.2l1.4 14h-36Z"); c.path("#000", "M134 84h9l7 70h-14Z", 0.28);
        c.path(p.land[2], "M116 84h32v-4h-32ZM121 64h22l-11 -13Z"); c.light("#ffe9a8", 132, 72, 36, 0.9); c.path("#fff3c8", "M124 64h16v16h-16Z");
        c.at(292, 156, 0.8, function () { c.path(p.land[2], "M-34 0Q0 10 36 -6Q30 18 16 18H-16Q-30 16 -34 0ZM-3 2L4 -56L8 -56L2 2ZM8 -50Q30 -30 26 -10L5 -8ZM0 -46Q-22 -26 -22 -6L-2 -6Z"); });
        c.path(p.land[2], "M" + n(c.A) + " 222V190q20 -18 40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0V222Z");
        c.line(p.orb, 1.5, "M" + n(c.A) + " 190q20 -18 40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0", 0.4);
      }
    ],
    myth: [
      function standingStones(c, p) {
        c.sky(); c.stars(22);
        ["#8fe6c4", "#5fc7b0", "#b6f0dc"].forEach(function (color, k) {
          var y = 40 + k * 20, d = "M" + n(c.A - 20) + " " + y;
          for (var x = c.A - 20; x < c.B + 20; x += 100) d += x < c.A ? "q50 " + (k % 2 ? 34 : -30) + " 100 " + (k * 2 - 2) : "t100 0";
          c.line(color, 14 - k * 3, d, 0.3 - k * 0.06);
        });
        c.hills(p.land[0], 146, 14); c.mist(150); c.hills(p.land[1], 178, 4); c.light("#b6f0dc", 200, 150, 80, 0.5);
        c.path(p.land[2], "M108 190l3 -66l16 -4l4 70ZM140 190l2 -76h16l3 76ZM136 114l1 -12h78l2 12ZM194 190l2 -76h17l2 76ZM236 188l4 -60l15 4l3 56ZM272 190l2 -48l13 -5l5 53ZM80 192l3 -40l13 3l3 37Z");
        c.person(p.land[2], 178, 194, 32); c.path(p.land[2], "M" + n(c.A) + " 222V194Q200 184 " + n(c.B) + " 196V222Z");
      },
      function temple(c, p) {
        c.sky(); c.orb(212, 92, 58, 0.9); c.peaks(p.land[0], 190, 60); c.mist(168);
        c.path(p.land[1], "M" + n(c.A) + " 222V204L88 190L118 164H306L332 188L" + n(c.B) + " 200V222Z");
        c.path("#e9dcc4", "M130 92L212 58L294 92ZM132 94h160v8h-160ZM126 160h172v7h-172Z"); c.path("#000", "M212 64L270 88H154Z", 0.18);
        var d = "", sh = ""; for (var x = 138; x < 290; x += 23.4) { d += "M" + n(x) + " 102h13v4h-2v50h2v4h-13v-4h2v-50h-2Z"; sh += "M" + n(x + 7) + " 106h4v50h-4Z"; }
        c.path(p.land[2], "M140 102h146v58h-146Z", 0.75); c.path("#e9dcc4", d); c.path("#000", sh, 0.2); c.light(GLOW, 212, 146, 34, 0.9);
        c.path(p.land[2], "M" + n(c.A) + " 222V204Q200 194 " + n(c.B) + " 206V222Z");
        [[74, 90], [96, 74], [336, 96], [358, 70], [-40, 84], [-70, 100], [440, 92], [480, 74]].forEach(function (t) { c.path(p.land[2], "M" + (t[0] - 2) + " 214v-10Q" + (t[0] - 13) + " " + (204 - t[1] * 0.4) + " " + t[0] + " " + (206 - t[1]) + "Q" + (t[0] + 13) + " " + (204 - t[1] * 0.4) + " " + (t[0] + 2) + " 204v10Z"); });
      },
      function seaSerpent(c, p) {
        c.sky(); c.stars(24, 90); c.orb(286, 66, 32); c.hills(p.land[0], 142, 5); c.sea(p.land[1], 142, p.orb); c.path(p.orb, "M258 150h56v3h-56ZM268 160h38v3h-38Z", 0.4);
        c.line(p.land[2], 21, "M118 180V96Q116 66 142 66"); c.path(p.land[2], "M134 54Q152 46 182 66L178 72L160 72L176 78Q168 86 148 80L130 78ZM138 56L130 38L150 52ZM116 60L98 50L112 74L96 74L110 92L94 96L108 112L96 122L110 130Z");
        c.path("#ffd75e", "M148 60q5 -4 9 1q-5 3 -9 -1Z");
        c.line(p.land[2], 19, "M172 182Q174 118 204 118T236 182"); c.line(p.land[2], 15, "M264 182Q266 136 288 136T312 182"); c.path(p.land[2], "M336 180Q338 150 362 142L358 128L376 136L392 130L380 150Q352 160 350 180Z");
        c.path(p.land[2], "M194 112l10 -14l10 14ZM216 116l14 -8l0 16ZM280 130l8 -11l8 11Z"); c.line(p.orb, 2, "M104 176q14 -8 28 0M158 178q14 -8 28 0M222 178q14 -8 28 0M252 180q12 -7 24 0M300 180q12 -7 24 0M330 180q12 -7 26 0", 0.6);
        c.path(p.land[1], "M" + n(c.A) + " 222V180H" + n(c.B) + "V222Z", 0.85);
        c.at(48, 172, 0.6, function () { c.path(p.land[2], "M-34 0H36Q30 18 16 18H-16Q-30 16 -34 0ZM-2 0V-56H1V0ZM3 -52Q28 -34 24 -8H3Z"); });
      },
      function worldTree(c, p) {
        c.sky(); c.stars(44, 170); c.light(p.orb, 200, 92, 120, 0.4);
        c.line(p.orb, 1, "M200 6a88 88 0 1 1 -.1 0M200 -18a112 112 0 1 1 -.1 0", 0.35);
        for (var i = 0; i < 9; i++) c.dot(p.orb, 200 + 88 * Math.cos(i * 0.7 + 0.2), 94 + 88 * Math.sin(i * 0.7 + 0.2), i % 3 ? 3 : 6, 0.9);
        c.path(p.land[2], "M192 184Q198 150 194 124Q170 116 150 92L154 88Q176 104 194 106Q190 78 172 54L178 51Q196 70 201 92Q208 66 230 48L234 52Q214 78 210 106Q232 102 250 84L254 88Q236 116 208 124Q204 150 210 184Z");
        for (i = 0; i < 26; i++) { var a = i * 2.4, q = Math.sqrt(i / 26); c.dot(i % 3 ? p.land[1] : p.land[0], 201 + 62 * q * Math.cos(a), 66 + 34 * q * Math.sin(a), 13 + (i % 4) * 2, 0.92); }
        c.line(p.land[2], 5, "M194 180Q186 200 150 206M200 180Q200 200 196 216M207 180Q214 202 256 206M196 184Q176 196 120 196M206 184Q230 196 284 196");
        c.path(p.land[2], "M" + n(c.A) + " 222V208Q200 176 " + n(c.B) + " 208V222Z"); c.dot("#ffe9a8", 176, 62, 3); c.dot("#ffe9a8", 222, 76, 3); c.dot("#ffe9a8", 204, 46, 3); c.dot("#ffe9a8", 240, 60, 2.5); c.dot("#ffe9a8", 158, 76, 2.5);
        c.person(p.land[2], 268, 196, 20);
      },
      function desertComet(c, p) {
        c.sky(); c.stars(34, 110); c.path(p.orb, "M92 50L" + n(230) + " 14L96 58Z", 0.5); c.path(p.orb, "M92 50L190 40L96 58Z", 0.6); c.light(p.orb, 92, 54, 26, 0.7); c.dot("#fff", 92, 54, 6);
        c.hills(p.land[0], 162, 6);
        [[250, 178, 1.2], [340, 174, 0.7], [156, 174, 0.55], [-70, 176, 0.8], [500, 176, 0.9]].forEach(function (t) { c.at(t[0], t[1], t[2], function () { c.path(p.land[0], "M-80 0L0 -90L22 0Z"); c.path(p.land[1], "M0 -90L22 0H70Z"); c.path(p.orb, "M0 -90L-13 -75L3 -77L12 -74Z", 0.9); }); });
        c.path(p.land[1], "M" + n(c.A) + " 222V178Q60 162 160 180T330 176T" + n(c.B) + " 180V222Z"); c.path(p.land[2], "M" + n(c.A) + " 222V206Q120 178 230 204T" + n(c.B) + " 196V222Z");
        c.path(p.land[2], "M60 200L63 122L68 112L73 122L76 200Z"); c.path(p.orb, "M66 130h4v5h-4ZM66 142h4v8h-4ZM66 156h4v4h-4Z", 0.6);
        for (var i = 0; i < 3; i++) c.at(190 + i * 40, 188 + i * 3, 0.62, function () { c.path(p.land[2], "M-20 -14Q-14 -34 -4 -20Q4 -36 12 -18Q18 -14 22 -26L22 -34L34 -33L33 -28L27 -27Q26 -8 14 -6V14H11V-4H-12V14H-15V-4Q-20 -8 -20 -14Z"); c.path(p.land[2], "M-6 -24q2 -18 8 -18q6 2 6 18Z"); });
      }
    ]
  };

  /* The classics, by number: colours and a scene from the story itself. */
  var CLASSICS = {
    // The Masque of the Red Death: the coloured windows, the ebony clock and the uninvited guest
    101: [{ sky: ["#1d0f1e", "#3a1626"], orb: "#ff6b4a", land: ["#2b1424", "#1c0d18", "#0d060c"] }, function (c, p) {
      c.sky(); var colors = ["#2f6fd0", "#8a3fb0", "#2f9a5c", "#e88a2c", "#efe6d8", "#7a52c8", "#c8202c"];
      for (var k = Math.floor((c.A - 200) / 62); k * 62 + 200 < c.B + 40; k++) {
        var x = 200 + k * 62 + 31, color = colors[((k + 3) % 7 + 7) % 7];
        c.path(color, "M" + (x - 19) + " 142V66Q" + (x - 18) + " 38 " + x + " 22Q" + (x + 18) + " 38 " + (x + 19) + " 66V142Z", 0.92);
        c.path(color, "M" + (x - 19) + " 168H" + (x + 19) + "L" + (x + 34) + " 220H" + (x - 34) + "Z", 0.28);
        c.line(p.land[2], 2, "M" + x + " 22V142M" + (x - 19) + " 70H" + (x + 19) + "M" + (x - 19) + " 106H" + (x + 19) + "M" + (x - 19) + " 70L" + x + " 46L" + (x + 19) + " 70");
        c.path(p.land[2], "M" + (x + 27) + " 170V0h8V170Z");
      }
      c.path(p.land[2], "M" + n(c.A) + " 164H" + n(c.B) + "v4H" + n(c.A) + "Z");
      c.path("#0a0508", "M66 196V74H60L84 46L108 74H102V196Z"); c.dot("#e8d9b0", 84, 84, 13); c.line("#1a0d10", 2, "M84 84V74M84 84V77"); c.line("#d8a544", 1.5, "M84 108V140"); c.dot("#d8a544", 84, 143, 5);
      [[134, 200, 50], [156, 204, 46], [312, 202, 50], [336, 198, 46], [288, 206, 42], [-40, 200, 50], [-90, 204, 46], [440, 202, 50], [500, 200, 48]].forEach(function (g) { c.person("#0d060c", g[0], g[1], g[2]); c.path("#e8d9b0", "M" + (g[0] - 4) + " " + (g[1] - g[2] * 0.89) + "h8v3h-8Z", 0.8); });
      c.light("#ff3b2c", 224, 140, 90, 0.5);
      c.at(224, 206, 2.7, function () { c.path("#b3131f", "M-13 0Q-9 -20 -6 -28Q-7 -41 0 -43Q7 -41 6 -28Q9 -20 13 0Z"); c.path("#7a0a14", "M0 -43Q7 -41 6 -28Q9 -20 13 0H3Q4 -20 0 -28Z"); c.path("#f0e6d6", "M-3.8 -36q3.8 -4 7.6 0q0 6 -3.8 8q-3.8 -2 -3.8 -8Z"); c.path("#1a0508", "M-2.7 -35h2v1.8h-2ZM.7 -35h2v1.8h-2Z"); });
    }],
    // The Monkey's Paw: three fingers for three wishes, by candlelight
    102: [{ sky: ["#1a100c", "#4a2a18"], orb: "#ffb45a", land: ["#5a3420", "#3a2014", "#1c0f0a"] }, function (c, p) {
      c.sky(); c.light("#ff9a3c", 276, 92, 190, 0.75);
      c.path("#0f1620", "M66 24h84v96h-84Z"); c.line("#6a90b0", 1.3, "M80 30l-6 20M100 28l-6 22M122 34l-7 24M140 28l-6 20M90 66l-6 22M112 72l-6 22M136 66l-7 24M78 92l-5 18M126 96l-5 16", 0.6); c.line("#2a170e", 5, "M66 24h84v96h-84ZM108 24v96M66 72h84");
      c.path("#3a2014", "M" + n(c.A) + " 222V160H" + n(c.B) + "V222Z"); c.path("#6a4026", "M" + n(c.A) + " 160H" + n(c.B) + "v7H" + n(c.A) + "Z");
      c.oval("#120905", 206, 172, 52, 6, 0.6); c.path("#e9dcc4", "M268 168V104h18v64Z"); c.path("#c4ac86", "M279 104h7v64h-7Z"); c.oval("#8a6a34", 277, 169, 26, 6); c.line("#1c0f0a", 2, "M277 104v-6"); c.path("#ffd98a", "M277 66q14 20 7 29q-7 7 -14 0q-7 -9 7 -29Z"); c.path("#fff6dc", "M277 80q6 9 3 14q-3 3 -6 0q-3 -5 3 -14Z");
      var f = "#2a1710"; c.path(f, "M180 172Q186 148 178 128Q174 108 190 104H212Q228 108 224 130Q218 150 226 172Z");
      c.line(f, 10, "M184 112Q176 92 180 72M199 108Q196 82 200 54M213 110Q220 88 218 68M218 132Q236 126 240 108M180 132Q164 130 160 112Q160 104 166 102"); c.line("#d9c9a8", 3, "M180 66l1 -6M200 48l1 -7M218 62l0 -6M167 98l3 -4M241 102l0 -5");
      c.line("#6a4028", 1.5, "M190 122q10 6 24 0M192 134q10 5 20 0M190 150l2 14M202 148v18M214 150l-1 14M196 82h7M180 88h6M214 86h6"); c.path("#8a2a24", "M178 158q24 8 48 0l1 7q-24 8 -49 0Z");
      c.line("#ffd98a", 1.6, "M146 56v-10M141 51h10M240 40v-10M235 35h10M168 34v-8M164 30h8", 0.85);
    }],
    // Vasilisa: the hut on hen's legs behind a fence of skulls
    103: [{ sky: ["#0f2430", "#3f7a6a"], orb: "#f4e6b8", land: ["#25574f", "#163a38", "#08201f"] }, function (c, p) {
      c.sky(); c.stars(20, 80); c.orb(96, 58, 24); c.trees("pine", p.land[0], 190, 150, 24); c.mist(150, 0.2); c.trees("pine", p.land[1], 200, 130, 46, 130, 320);
      c.path(p.land[1], "M" + n(c.A) + " 222V188H" + n(c.B) + "V222Z"); c.light(GLOW, 226, 100, 80, 0.4);
      c.line("#c98a3a", 6, "M208 130L200 152L212 176M246 130L254 152L242 176"); c.line("#c98a3a", 3.5, "M212 176l-12 7M212 176l2 9M212 176l12 5M242 176l-12 5M242 176l0 9M242 176l12 6");
      c.path("#6b4128", "M190 134V86H264V134Z"); c.line("#4a2a18", 1.5, "M190 96h74M190 108h74M190 120h74"); c.path("#3a2014", "M178 90L227 42L276 90L268 94L227 56L186 94Z"); c.path("#4f2f1c", "M190 90L227 56L264 90Z"); c.path("#2a1710", "M246 62V38h10v34Z"); c.line("#dfe8dc", 3, "M251 34q-8 -8 0 -16t0 -16", 0.4);
      c.path(GLOW, "M202 102h16v16h-16ZM222 72a5 5 0 1 1 10 0a5 5 0 1 1 -10 0"); c.line("#3a2014", 1.8, "M210 102v16M202 110h16"); c.path("#2a1710", "M234 134v-30h16v30Z");
      for (var x = Math.ceil(c.A / 44) * 44 + 12; x < c.B; x += 44) c.at(x, 172, 1, function () {
        c.line("#e8e0cc", 2.5, "M0 48V8"); c.light("#ffb03a", 0, 0, 20, 0.6); c.path("#efe8d6", "M-9 -2a9 9 0 1 1 18 0q0 5 -4 6v5h-10v-5q-4 -1 -4 -6Z"); c.path("#ff7a1a", "M-6 -2a2.5 2.5 0 1 1 5 0a2.5 2.5 0 1 1 -5 0M1 -2a2.5 2.5 0 1 1 5 0a2.5 2.5 0 1 1 -5 0");
      });
      c.line("#e8e0cc", 2, "M" + n(c.A) + " 196H" + n(c.B) + "M" + n(c.A) + " 210H" + n(c.B), 0.7); c.person("#c8443a", 136, 206, 42); c.dot("#f2d2b0", 136, 170, 4.5);
    }],
    // The Shadow: a small scholar with a lamp and the huge shadow behind him
    104: [{ sky: ["#c8742e", "#f2c56a"], orb: "#fff1c4", land: ["#b06428", "#7a3f1e", "#3a1c14"] }, function (c, p) {
      c.sky("#d98a3a", "#f4cf7e"); c.light("#fff3cc", 92, 152, 230, 0.9);
      var d = ""; for (var x = Math.floor(c.A / 46) * 46; x < c.B; x += 46) d += "M" + x + " 30h20M" + (x + 22) + " 58h16M" + (x + 6) + " 118h18M" + (x + 26) + " 146h14"; c.line("#b9702c", 2, d, 0.35);
      c.path("#2f6a62", "M312 40h44v66h-44Z"); c.path("#1c4640", "M316 44h17v58h-17ZM335 44h17v58h-17Z"); c.line("#3a1c14", 3, "M302 108h64M306 108v20M318 108v20M330 108v20M342 108v20M354 108v20M302 128h64"); c.path("#d8443a", "M306 106q4 -10 8 0ZM346 106q5 -12 10 0Z"); c.path("#3f7a3a", "M316 106q6 -10 12 0Z");
      c.path("#2a1220", "M192 184Q190 120 206 92Q214 80 224 78V68Q214 66 214 52L208 50L210 44H215L218 14H248L250 44H258L258 50L251 52Q250 66 240 69V78Q254 82 260 96L286 128L282 138L278 134L262 118Q262 150 270 184Z", 0.86);
      c.path(p.land[1], "M" + n(c.A) + " 222V182H" + n(c.B) + "V222Z"); c.path("#2a1220", "M108 190L192 182H270L122 194Z", 0.7);
      c.at(112, 194, 1.35, function () { c.path(p.land[2], "M-7 0L-5 -22Q-6 -34 0 -35Q6 -34 6 -22L7 0H2L0 -16L-2 0Z"); c.dot("#f2d2b0", 0, -40, 4.5); c.path(p.land[2], "M-7 -42h14v-2h-3v-9h-8v9h-3Z"); c.line(p.land[2], 3, "M-3 -30L-14 -26"); });
      c.light("#fff3cc", 92, 154, 28, 1); c.path("#fff8e0", "M88 150h8v10h-8Z"); c.line(p.land[2], 1.5, "M87 150h10M87 160h10M92 150v-4");
      var q = ""; for (x = Math.floor(c.A / 40) * 40; x < c.B; x += 40) q += "M" + x + " 200h24M" + (x + 18) + " 212h24"; c.line(p.land[2], 1.5, q, 0.4);
    }],
    // Orpheus and Eurydice: the way out, the lyre and the wife who must not be looked at
    105: [{ sky: ["#07131c", "#0f2a38"], orb: "#ffe9b0", land: ["#16384a", "#0c2230", "#050f17"] }, function (c, p) {
      c.sky(); c.light("#ffe9b0", 292, 92, 190, 0.75); c.path("#fff3cc", "M262 138Q252 76 284 54Q314 44 330 76Q342 104 334 138Z"); c.path("#9fd0dc", "M262 138Q252 76 284 54Q314 44 330 76Q342 104 334 138Z", 0.35); c.dot("#fff8e0", 298, 92, 14);
      c.path(p.land[0], "M264 138Q276 124 296 130T334 126V140H262Z"); c.path(p.land[1], "M" + n(c.A) + " 222V200H108V190H146V180H184V170H214V160H240V150H256V138H344L" + n(c.B) + " 150V222Z");
      c.path("#ffe9b0", "M108 190H146V188H108ZM146 180H184V178H146ZM184 170H214V168H184ZM214 160H240V158H214ZM240 150H256V148H240Z", 0.6);
      c.path(p.land[2], "M" + n(c.A) + " 0H" + n(c.B) + "V28L372 70L350 40L330 58L312 30L286 44L262 22L240 60L222 26L190 44L166 20L148 66L126 26L98 40L70 92L48 34L18 60L" + n(c.A) + " 36Z"); c.path(p.land[2], "M" + n(c.B) + " 222V60L380 96L366 140L374 176L340 222Z");
      c.at(222, 160, 1.5, function () { c.path("#08141c", "M-7 0L-5 -22Q-4 -31 0 -31Q5 -31 6 -22L8 0Z"); c.dot("#08141c", 0, -35.5, 4.8); c.line("#08141c", 3, "M3 -26L12 -22"); c.line("#f0c766", 1.8, "M10 -18Q4 -32 11 -36M18 -18Q24 -32 17 -36M9 -18h10M10 -32h9"); c.line("#f0c766", 0.6, "M12.5 -32v14M14.5 -32v14M16.5 -32v14"); });
      c.light("#bfe6f2", 140, 146, 56, 0.65); c.at(140, 182, 1.45, function () { c.path("#d6f0f6", "M-12 0Q-6 -20 -5 -28Q0 -33 5 -28Q6 -20 9 0Q-2 -4 -12 0Z", 0.85); c.dot("#d6f0f6", 0, -34.5, 4.6, 0.9); c.path("#a4cede", "M-5 -36Q0 -44 5 -36Q3 -39 -2 -38Q-4 -30 -10 -22Q-9 -30 -5 -36Z", 0.9); c.line("#d6f0f6", 2.5, "M4 -26L15 -29", 0.85); });
      c.light("#7fb8d0", 64, 176, 30, 0.4); c.light("#7fb8d0", 30, 158, 22, 0.4);
    }],
    // The Golem of Prague: a clay giant over the roofs
    106: [{ sky: ["#1b1a3a", "#a5607a"], orb: "#ffe0b0", land: ["#5a3a5c", "#38264a", "#171126"] }, function (c, p) {
      c.sky(); c.stars(20, 80); c.orb(88, 64, 24); c.hills(p.land[0], 150, 8);
      var g = "#8a5c40", k = "#6a4430"; c.path(g, "M154 200V120Q150 96 176 90L182 88V60Q182 44 206 44Q230 44 230 60V88L238 90Q264 96 260 120V200Z"); c.path(k, "M206 44Q230 44 230 60V88L238 90Q264 96 260 120V200H222Q230 140 206 90Z"); c.path(g, "M156 104Q132 112 132 146L134 176H152L156 140ZM258 104Q282 112 282 146L280 176H262L258 140Z");
      c.path("#ffd75e", "M190 66h11v5h-11ZM211 66h11v5h-11Z"); c.light("#ffd75e", 206, 68, 34, 0.55); c.line("#3a2218", 2, "M197 80h18M176 110q14 8 28 2M160 128l10 10l-4 12M244 118l-8 14l6 10"); c.line("#fff0b0", 1.7, "M214 50l7 8M220 50l-1.5 4.5M216 53l-2 5M202 50l2 3l-1.5 5M204 53q6 -5 6 5h-4M190 50h5q3 0 3 8M192 50v7l-2 1");
      function roofs(fill, y, step, win) { var d = "", w = "", i = 0; for (var x = c.A - 10; x < c.B + step; i++) { var t = step * (0.7 + c.r() * 0.6), h = 14 + c.r() * 26; d += "M" + n(x) + " 222V" + n(y - h) + "L" + n(x + t / 2) + " " + n(y - h - t * 0.7) + "L" + n(x + t) + " " + n(y - h) + "V222Z"; if (c.r() < win) w += "M" + n(x + t * 0.4) + " " + n(y - h + 8) + "h" + n(t * 0.18) + "v9h" + n(-t * 0.18) + "Z"; x += t * 0.98; } c.path(fill, d); c.path(GLOW, w); }
      c.path(p.land[1], "M314 200V92L310 90L324 40L338 90L334 92V200ZM344 200V92L340 90L354 40L368 90L364 92V200ZM334 200V120H344V200ZM306 92l3 -18l3 18ZM336 92l3 -18l3 18ZM366 92l3 -18l3 18Z"); c.path(GLOW, "M321 104h6v10h-6ZM351 104h6v10h-6Z");
      roofs(p.land[1], 186, 34, 0.5); roofs(p.land[2], 214, 46, 0.7);
    }],
    // Ilya Muromets and Nightingale the Robber: the whistle bends the trees
    107: [{ sky: ["#7a3a24", "#f0b35a"], orb: "#fff0c0", land: ["#a8622e", "#6a3a1e", "#2a170e"] }, function (c, p) {
      c.sky(); c.orb(150, 96, 40); c.hills(p.land[0], 148, 8); c.hills(p.land[1], 178, 5);
      c.path(p.land[2], "M300 206Q312 150 304 96L282 66L288 62L306 80L308 40L316 40L318 78L340 52L346 57L326 96Q326 160 346 206Z"); [[276, 52, 26], [312, 30, 34], [348, 46, 28], [256, 72, 16], [370, 70, 18]].forEach(function (b) { c.dot("#4f5a24", b[0], b[1], b[2]); c.dot("#6d7a30", b[0] - 5, b[1] - 6, b[2] * 0.6, 0.7); });
      c.path("#3a2210", "M286 92Q312 106 342 92L336 108Q312 116 292 108Z"); c.line("#5f3a1c", 1.5, "M282 90l12 12M290 104l14 -10M306 108l14 -12M322 108l16 -14M334 104l12 -14");
      c.at(314, 96, 1, function () { c.path("#1c1a2a", "M-13 0Q-14 -22 0 -26Q13 -22 13 0Z"); c.dot("#1c1a2a", -3, -29, 8); c.path("#d8a544", "M-10 -29l-10 3l10 3Z"); c.dot("#ffd75e", -6, -31, 1.8); });
      c.line("#fff6dc", 2.5, "M286 74q-14 -10 -26 0t-26 0t-26 0M286 82q-16 -4 -30 6t-32 2t-34 4M284 90q-14 6 -30 10t-32 2", 0.75); c.path("#4f5a24", "M206 62q6 -6 10 0q-6 4 -10 0ZM232 100q6 -6 10 0q-6 4 -10 0ZM182 82q6 -6 10 0q-6 4 -10 0Z");
      c.at(120, 172, 1.45, function () {
        c.path("#f0e6d6", "M-19 -2Q-20 -10 -10 -10Q2 -7 10 -11L20 -28L25 -32L26 -27L38 -18L35 -13L26 -17Q22 -4 17 0Q14 8 2 7Q-14 9 -19 -2Z"); c.line("#f0e6d6", 3.6, "M-15 2L-19 12L-15 22M-9 5L-10 14L-6 22M10 4L13 13L10 22M15 1L23 7L21 16"); c.path("#d9c9a8", "M-17 -8Q-30 -4 -28 14Q-22 8 -20 -1ZM20 -28Q9 -22 8 -10L12 -12Z");
        c.path("#8a2a24", "M-9 -8Q-10 -28 0 -31Q9 -29 8 -8L10 4H5L2 -6Z"); c.dot("#f2d2b0", 1, -35, 5); c.path("#8c96a0", "M-5 -36Q1 -45 1 -50Q2 -45 7 -36Z"); c.path("#5f3a1c", "M-3 -34Q1 -26 6 -34Q5 -27 1 -26Q-3 -27 -3 -34Z"); c.dot("#d8a544", 0, -18, 8); c.dot("#8a2a24", 0, -18, 4); c.line("#2a170e", 1.8, "M10 2L34 -58"); c.path("#c8d0d8", "M32 -57l5 -11l0 12Z");
      });
      c.path(p.land[2], "M" + n(c.A) + " 222V206Q200 196 " + n(c.B) + " 206V222Z"); var d = ""; for (var x = c.A; x < c.B; x += 9) d += "M" + n(x) + " 208q-3 -8 -9 -" + n(6 + c.r() * 8); c.line(p.land[2], 2, d);
    }],
    // The Sword in the Stone: a winter churchyard, a ray of light
    108: [{ sky: ["#5d7ea0", "#dfe8ea"], orb: "#fffbe6", land: ["#9fb6c6", "#6b8598", "#33485a"] }, function (c, p) {
      c.sky(); c.path(p.land[0], "M40 190V96h-4l20 -46l20 46h-4v26h100L188 96L206 122V190Z"); c.path(p.land[1], "M52 118v-14q4 -7 8 0v14ZM96 170v-26q7 -11 14 0v26ZM126 170v-26q7 -11 14 0v26ZM156 170v-26q7 -11 14 0v26Z", 0.8); c.line(p.land[0], 2.5, "M56 52V34M50 40h12"); c.path("#fff", "M72 122h100l4 -7H72ZM36 96l20 -46l20 46l-8 -4l-12 -26l-12 26Z", 0.9);
      c.trees("bare", p.land[1], 192, 96, 60, 30, 330); c.path("#fffbe6", "M236 0H308L318 190H196Z", 0.4); c.path("#fffbe6", "M256 0H290L294 190H226Z", 0.4);
      c.path("#fff", "M" + n(c.A) + " 222V186Q140 170 260 184T" + n(c.B) + " 180V222Z"); c.oval("#6b8598", 262, 196, 74, 9, 0.4);
      c.path("#5a6c7a", "M202 196L212 160L236 146L288 144L312 162L324 196Q262 206 202 196Z"); c.path("#7f94a2", "M212 160L236 146L288 144L272 158L230 166Z"); c.path("#44545f", "M288 144L312 162L324 196L290 200L272 158Z"); c.path("#fff", "M214 158L236 146L288 144L304 156Q288 150 270 152Q240 152 214 158Z", 0.95);
      c.path("#f4f8fa", "M255 150V68h12v82Z"); c.path("#a9bac6", "M261 150V68h6v82Z"); c.path("#d8a544", "M236 70q0 -7 7 -7h36q7 0 7 7l-5 1q-20 -3 -40 0ZM257 63V38h8v25Z"); c.dot("#c8202c", 261, 34, 6); c.line("#d8a544", 2, "M261 27a7 7 0 1 1 -.1 0"); c.line("#8a6220", 1.2, "M257 44h8M257 50h8M257 56h8");
      c.light("#fff", 261, 60, 44, 0.6); c.person("#7a2f2a", 156, 200, 40); c.dot("#e8c9a0", 156, 165.5, 4.8); c.path("#4a2c1a", "M150.5 165q0 -7 5.5 -7t5.5 7q-5 -4 -11 0Z"); c.snow(34);
    }],
    // Yuki-onna: a white woman in a snowstorm
    109: [{ sky: ["#31456a", "#b9cfe2"], orb: "#ffffff", land: ["#8aa4c2", "#5d789a", "#2a3d5a"] }, function (c, p) {
      c.sky(); c.orb(270, 80, 54, 0.75); c.peaks(p.land[0], 180, 60); c.trees("pine", p.land[1], 188, 70, 28, 60, 340); c.mist(176, 0.5);
      c.at(76, 184, 1.5, function () { c.path(p.land[2], "M-22 4V-16h44V4Z"); c.path("#fff", "M-32 -14Q-16 -20 -4 -36H4Q16 -20 32 -14Q0 -20 -32 -14Z"); c.path(GLOW, "M-12 -11h9v9h-9Z"); c.line(p.land[2], 1, "M-7.5 -11v9M-12 -6.5h9"); });
      c.path("#fff", "M" + n(c.A) + " 222V190Q100 178 220 190T" + n(c.B) + " 186V222Z");
      c.at(262, 194, 3.2, function () {
        c.path("#16203a", "M-5 -39Q-6 -47 0 -47Q6 -47 6 -39Q7 -26 12 -14Q4 -16 0 -18Q-6 -16 -9 -18Q-5 -28 -5 -39Z"); c.path("#f8fbff", "M-13 1Q-8 -14 -6 -28Q0 -33 6 -28Q8 -14 17 1Q8 -2 2 1Q-6 -2 -13 1Z"); c.path("#d3e1f0", "M5 -29Q8 -14 17 1Q10 -1 6 0Q6 -16 1 -28Z");
        c.path("#f8fbff", "M-5 -28L-17 -17L-15 -7L-10 -8L-4 -17ZM5 -28L16 -18L16 -7L11 -8L4 -17Z"); c.path("#8fb4dc", "M-6 -18h12v4h-12Z"); c.path("#fbeee8", "M-3.6 -41q3.6 -4 7.2 0q0 8 -3.6 9.5q-3.6 -1.5 -3.6 -9.5Z"); c.path("#16203a", "M-4.2 -39Q-4 -45 0 -45Q4.2 -45 4.4 -39Q2 -43 0 -43Q-2 -43 -4.2 -39Z"); c.line("#16203a", 0.6, "M-2.4 -37.5h1.6M1 -37.5h1.600"); c.path("#c8202c", "M-.8 -34.3h1.8v.9h-1.8Z");
      });
      c.line("#fff", 2.5, "M" + n(c.A) + " 120q70 -20 140 0t140 0t140 0t140 0t140 0M" + n(c.A + 40) + " 70q60 -16 120 0t120 0t120 0t120 0t120 0M" + n(c.A) + " 164q80 -14 160 0t160 0t160 0t160 0", 0.35); c.snow(90);
    }],
    // The Snow Maiden: birches in spring, the bonfire, a cloud of white mist
    110: [{ sky: ["#6f7fc0", "#f6c4b0"], orb: "#fff3d2", land: ["#8aa88a", "#5a8262", "#274a3c"] }, function (c, p) {
      c.sky(); c.orb(286, 116, 26); c.hills(p.land[0], 150, 9); c.trees("round", p.land[1], 178, 56, 34, 90, 330); c.hills(p.land[1], 178, 4);
      c.light("#ffb03a", 148, 158, 90, 0.75); c.line("#5f3a1c", 6, "M124 194L172 182M172 194L124 182"); c.path("#f2762a", "M122 186Q112 160 130 142Q130 154 138 152Q134 122 152 100Q152 122 164 134Q168 128 166 120Q186 146 174 186Z"); c.path("#ffd75e", "M134 186Q128 168 142 154Q144 162 150 156Q150 142 154 136Q170 160 162 186Z");
      c.path("#fff", "M196 100Q178 90 190 76Q176 58 198 54Q200 36 220 42Q236 28 246 44Q266 44 258 62Q272 74 254 84Q256 100 236 98Q216 110 196 100Z", 0.55); c.path("#fff", "M206 124Q196 112 210 104Q224 92 236 104Q250 110 238 122Q224 132 206 124Z", 0.45);
      c.at(222, 196, 1.9, function () { c.path("#e4f2fb", "M-15 0Q-8 -14 -5 -27Q0 -31 5 -27Q8 -14 15 0Q0 4 -15 0Z"); c.path("#8fc0e4", "M-15 0Q0 4 15 0L13.5 -4Q0 0 -13.5 -4ZM-1 -28h2v27h-2Z"); c.line("#e4f2fb", 3.5, "M-4 -25L-13 -34M4 -25L13 -34"); c.dot("#fbe3d6", 0, -33, 4.6); c.path("#8fc0e4", "M-6 -34Q-6 -43 0 -44Q6 -43 6 -34Q0 -38 -6 -34Z"); c.dot("#fff", 0, -40, 1.3); c.line("#e8cf96", 2.3, "M4 -31Q9 -22 6 -14"); });
      function birch(x, w) { c.path("#f4efe6", "M" + (x - w) + " 212L" + (x - w * 0.7) + " 0H" + (x + w * 0.7) + "L" + (x + w) + " 212Z"); var d = ""; for (var y = 14; y < 200; y += 17 + c.r() * 14) d += "M" + n(x - w * 0.6 + c.r() * w * 0.5) + " " + n(y) + "h" + n(w * (0.3 + c.r() * 0.6)); c.line("#3a3430", 2.5, d); }
      birch(36, 9); birch(74, 6); birch(352, 10); birch(318, 5); [-20, -76, -120, 420, 466, 520].forEach(function (x, i) { birch(x, 6 + i % 3 * 2); });
      var d = ""; for (var i = 0; i < 46 * (c.B - c.A) / 400; i++) { var x = c.A + c.r() * (c.B - c.A); if (x > 100 && x < 296) continue; d += "M" + n(x) + " " + n(c.r() * 46) + "q5 -5 9 0q-3 6 -9 0Z"; } c.path("#a8cc6a", d);
      c.path(p.land[2], "M" + n(c.A) + " 222V202Q200 190 " + n(c.B) + " 204V222Z");
    }],
    // Beowulf and Grendel: the bright hall and the thing in the marsh
    111: [{ sky: ["#141c2c", "#4f6a70"], orb: "#cfe0d8", land: ["#2f464c", "#1c2e33", "#0a1417"] }, function (c, p) {
      c.sky(); c.stars(14, 70); c.orb(338, 52, 18); c.hills(p.land[0], 146, 8); c.mist(148, 0.2); c.hills(p.land[1], 168, 4); c.light("#ff9a3c", 112, 130, 120, 0.7);
      c.path("#3a2212", "M34 172V124H190V172Z"); c.path("#5f3a1c", "M20 128Q34 92 52 66H172Q190 92 204 128Z"); c.line("#3a2212", 1.5, "M38 112H186M46 96H178M54 80H170"); c.line("#8a5a2a", 5, "M52 70L38 44M52 70L62 44M172 70L160 44M172 70L188 44"); c.path("#ffc35a", "M100 172V136q12 -14 24 0v36ZM52 140h14v14h-14ZM76 140h12v14h-12ZM136 140h12v14h-12ZM160 140h14v14h-14Z"); c.path("#ffc35a", "M100 172H124L146 206H86Z", 0.35);
      c.path(p.land[1], "M" + n(c.A) + " 222V172H" + n(c.B) + "V222Z", 0.9); c.path("#ffc35a", "M98 178h30v3h-30ZM90 190h46v3h-46Z", 0.5);
      c.path(p.land[2], "M232 222Q222 178 246 150Q236 128 250 108L242 98L254 101L254 88L265 96L272 82L279 94L290 84L292 97L306 92L301 106Q318 124 312 146Q346 160 350 222Z"); c.path(p.land[2], "M246 152Q214 146 204 118L192 104L202 108L200 92L210 106L216 92L218 110Q230 128 256 132ZM312 150Q344 150 356 176L350 206L336 180Z");
      c.path("#ff5a2a", "M256 118l14 5q-9 6 -14 -5ZM298 118l-14 5q9 6 14 -5Z"); c.light("#ff5a2a", 277, 120, 34, 0.45); c.path("#e8e0cc", "M262 138l4 9l4 -8l4 9l4 -9l4 9l4 -9l4 7l2 -8Q277 134 262 138Z");
      var d = "", t = ""; for (var x = c.A; x < c.B; x += 13) { var h = 20 + c.r() * 34, l = (c.r() - 0.5) * 10; d += "M" + n(x) + " 222q0 " + n(-h * 0.6) + " " + n(l) + " " + n(-h); t += "M" + n(x + l) + " " + n(222 - h) + "v-7"; } c.line(p.land[2], 1.8, d); c.line(p.land[2], 5, t); c.mist(200, 0.12);
    }],
    // Solomon and Ashmedai: the demon over Jerusalem, the king as a beggar on the road
    112: [{ sky: ["#d9772e", "#fbe0a0"], orb: "#fff6d8", land: ["#d9a45c", "#a86c34", "#54301c"] }, function (c, p) {
      c.sky(); c.light("#fff6d8", 246, 92, 130, 0.8); c.dot("#fff6d8", 246, 88, 54);
      c.at(246, 90, 1, function () {
        c.path("#6b2a34", "M-8 -18Q-34 -58 -88 -58Q-78 -44 -96 -30Q-78 -30 -78 -10Q-62 -20 -52 0Q-42 -12 -28 8Q-20 -4 -10 2ZM8 -18Q34 -58 88 -58Q78 -44 96 -30Q78 -30 78 -10Q62 -20 52 0Q42 -12 28 8Q20 -4 10 2Z");
        c.line("#4a1a2a", 1.8, "M-10 -14Q-40 -42 -88 -58M-10 -12Q-46 -28 -78 -10M-10 -8Q-34 -12 -52 0M10 -14Q40 -42 88 -58M10 -12Q46 -28 78 -10M10 -8Q34 -12 52 0");
        c.line("#4a1a2a", 3, "M-5 -42Q-18 -44 -16 -58M5 -42Q18 -44 16 -58"); c.line("#4a1a2a", 3.5, "M-5 22L-9 40l-7 5m7 -5l0 8m0 -8l7 5M5 22L9 40l-7 5m7 -5l0 8m0 -8l7 5"); c.line("#4a1a2a", 6, "M-10 -16L-22 4L-14 14M10 -16L22 4L14 14");
        c.path("#4a1a2a", "M-14 -20Q0 -28 14 -20L10 8L13 26Q0 32 -13 26L-10 8ZM-8 -36a8 9 0 1 1 16 0Q8 -28 0 -16Q-8 -28 -8 -36Z"); c.path("#d8a544", "M-12 6H12L13 11H-13Z"); c.path("#ffd75e", "M-5 -37l4 2q-2 3 -4 -2ZM5 -37l-4 2q2 3 4 -2Z");
      });
      c.hills("#e8bd78", 150, 6);
      c.path("#c98a48", "M" + n(c.A) + " 222V168H40V140h6v5h6v-5h6v5h6v-5h6v5h6v-5h6v14h12V122h30v28h10V134h8v-10h64v10h8v18h14V136h28v20h10v-10h6v5h6v-5h6v5h6v-5h6v22H" + n(c.B) + "V222Z");
      c.path("#f6d070", "M104 122q15 -26 30 0ZM168 124Q172 96 194 90Q216 96 220 124ZM238 136q14 -22 28 0Z"); c.line("#f6d070", 2, "M194 90v-10M119 110v-8M252 126v-8"); c.path("#7a4522", "M112 132h5v9h-5ZM122 132h5v9h-5ZM176 134h6v12h-6ZM190 134h6v12h-6ZM204 134h6v12h-6ZM246 142h4v8h-4ZM255 142h4v8h-4ZM64 168v-12q6 -8 12 0v12Z");
      c.path(p.land[1], "M" + n(c.A) + " 222V176Q100 160 210 178T" + n(c.B) + " 172V222Z"); c.path(p.land[2], "M" + n(c.A) + " 222V204Q120 184 230 202T" + n(c.B) + " 196V222Z");
      c.at(98, 200, 1.25, function () { c.path("#3a2018", "M-10 0Q-10 -22 -3 -29Q4 -31 7 -24Q9 -12 9 0Z"); c.dot("#c98a5a", 5, -32, 4.5); c.path("#3a2018", "M-1 -30Q0 -39 7 -37Q3 -34 2 -28Z"); c.path("#e8e0cc", "M5 -30q6 0 4 8q-5 -2 -4 -8Z"); c.line("#3a2018", 2, "M16 0V-32M6 -20L16 -22"); });
      [[348, 196, 1], [28, 198, 0.75], [-70, 200, 1], [470, 196, 0.9]].forEach(function (t) { c.at(t[0], t[1], t[2], function () { c.line("#54301c", 5, "M0 4Q-6 -30 4 -62"); c.path("#3f5a2a", "M4 -62Q-14 -78 -30 -58Q-14 -64 4 -60Q-18 -54 -18 -36Q-8 -52 4 -58Q24 -54 26 -34Q32 -56 6 -62Q24 -70 36 -58Q28 -78 4 -62Q0 -80 -12 -80Q0 -74 4 -62Z"); }); });
    }],
    // Bluebeard: the little door at the end of the gallery and its key
    113: [{ sky: ["#0c1430", "#1e3260"], orb: "#ff4a3a", land: ["#24386a", "#141f44", "#080d20"] }, function (c, p) {
      c.sky("#101a3c", "#1c2c58"); var d = "", x, y; for (y = 0; y < 184; y += 23) { d += "M" + n(c.A) + " " + y + "H" + n(c.B); for (x = Math.floor(c.A / 48) * 48 + (y / 23 % 2) * 24; x < c.B; x += 48) d += "M" + x + " " + y + "v23"; } c.line("#0a1128", 1.8, d, 0.7);
      c.path("#0a1128", "M" + n(c.A) + " 222V184H" + n(c.B) + "V222Z"); c.light("#ff3a2c", 200, 130, 130, 0.5); c.path("#4a5a8a", "M134 186V92Q136 30 200 24Q264 30 266 92V186Z"); c.path("#e0301e", "M146 186V94Q148 42 200 36Q252 42 254 94V186Z"); c.path("#ff8a4a", "M146 186V94Q147 66 162 52V186Z");
      c.path("#26386e", "M162 192V56Q178 40 200 36Q252 42 254 94V186Z"); c.line("#141f44", 2, "M184 40V190M207 38V189M230 46V188"); c.path("#0c1226", "M162 78L252 80V90L162 90ZM162 150L254 148V158L162 162Z"); c.line("#6a7ab0", 2.5, "M172 84h0M196 85h0M220 85h0M243 85h0M172 156h0M196 155h0M220 154h0M243 153h0");
      c.light("#ff4a3a", 176, 118, 30, 0.8); c.path("#0c1226", "M168 104h16v30h-16Z"); c.path("#ff6a3a", "M172.5 114a3.8 3.8 0 1 1 7 0l1.5 11h-10Z"); c.path("#e0301e", "M146 186L162 192L130 222H84Z", 0.55); c.path("#a01018", "M146 187Q170 188 176 196Q206 192 212 202Q196 210 166 206Q140 212 128 202Q130 192 146 187Z");
      [70, 330, -60, 460].forEach(function (x) { c.light("#ffb45a", x, 84, 46, 0.55); c.line("#0c1226", 3, "M" + x + " 116v-18m-8 0h16"); c.path("#ffd98a", "M" + x + " 72q8 12 4 18q-4 4 -8 0q-4 -6 4 -18Z"); });
      c.at(300, 150, 1.35, function () { c.line("#e0b04a", 6, "M0 -26a12 12 0 1 1 -.1 0"); c.line("#e0b04a", 6, "M0 -2V42"); c.path("#e0b04a", "M2 26h15v7h-5v4h5v8h-15Z"); c.path("#b3131f", "M-3 22h6v22a3 3 0 0 1 -6 0ZM4 34h13v11h-13Z"); c.path("#b3131f", "M9 50q4 6 0 8q-4 -2 0 -8Z"); });
    }],
    // Kotyhoroshko: the pea he grew from, the mace and the serpent
    114: [{ sky: ["#4fa0c8", "#f4e6a8"], orb: "#fff6c8", land: ["#a8bc5a", "#6f9a44", "#2f5a2c"] }, function (c, p) {
      c.sky(); c.orb(70, 56, 22); [[120, 40, 1], [320, 34, 0.8], [-60, 50, 1], [480, 46, 1]].forEach(function (o) { c.at(o[0], o[1], o[2], function () { c.path("#fff", "M-34 8Q-36 -4 -20 -5Q-14 -18 2 -13Q18 -18 22 -4Q38 -4 34 8Z", 0.75); }); });
      c.hills(p.land[0], 138, 8); c.hills("#e3c14e", 156, 4); c.hills(p.land[1], 172, 4);
      c.at(66, 176, 1.25, function () { c.path("#fbf6ea", "M-24 0V-22H24V0Z"); c.path("#d8a83c", "M-32 -19Q-22 -44 -14 -44H14Q22 -44 32 -19Z"); c.path("#3a78b0", "M-15 -15h10v9h-10ZM12 -15h8v9h-8Z"); c.path("#7a4522", "M0 0v-16h8V0Z"); });
      c.at(256, 74, 1, function () {
        c.path("#5a2a5a", "M-4 18Q10 -36 58 -48Q50 -34 62 -26Q52 -18 60 -6Q46 -8 48 20ZM44 14Q76 10 88 34Q98 48 112 40L110 32L122 42L112 54Q92 60 78 42Q66 28 40 30Q8 34 -4 18Z");
        c.line("#5a2a5a", 9, "M6 14Q-18 4 -14 -18Q-14 -30 -28 -28M4 18Q-28 18 -36 0Q-40 -8 -50 -4M4 24Q-20 36 -40 28Q-48 24 -56 30"); [[-28, -28], [-50, -4], [-56, 30]].forEach(function (h) { c.at(h[0], h[1], 1, function () { c.path("#5a2a5a", "M6 -7L10 -16L0 -8Q-14 -8 -22 0L-10 1L-20 7Q-8 11 4 6Z"); c.dot("#ffd75e", -4, -3, 1.7); }); }); c.path("#ff8a2a", "M-76 -2q-12 -6 -24 2q8 0 6 6q8 -6 18 -4ZM-80 34q-12 -4 -22 5q8 -1 8 5q6 -8 14 -6Z");
      });
      c.at(166, 200, 1.8, function () { c.path("#7a2f2a", "M-8 -10L-9 0H-2L0 -9L2 0H9L8 -10Z"); c.path("#fbf6ea", "M-9 -9Q-10 -28 -5 -30H5Q10 -28 9 -9Z"); c.path("#c8202c", "M-9 -13h18v4h-18ZM-1.5 -30h3v9h-3Z"); c.dot("#f2d2b0", 0, -35, 5); c.path("#5a3418", "M-5.5 -35Q-5 -42 0 -42Q6 -41 5.5 -35Q0 -39 -5.5 -35Z"); c.line("#fbf6ea", 4, "M7 -27L15 -36M-7 -27L-13 -17"); c.line("#4a3a30", 2.2, "M13 -31L20 -47"); c.dot("#6a7480", 21, -50, 6); c.path("#6a7480", "M21 -59l2 4h-4ZM30 -50l-4 2v-4ZM13 -53l4 0l-2 4ZM27 -57l-1 4l-3 -3Z"); });
      c.path(p.land[2], "M" + n(c.A) + " 222V204Q200 192 " + n(c.B) + " 204V222Z");
      function vine(x, t) { c.at(x, 214, t, function () { c.line("#3f8a34", 4, "M0 4Q-18 -40 6 -78T0 -160"); c.line("#3f8a34", 1.8, "M4 -74q18 -2 16 -14q-4 -8 -10 -2q0 6 6 4M-2 -30q-18 0 -18 -12q4 -8 10 -2"); c.path("#5fae44", "M-6 -30Q10 -48 28 -38Q16 -20 -6 -30ZM4 -92Q-14 -110 -30 -96Q-16 -82 4 -92ZM10 -110Q24 -128 38 -118Q30 -102 10 -110ZM-4 -56Q-22 -66 -32 -54Q-20 -42 -4 -56Z"); c.path("#8fd05a", "M8 -62Q30 -72 42 -44Q38 -34 28 -40Q12 -46 8 -62Z"); c.path("#d2f08a", "M15 -59a4.5 4.5 0 1 1 9 0a4.5 4.5 0 1 1 -9 0M23 -53a4.5 4.5 0 1 1 9 0a4.5 4.5 0 1 1 -9 0M29 -45a4 4 0 1 1 8 0a4 4 0 1 1 -8 0"); }); }
      vine(338, 1); vine(14, 0.55); vine(-90, 0.9); vine(480, 0.9);
    }]
  };

  /* The look of a cover that has no scene of its own: { scene, sky, flip }.
     tools/covers.mjs draws one link-preview picture per look, tools/build-pages.mjs picks by it.
     flip follows from the other two, so a look is named by them: "<genre>-<scene><sky>". */
  function look(genre, seed) {
    var h = mix(seed), scenes = SCENES[genre] || SCENES.epic, scene = h % scenes.length, sky = (h >>> 8) % 3;
    return { scene: scene, sky: sky, flip: (scene + sky) & 1 };
  }

  // The author's pick, "<genre>-<scene><sky>", as { genre, scene, sky, flip }; null for anything else.
  function picked(pick) {
    var m = /^([a-z]+)-(\d)([0-2])$/.exec(pick || "");
    if (!m || !SCENES.hasOwnProperty(m[1]) || !SCENES[m[1]][+m[2]]) return null;
    return { genre: m[1], scene: +m[2], sky: +m[3], flip: (+m[2] + +m[3]) & 1 };
  }

  function cover(genre, seed, W, H, pick) {
    W = W || 400; H = H || 220;
    if (!SCENES[genre]) genre = "epic";
    var l = picked(pick), own = l ? null : CLASSICS[seed];
    if (l) genre = l.genre; else l = look(genre, seed);
    var wide = W * 220 / H, A = 200 - wide / 2;
    // the same story always gives the same picture, so its gradients can share a name wherever it stands
    var c = pen(rng(mix(seed) % 2147483000 + 1), A, A + wide, own ? own[0] : SKIES[genre][l.sky], "jj" + genre + seed + (pick ? "p" + l.scene + l.sky : "") + "w" + Math.round(wide));
    (own ? own[1] : SCENES[genre][l.scene])(c, c.p);
    return '<svg viewBox="' + n(A) + " 0 " + n(wide) + ' 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">' +
      (!own && l.flip ? '<g transform="matrix(-1 0 0 1 400 0)">' + c.s + "</g>" : c.s) + "</svg>";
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
