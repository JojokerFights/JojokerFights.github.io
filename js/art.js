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

  /* ---------- Home hero: castle on a hill, forest, moon and fireflies ---------- */

  function castle() {
    var body = "#0f2321", lit = "#1d3c38", win = "#f6c266";
    var s = "";
    s += '<g fill="' + body + '">';
    s += '<rect x="965" y="540" width="150" height="66"/>';
    for (var x = 965; x < 1112; x += 14) s += '<rect x="' + x + '" y="531" width="8" height="10"/>';
    s += '<rect x="1012" y="448" width="52" height="100"/><polygon points="1004,450 1038,372 1072,450"/>';
    s += '<rect x="962" y="492" width="30" height="50"/><polygon points="956,494 977,446 998,494"/>';
    s += '<rect x="1088" y="478" width="32" height="66"/><polygon points="1082,480 1104,422 1126,480"/>';
    s += "</g>";
    s += '<g fill="' + lit + '"><rect x="1046" y="448" width="18" height="100"/><polygon points="1038,372 1072,450 1038,450"/>' +
      '<rect x="1108" y="478" width="12" height="66"/><polygon points="1104,422 1126,480 1104,480"/><polygon points="977,446 998,494 977,494"/></g>';
    s += '<path d="M1038 372V348" stroke="' + body + '" stroke-width="2"/><path d="M1038 349l17 5-17 5z" fill="#c9862a"/>';
    s += '<path d="M1028 606v-24q12-16 24 0v24z" fill="#06120e"/>';
    var w = [[1031, 466, 7, 12], [1031, 500, 7, 12], [1050, 500, 6, 11], [974, 508, 6, 10], [1100, 496, 6, 11], [985, 562, 6, 10], [1082, 566, 6, 10]];
    w.forEach(function (o) {
      s += '<circle cx="' + (o[0] + o[2] / 2) + '" cy="' + (o[1] + o[3] / 2) + '" r="15" fill="' + win + '" opacity=".13"/>';
      s += '<rect x="' + o[0] + '" y="' + o[1] + '" width="' + o[2] + '" height="' + o[3] + '" rx="3" fill="' + win + '"/>';
    });
    return s;
  }

  function hero() {
    var r = rng(11), i, s = "";
    s += '<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">';
    // stars, kept to the right half so the title has clear sky
    s += '<g fill="#f4ecd0">';
    for (i = 0; i < 80; i++) {
      s += '<circle cx="' + Math.round(760 + r() * 840) + '" cy="' + Math.round(30 + r() * 420) + '" r="' + n(0.6 + r() * 1.5) + '" opacity="' + n(0.35 + r() * 0.6) + '"/>';
    }
    s += "</g>";
    // moon
    s += '<circle cx="1300" cy="270" r="170" fill="#f4ecd0" opacity=".02"/><circle cx="1300" cy="270" r="96" fill="#f4ecd0" opacity=".045"/>';
    s += '<circle cx="1300" cy="270" r="54" fill="#f2e9c9"/><circle cx="1284" cy="258" r="11" fill="#e3d8b2"/><circle cx="1316" cy="286" r="7" fill="#e3d8b2"/>';
    // far mountains, low on the left
    s += '<path d="M0 900V652L120 632 260 656 420 614 560 642 700 596 820 522 900 470 980 520 1060 452 1150 502 1240 432 1340 492 1450 440 1600 500V900z" fill="#1b3540"/>';
    s += '<path d="M900 470l-34 32 20-4zM1060 452l-28 30 18-3zM1240 432l-36 38 22-6zM1450 440l-30 28 20-4z" fill="#2b4b54"/>';
    s += '<ellipse cx="900" cy="640" rx="900" ry="34" fill="#cfe0d6" opacity=".07"/>';
    // the castle hill, the castle and the road up to it
    s += '<path d="M640 900V722C760 680 880 612 980 600C1060 590 1140 600 1220 630C1330 670 1460 700 1600 700V900z" fill="#13292a"/>';
    s += castle();
    s += '<path d="M1040 608C1000 650 1120 700 1010 760S820 840 760 905" fill="none" stroke="#e3c48a" stroke-width="7" stroke-linecap="round" opacity=".2"/>';
    s += '<ellipse cx="1150" cy="768" rx="640" ry="24" fill="#cfe0d6" opacity=".06"/>';
    // three rows of forest, kept low on the left under the title
    s += '<path fill="#10251f" d="' + pines(r, -20, 1620, 790, [18, 34], function (x) { return x < 720 ? 70 : 112; }) + '"/>';
    s += '<path fill="#0b1c17" d="' + pines(r, -20, 1620, 846, [26, 48], function (x) { return x < 720 ? 92 : x > 1350 ? 200 : 140; }) + '"/>';
    s += '<path fill="#06110d" d="' + pines(r, -30, 1640, 912, [40, 70], function (x) { return x < 720 ? 108 : x > 1390 ? 370 : 168; }) + '"/>';
    // fireflies
    s += '<g fill="#f7c86a">';
    for (i = 0; i < 30; i++) {
      var fx = Math.round(60 + r() * 1500), fy = Math.round(660 + r() * 220);
      s += '<g class="ff" style="animation-delay:-' + n(r() * 6) + "s;animation-duration:" + n(2.6 + r() * 3.4) + 's">' +
        '<circle cx="' + fx + '" cy="' + fy + '" r="9" opacity=".18"/><circle cx="' + fx + '" cy="' + fy + '" r="' + n(1.8 + r() * 1.4) + '"/></g>';
    }
    s += "</g></svg>";
    return s;
  }

  /* ---------- Bands of forest ---------- */

  function strip(kind) {
    var r = rng(kind === "footer" ? 5 : 23), s;
    if (kind === "footer") {
      s = '<svg viewBox="0 0 1600 90" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">';
      s += '<path fill="#1c3b2e" d="' + pines(r, -20, 1620, 92, [16, 30], function () { return 58; }) + '"/>';
      s += '<path fill="#08130e" d="' + pines(r, -20, 1620, 94, [22, 40], function () { return 44; }) + '"/>';
      return s + "</svg>";
    }
    s = '<svg viewBox="0 0 1600 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">';
    s += '<path d="M0 200V140L150 118 300 136 460 96 600 124 760 84 900 118 1050 70 1200 112 1360 80 1600 118V200z" fill="#1b3540"/>';
    s += '<path fill="#10251f" d="' + pines(r, -20, 1620, 172, [16, 30], function () { return 60; }) + '"/>';
    s += '<path fill="#06110d" d="' + pines(r, -20, 1620, 204, [24, 46], function (x) { return x > 1300 ? 120 : 76; }) + '"/>';
    return s + "</svg>";
  }

  /* ---------- Story covers ---------- */

  var PAL = {
    epic: { sky: ["#2a1b2c", "#c27a3a"], orb: "#f7cf7a", land: ["#6a3a28", "#43241b", "#24140f"] },
    fairy: { sky: ["#111f3b", "#4a6c9a"], orb: "#f3ecd2", land: ["#2f5468", "#1e3a48", "#10232c"] },
    dark: { sky: ["#110c18", "#4a3252"], orb: "#ddd2e3", land: ["#2c2036", "#1b1424", "#0d0912"] },
    myth: { sky: ["#0a1d27", "#2f7378"], orb: "#e6f3ef", land: ["#1d4b53", "#12333a", "#081b20"] }
  };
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
    var pal = PAL[genre] || PAL.epic, r = rng(seed * 97 + W), u = H / 220, id = "jj" + (++uid), s = "", i;
    s += '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">';
    s += '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + pal.sky[0] + '"/><stop offset="1" stop-color="' + pal.sky[1] + '"/></linearGradient>';
    if (genre === "dark") {
      s += '<mask id="' + id + 'm"><rect width="' + W + '" height="' + H + '" fill="#fff"/><circle cx="' + n(W * 0.78 + 9 * u) + '" cy="' + n(H * 0.22 - 5 * u) + '" r="' + n(18 * u) + '" fill="#000"/></mask>';
    }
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
      s += '<circle cx="' + n(W * 0.74) + '" cy="' + n(H * 0.6) + '" r="' + n(52 * u) + '" fill="' + pal.orb + '" opacity=".18"/>';
      s += '<circle cx="' + n(W * 0.74) + '" cy="' + n(H * 0.6) + '" r="' + n(30 * u) + '" fill="' + pal.orb + '"/>';
    } else if (genre === "fairy") {
      s += '<circle cx="' + n(W * 0.78) + '" cy="' + n(H * 0.24) + '" r="' + n(34 * u) + '" fill="' + pal.orb + '" opacity=".12"/>';
      s += '<circle cx="' + n(W * 0.78) + '" cy="' + n(H * 0.24) + '" r="' + n(19 * u) + '" fill="' + pal.orb + '"/>';
    } else if (genre === "dark") {
      s += '<circle cx="' + n(W * 0.78) + '" cy="' + n(H * 0.22) + '" r="' + n(17 * u) + '" fill="' + pal.orb + '" mask="url(#' + id + 'm)"/>';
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
        pts[2][1] = pts[3][1] = base - amp * 0.7;
        mark = [(pts[2][0] + pts[3][0]) / 2, base - amp * 0.7 + 2 * u, fill];
      }
      s += '<path d="' + ridge(pts, H + 2) + '" fill="' + fill + '"/>';
      if (k === 1) s += landmark(genre, mark[0], mark[1], u, fill);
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

  window.JOJO_ART = { hero: hero, strip: strip, cover: cover, book: book, divider: divider };
})();
