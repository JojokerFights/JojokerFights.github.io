// App Check (js/config.js → firebase.appCheck): the token goes with Firestore
// requests, the footer and privacy page name reCAPTCHA, and the site keeps
// working when reCAPTCHA is blocked or stuck. Google is not contacted: reCAPTCHA,
// the token exchange and Firestore are answered by stubs, the Firebase SDK comes
// from node_modules.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const { serve } = require("../serve.cjs");
const SITE = path.resolve(process.env.SITE || path.join(__dirname, "..", ".."));
const SDK_DIR = path.join(__dirname, "..", "node_modules", "firebase");
const PORT = 8773;

const siteConfig = fs.readFileSync(path.join(SITE, "js/config.js"), "utf8").replace(/projectId: "[^"]*"/, 'projectId: "demo-check"');
if (!/siteKey: "[^"]*"/.test(siteConfig)) { console.log("FAIL js/config.js has no firebase.appCheck.siteKey"); process.exit(1); }
// The same config with a stub key, and with none (App Check off), whatever the real key is.
const withKey = siteConfig.replace(/siteKey: "[^"]*"/, 'siteKey: "test-site-key"');
const baseConfig = siteConfig.replace(/siteKey: "[^"]*"/, 'siteKey: ""');

// Enough of grecaptcha.enterprise for the SDK: ready, an invisible widget, execute.
const RECAPTCHA = 'var cbs=[];window.grecaptcha={enterprise:{ready:function(cb){setTimeout(cb,50)},render:function(el,o){cbs.push(o.callback);return 0},execute:function(){cbs.forEach(function(c){c()});return Promise.resolve("rc-token")}}};';
const STUCK = "window.grecaptcha={enterprise:{ready:function(){}}};";

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++; else { failed++; console.log("FAIL " + name + (detail ? "\n     " + detail : "")); }
}

async function visit(browser, { host = "jojoing.test", page = "index.html", config = withKey, recaptcha = RECAPTCHA, wait = 2500 } = {}) {
  const ctx = await browser.newContext({ locale: "ru-RU" });
  const seen = { exchange: [], tokens: [], recaptchaLoads: 0, csp: [], errors: [] };
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await ctx.route("**/js/config.js*", (r) => r.fulfill({ contentType: "text/javascript", body: config }));
  await ctx.route(/www\.gstatic\.com\/firebasejs\/[\d.]+\//, (r) => {
    const file = path.join(SDK_DIR, new URL(r.request().url()).pathname.split("/").pop());
    r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(file) });
  });
  await ctx.route(/www\.google\.com\/recaptcha\//, (r) => {
    seen.recaptchaLoads++;
    return recaptcha === null ? r.abort() : r.fulfill({ contentType: "text/javascript", body: recaptcha });
  });
  await ctx.route(/googleapis\.com/, (r) => {
    const req = r.request(), u = req.url();
    if (/firebaseappcheck/.test(u)) {
      seen.exchange.push(u.replace(/^.*:(\w+)\?.*$/, "$1"));
      return r.fulfill({ contentType: "application/json", body: '{"token":"stub-appcheck-token","ttl":"3600s"}' });
    }
    if (/firestore/.test(u)) {
      // Lite sends the token as a header, the full SDK inside the channel body.
      const h = req.headers()["x-firebase-appcheck"] || (/x-firebase-appcheck%3A([^%&]+)/i.exec(req.postData() || "") || [])[1] || "none";
      seen.tokens.push(h);
      return r.fulfill({ contentType: "application/json", body: '[{"readTime":"2026-01-01T00:00:00Z"}]' });
    }
    return r.fulfill({ contentType: "application/json", body: "{}" });
  });
  const p = await ctx.newPage();
  p.on("console", (m) => { if (/violates|Content Security/.test(m.text())) seen.csp.push(m.text().slice(0, 200)); });
  p.on("pageerror", (e) => seen.errors.push(e.message));
  await p.goto(`http://${host}:${PORT}/${page}`);
  await p.waitForTimeout(wait);
  seen.note = await p.$eval(".footer-note", (e) => e.textContent).catch(() => null);
  seen.privacyNote = await p.$eval("[data-appcheck-note]", (e) => !e.hidden).catch(() => null);
  await ctx.close();
  return seen;
}

(async () => {
  const srv = await serve(SITE, PORT);
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP jojoing.test 127.0.0.1"] });
  try {
    let s = await visit(browser);
    check("home: reCAPTCHA token is exchanged", s.exchange.includes("exchangeRecaptchaEnterpriseToken"), JSON.stringify(s.exchange));
    check("home: Firestore requests carry the App Check token", s.tokens.length > 0 && s.tokens.every((t) => t === "stub-appcheck-token"), JSON.stringify(s.tokens));
    check("home: footer names reCAPTCHA", /reCAPTCHA/.test(s.note || ""), s.note);
    check("home: no CSP errors", !s.csp.length, s.csp.join(" | "));
    check("home: no page errors", !s.errors.length, s.errors.join(" | "));

    s = await visit(browser, { page: "story.html#story-101", wait: 4000 });
    check("story (full Firestore): channel carries the token", s.tokens.length > 0 && s.tokens.every((t) => t === "stub-appcheck-token"), JSON.stringify(s.tokens));
    check("story: no CSP or page errors", !s.csp.length && !s.errors.length, s.csp.concat(s.errors).join(" | "));

    s = await visit(browser, { page: "privacy.html" });
    check("privacy: the reCAPTCHA paragraph is shown", s.privacyNote === true);

    s = await visit(browser, { recaptcha: null });
    check("reCAPTCHA blocked: Firestore still answers, without a token", s.tokens.length > 0 && s.tokens.every((t) => t === "none"), JSON.stringify(s.tokens));

    s = await visit(browser, { recaptcha: STUCK, wait: 10000 });
    check("reCAPTCHA stuck: Firestore goes on after the wait, without a token", s.tokens.length > 0 && s.tokens.every((t) => t === "none"), JSON.stringify(s.tokens));

    s = await visit(browser, { host: "127.0.0.1" });
    // (the SDK still loads reCAPTCHA there, but exchanges the debug token)
    check("localhost: debug token instead of reCAPTCHA", s.exchange.length && s.exchange.every((x) => x === "exchangeDebugToken"), JSON.stringify(s.exchange));

    s = await visit(browser, { config: baseConfig, page: "privacy.html" });
    check("no site key: App Check is off", s.recaptchaLoads === 0 && !s.exchange.length && s.tokens.every((t) => t === "none"), JSON.stringify(s));
    check("no site key: no reCAPTCHA note in the footer or on the privacy page", s.note === null && s.privacyNote === false);
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(`app check: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})();
