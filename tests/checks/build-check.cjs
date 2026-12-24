// tools/build-pages.mjs against a stand-in for Google (fetch is replaced, nothing leaves the
// computer): readers' stories are read with an App Check token when APPCHECK_DEBUG_TOKEN is
// set, and a build that cannot read them fails instead of publishing the site without them.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const SITE = path.resolve(process.env.SITE || path.join(__dirname, "..", ".."));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "jojoing-build-"));
const ID = "BuildCheckTaleAaaaaa";

// Loaded before the builder: App Check and Firestore as MODE says.
const stub = path.join(TMP, "stub.mjs");
fs.writeFileSync(stub, `
import fs from "node:fs";
const mode = process.env.MODE, calls = [];
const json = (status, body) => new Response(JSON.stringify(body), { status });
const str = (v) => ({ stringValue: v });
const tale = { fields: { lang: str("ru"), genre: str("myth"), title: str("Проверка сборки"), summary: str("Описание"), body: str("Первый абзац."), authorName: str("Автор"), uid: str("u1"), sourceType: str("own"), sourceNote: str("") } };
globalThis.setTimeout = ((real) => (fn, ms, ...a) => real(fn, Math.min(ms, 5), ...a))(globalThis.setTimeout);
let failures = mode === "flaky" ? 2 : 0;
globalThis.fetch = async (url, o = {}) => {
  const token = (o.headers || {})["X-Firebase-AppCheck"] || "";
  calls.push({ url: String(url).split("?")[0], token, body: o.body || "" });
  fs.writeFileSync(process.env.CALLS, JSON.stringify(calls));
  // as Google does: the site's key is refused without the site's address, whatever the token
  if (/exchangeDebugToken/.test(url) && (o.headers || {}).Referer !== "https://jojoing.com/") return json(403, { error: "Permission denied on the service." });
  if (/exchangeDebugToken/.test(url)) return JSON.parse(o.body).debugToken === "good-debug" ? json(200, { token: "app-check-jwt", ttl: "3600s" }) : json(403, { error: "bad debug token" });
  if (failures-- > 0) return json(503, {});
  if (mode === "down") throw new TypeError("fetch failed");
  if (mode === "enforced" && token !== "app-check-jwt") return json(403, { error: "PERMISSION_DENIED" });
  if (/catalog\\/tales$/.test(String(url).split("?")[0])) return json(200, { fields: { items: { mapValue: { fields: { ${ID}: { mapValue: { fields: {} } } } } } } });
  return json(200, tale);
};
`);

let passed = 0, failed = 0;
function build(name, mode, debugToken, verify) {
  const site = path.join(TMP, "site");
  fs.rmSync(site, { recursive: true, force: true });
  fs.cpSync(SITE, site, { recursive: true, filter: (f) => !/[\\/](\.git|node_modules|tests|archive)([\\/]|$)/.test(f.slice(SITE.length)) });
  const callsFile = path.join(TMP, "calls.json");
  fs.writeFileSync(callsFile, "[]");
  const env = { ...process.env, MODE: mode, CALLS: callsFile, APPCHECK_DEBUG_TOKEN: debugToken };
  delete env.FIRESTORE_EMULATOR_HOST;
  const run = spawnSync(process.execPath, ["--import", require("node:url").pathToFileURL(stub).href, "tools/build-pages.mjs"], { cwd: site, env, encoding: "utf8" });
  const r = {
    ok: run.status === 0, out: run.stdout + run.stderr, calls: JSON.parse(fs.readFileSync(callsFile, "utf8")),
    page: fs.existsSync(path.join(site, "tale-" + ID + ".html")), inSitemap: fs.readFileSync(path.join(site, "sitemap.xml"), "utf8").includes("tale-" + ID)
  };
  const good = verify(r);
  if (good) { passed++; console.log("ok   " + name); } else { failed++; console.log("FAIL " + name + "\n     " + JSON.stringify({ ...r, out: r.out.slice(-600) })); }
}
const reads = (r) => r.calls.filter((c) => /firestore/.test(c.url));
build("App Check enforced, with the token: the story gets its page", "enforced", "good-debug",
  (r) => r.ok && r.page && r.inSitemap && reads(r).length === 2 && reads(r).every((c) => c.token === "app-check-jwt") && !r.out.includes("good-debug"));
build("App Check enforced, without the token: the build fails", "enforced", "", (r) => !r.ok && !r.page && /could not be read/.test(r.out));
build("a wrong debug token: the build fails and says why", "open", "bad-debug", (r) => !r.ok && /did not accept APPCHECK_DEBUG_TOKEN/.test(r.out) && !r.out.includes("bad-debug"));
build("not enforced, no token yet: works as before", "open", "", (r) => r.ok && r.page && reads(r).every((c) => !c.token));
build("a short outage is retried", "flaky", "", (r) => r.ok && r.page);
build("no connection: the build fails", "down", "", (r) => !r.ok && !r.page);
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`build pages: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
