// Checks the security headers that Cloudflare adds in front of GitHub Pages
// (see cloudflare/security-headers.md). Talks to the live site, so it is not
// part of "npm run checks"; run it by hand: npm run check:headers
// Another address: SITE_URL=https://www.jojoing.com npm run check:headers
const BASE = (process.env.SITE_URL || "https://jojoing.com").replace(/\/$/, "");
const PAGES = ["/", "/stories.html", "/story.html", "/privacy.html", "/no-such-page"];
const WANT = {
  "strict-transport-security": (v) => /max-age=\d+/.test(v) && Number(v.match(/max-age=(\d+)/)[1]) >= 2592000,
  "x-content-type-options": (v) => v.toLowerCase() === "nosniff",
  "content-security-policy": (v) => /frame-ancestors\s+('self'|'none')/.test(v),
  "x-frame-options": (v) => /^(sameorigin|deny)$/i.test(v),
  "referrer-policy": (v) => /strict-origin-when-cross-origin|same-origin|no-referrer/.test(v),
  "permissions-policy": (v) => /camera=\(\)/.test(v) && /microphone=\(self\)/.test(v) // recording: cloudflare/voice.md
};
(async () => {
  const problems = [];
  for (const page of PAGES) {
    const res = await fetch(BASE + page, { redirect: "manual" });
    const row = [];
    for (const [name, ok] of Object.entries(WANT)) {
      if (name === "strict-transport-security" && !BASE.startsWith("https:")) continue;
      const v = res.headers.get(name);
      const good = v != null && ok(v);
      row.push((good ? "ok " : "NO ") + name);
      if (!good) problems.push(`${page}: ${name} = ${v == null ? "(missing)" : v}`);
    }
    console.log(String(res.status).padEnd(4), page.padEnd(16), row.join(" | "));
  }
  // long browser cache for fonts and versioned css/js (cloudflare/cache.md)
  const html = await (await fetch(BASE + "/")).text();
  const css = (html.match(/css\/style\.css\?v=[\w]+/) || [])[0];
  const maxAge = (h) => Number(((h || "").match(/max-age=(\d+)/) || [])[1] || 0);
  for (const file of ["/fonts/alegreya-cyrillic.woff2", css ? "/" + css : null]) {
    if (!file) { problems.push("no versioned css/style.css?v=… link on the home page"); continue; }
    const res = await fetch(BASE + file);
    const age = maxAge(res.headers.get("cache-control"));
    const good = res.status === 200 && age >= 30 * 86400;
    console.log(String(res.status).padEnd(4), file.padEnd(32), (good ? "ok " : "NO ") + "cache-control: " + (res.headers.get("cache-control") || "(missing)"));
    if (!good) problems.push(`${file}: browser cache ${age}s, expected 30 days or more`);
  }
  const http = BASE.replace(/^https:/, "http:");
  if (http !== BASE) {
    const r = await fetch(http + "/", { redirect: "manual" }).catch((e) => ({ status: 0, headers: new Headers(), e }));
    const loc = r.headers.get("location") || "";
    const good = r.status >= 301 && r.status <= 308 && loc.startsWith("https:");
    console.log(String(r.status).padEnd(4), "http:// → " + (loc || "(no redirect)"));
    if (!good) problems.push("http:// does not redirect to https://");
  }
  console.log(problems.length ? "PROBLEMS:\n  " + problems.join("\n  ") : "security headers OK");
  if (problems.length) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
