// Recorded voices: the Worker (cloudflare/voice-worker.js) runs here in Node with
// stand-ins for R2, Google's keys, Firestore and Cloudflare's cache.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(process.env.SITE || path.join(HERE, "..", ".."));
let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++; else { failed++; console.log("FAIL " + name + (detail ? "\n     " + detail : "")); }
}

/* ---- Stand-ins ---- */
const b64 = (x) => Buffer.from(x).toString("base64url");
const RSA = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
const [siteKey, signinKey, strangerKey] = await Promise.all([0, 1, 2].map(() => crypto.subtle.generateKey(RSA, true, ["sign", "verify"])));
const jwkOf = async (k, kid) => ({ ...(await crypto.subtle.exportKey("jwk", k.publicKey)), kid });
const jwks = { site: [await jwkOf(siteKey, "s1")], signin: [await jwkOf(signinKey, "u1")] };
async function jwt(pair, kid, claims, header = {}) {
  const head = b64(JSON.stringify({ alg: "RS256", typ: "JWT", kid, ...header })) + "." + b64(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 600, ...claims }));
  return head + "." + b64(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, Buffer.from(head))));
}
const appCheck = (c = {}) => jwt(siteKey, "s1", { iss: "https://firebaseappcheck.googleapis.com/475184734405", aud: ["projects/475184734405"], sub: "1:475184734405:web:bd0af0cb86dea76d2dd0ac", ...c });
const signIn = (uid, c = {}, pair = signinKey) => jwt(pair, "u1", { iss: "https://securetoken.google.com/jojo-ing-45269", aud: "jojo-ing-45269", sub: uid, email_verified: true, ...c });

const S1 = "StoryOneAaaaaaaaaaaa", M1 = "MessageOneAaaaaaaaaa", CHAT = "Gleb_Vera";
const later = { timestampValue: new Date(Date.now() + 864e5).toISOString() };
const db = { "admins/Moder": {}, "bans/Banned": { until: { nullValue: null } }, ["tales/" + S1]: { uid: { stringValue: "Vera" } } };
// what the rules refuse: a path → who may read it
const allowed = { ["dmVoice/" + CHAT]: ["Vera", "Gleb"], ["dms/" + CHAT + "/msgs/" + M1]: ["Vera", "Gleb"] };
let firestoreDown = false;
globalThis.fetch = async (url, init = {}) => {
  const json = (status, data) => new Response(JSON.stringify(data), { status });
  if (url === "https://firebaseappcheck.googleapis.com/v1/jwks") return json(200, { keys: jwks.site });
  if (url.startsWith("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@")) return json(200, { keys: jwks.signin });
  const m = /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/jojo-ing-45269\/databases\/\(default\)\/documents\/(.+)$/.exec(url);
  if (!m) throw new Error("unexpected request to " + url);
  if (firestoreDown || !init.headers["x-firebase-appcheck"] || !init.headers.authorization) return json(403, {});
  const uid = JSON.parse(Buffer.from(init.headers.authorization.split(".")[1], "base64url")).sub;
  if (m[1].startsWith("dm") && !(allowed[m[1]] || []).includes(uid)) return json(403, {});
  return db[m[1]] ? json(200, { fields: db[m[1]] }) : json(404, {});
};
const cache = new Map();
globalThis.caches = { default: { match: async (r) => cache.get(r.url), put: async (r, v) => { cache.set(r.url, v); } } };
const store = new Map();
const VOICE = {
  async put(k, v, o = {}) { store.set(k, { bytes: new Uint8Array(await new Response(v).arrayBuffer()), meta: o.httpMetadata }); },
  async get(k, o = {}) {
    const x = store.get(k);
    if (!x) return null;
    let r = o.range;
    if (r instanceof Headers) { // as R2 reads the Range header
      const m = /^bytes=(\d*)-(\d*)$/.exec(r.get("range") || ""), size = x.bytes.length;
      r = !m ? undefined : m[1] === "" ? { offset: size - Math.min(size, +m[2]), length: Math.min(size, +m[2]) } : { offset: +m[1], length: Math.min(size - 1, m[2] === "" ? size : +m[2]) - m[1] + 1 };
      if (r && r.offset >= size) throw new Error("get: The requested range is not satisfiable (10039)");
    }
    const part = r ? x.bytes.slice(r.offset, r.offset + r.length) : x.bytes;
    return { size: x.bytes.length, range: r, httpMetadata: x.meta, body: new Response(part).body, arrayBuffer: async () => part.slice().buffer };
  },
  async head(k) { return store.has(k) ? {} : null; },
  async delete(ks) { [].concat(ks).forEach((k) => store.delete(k)); },
  // one at a time, so that paging is used
  async list({ prefix, cursor }) {
    const all = [...store.keys()].filter((k) => k.startsWith(prefix) && (!cursor || k > cursor)).sort();
    return { objects: all.slice(0, 1).map((key) => ({ key })), truncated: all.length > 1, cursor: all[0] };
  }
};
console.error = () => {};
const source = fs.readFileSync(path.join(SITE, "cloudflare/voice-worker.js"), "utf8");
const worker = (await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"))).default;
const BASE = "https://jojoing.com/api/voice";
async function call(method, p, { uid, token, check: c, body, type, range, length, origin = "https://jojoing.com", env = { VOICE } } = {}) {
  const headers = { origin };
  if (uid || token) headers.authorization = "Bearer " + (token || await signIn(uid));
  if (c !== null) headers["x-firebase-appcheck"] = c || await appCheck();
  if (type) headers["content-type"] = type;
  if (range) headers.range = range;
  if (body instanceof Uint8Array) headers["content-length"] = String(length ?? body.length);
  const r = await worker.fetch(new Request(BASE + p, { method, headers, body: body && !(body instanceof Uint8Array) ? JSON.stringify(body) : body }), env);
  const bytes = new Uint8Array(await r.arrayBuffer());
  let data = null;
  try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { /* a picture */ }
  return { status: r.status, headers: r.headers, bytes, data };
}

/* ---- Sounds ---- */
const sound = (head, n = 400) => Uint8Array.from([...head, ...Array(n).fill(7)]);
const mp4 = sound([0, 0, 0, 24, ...Buffer.from("ftypM4A ")]), webm = sound([0x1a, 0x45, 0xdf, 0xa3]), ogg = sound([...Buffer.from("OggS")]), mp3 = sound([0xff, 0xfb, 0x90, 0]);
const html = sound([...Buffer.from("<html><script>")]);
const MP4 = { body: mp4, type: "audio/mp4" };
const rest = () => cache.clear(); // the pauses are over
const dm = `/dm/${CHAT}/${M1}`;

check("says it is ready", (await call("GET", "")).data.ready === true);
check("says it is not set up", (await call("GET", "", { env: {} })).data.ready === false);
check("no bucket: 503", (await call("POST", dm, { uid: "Vera", ...MP4, env: {} })).status === 503);

/* ---- Voice messages ---- */
check("message: no App Check", (await call("POST", dm, { uid: "Vera", ...MP4, check: null })).status === 403);
check("message: not signed in", (await call("POST", dm, MP4)).status === 403);
check("message: another site", (await call("POST", dm, { uid: "Vera", ...MP4, origin: "https://evil.example" })).status === 403);
check("message: someone else's conversation", (await call("POST", dm, { uid: "Zed", ...MP4 })).status === 400);
check("message: the rules refuse", (await call("POST", `/dm/Banned_Vera/${M1}`, { uid: "Vera", ...MP4 })).data.error === "mutual");
check("message: odd id", (await call("POST", `/dm/${CHAT}/..%2Fx`, { uid: "Vera", ...MP4 })).status === 400);
check("nothing was kept", store.size === 0);
check("message: kept", (await call("POST", dm, { uid: "Vera", ...MP4 })).status === 200 && store.has(`dm/Vera/${CHAT}/${M1}`));
check("message: too soon", (await call("POST", dm, { uid: "Vera", ...MP4 })).status === 429); rest();
check("message: not recorded over", (await call("POST", dm, { uid: "Vera", ...MP4 })).status === 409); rest();
const M2 = "MessageTwoBbbbbbbbbb";
check("message: a page is not a sound", (await call("POST", `/dm/${CHAT}/${M2}`, { uid: "Vera", body: html, type: "audio/mp4" })).status === 400 && store.size === 1); rest();
check("message: wrong type", (await call("POST", `/dm/${CHAT}/${M2}`, { uid: "Vera", body: html, type: "text/html" })).status === 400); rest();
check("message: too long", (await call("POST", `/dm/${CHAT}/${M2}`, { uid: "Vera", ...MP4, length: 2e6 })).status === 413); rest();
check("message: no length", (await call("POST", `/dm/${CHAT}/${M2}`, { uid: "Vera", ...MP4, length: "" })).status === 413); rest();
check("message: not heard before it is written", (await call("GET", dm, { uid: "Gleb" })).status === 404);
db["dms/" + CHAT + "/msgs/" + M1] = { uid: { stringValue: "Vera" }, voice: { integerValue: "5" }, expireAt: later };
{
  const r = await call("GET", dm, { uid: "Gleb" });
  check("message: the other reader hears it", r.status === 200 && r.bytes.length === mp4.length && r.headers.get("content-type") === "audio/mp4" && /no-store/.test(r.headers.get("cache-control")));
}
check("message: a stranger does not", (await call("GET", dm, { uid: "Zed" })).status === 403);
check("message: nor the team without a report", (await call("GET", dm, { uid: "Moder" })).status === 403);
check("message: nor without signing in", (await call("GET", dm)).status === 403);
db["dms/" + CHAT + "/msgs/" + M1].expireAt = { timestampValue: "2020-01-01T00:00:00Z" };
check("message: silent after its 30 days", (await call("GET", dm, { uid: "Gleb" })).status === 404);
check("message: the other reader cannot delete it", (await call("POST", "/drop", { uid: "Gleb", body: { uid: "Vera", chat: CHAT, id: M1 } })).status === 403);
check("message: its reader can", (await call("POST", "/drop", { uid: "Vera", body: { uid: "Vera", chat: CHAT, id: M1 } })).status === 200 && store.size === 0);

/* ---- Readings ---- */
const send = (uid, body = mp3, type = "audio/mpeg", extra = {}) => { rest(); return call("POST", "/story/" + S1, { uid, body, type, ...extra }); };
check("reading: someone else's story", (await send("Gleb")).status === 403);
check("reading: a story that is not there", (await call("POST", "/story/StoryTwoBbbbbbbbbbbb", { uid: "Vera", body: mp3, type: "audio/mpeg" })).status === 403);
check("reading: email not confirmed", (await send("", mp3, "audio/mpeg", { token: await signIn("Vera", { email_verified: false }) })).data.error === "email");
db["tales/" + S1].uid.stringValue = "Banned";
check("reading: blocked", (await send("Banned")).data.error === "blocked");
db["tales/" + S1].uid.stringValue = "Vera";
check("reading: too big", (await send("Vera", mp3, "audio/mpeg", { length: 31 * 1024 * 1024 })).status === 413);
for (const [name, b, type] of [["mp4", mp4, "audio/mp4"], ["webm", webm, "audio/webm;codecs=opus"], ["ogg", ogg, "audio/ogg"], ["mp3", mp3, "audio/mpeg"]]) check("reading: " + name, (await send("Vera", b, type)).status === 200);
check("reading: one waits at a time", store.size === 1);
const { id } = (await send("Vera")).data;
check("reading: too soon", (await call("POST", "/story/" + S1, { uid: "Vera", body: mp3, type: "audio/mpeg" })).status === 429);
const wait = `/wait/Vera/${S1}/${id}`, shown = `/story/Vera/${S1}/${id}`;
check("reading: waiting, nobody hears it", (await call("GET", shown)).status === 404 && (await call("GET", wait)).status === 403 && (await call("GET", wait, { uid: "Gleb" })).status === 403);
check("reading: its author and the team do", (await call("GET", wait, { uid: "Vera" })).status === 200 && (await call("GET", wait, { uid: "Moder" })).status === 200);
check("reading: the author cannot approve", (await call("POST", "/approve", { uid: "Vera", body: { uid: "Vera", story: S1, id } })).status === 403);
check("reading: the team approves, twice is fine", (await call("POST", "/approve", { uid: "Moder", body: { uid: "Vera", story: S1, id } })).status === 200 && (await call("POST", "/approve", { uid: "Moder", body: { uid: "Vera", story: S1, id } })).status === 200);
{
  const all = await call("GET", shown, { check: null }), part = await call("GET", shown, { check: null, range: "bytes=2-5" }), end = await call("GET", shown, { range: "bytes=400-" });
  check("reading: everyone hears it", all.status === 200 && all.headers.get("accept-ranges") === "bytes" && all.headers.get("content-type") === "audio/mpeg" && all.headers.get("content-length") === String(mp3.length));
  check("reading: a part", part.status === 206 && part.bytes.length === 4 && part.headers.get("content-range") === `bytes 2-5/${mp3.length}`, part.headers.get("content-range"));
  check("reading: the rest", end.status === 206 && end.bytes.length === mp3.length - 400);
  check("reading: past the end", (await call("GET", shown, { range: "bytes=9999-" })).status === 416);
}
const second = (await send("Vera", ogg, "audio/ogg")).data.id;
check("reading: the old one sounds while the new one waits", (await call("GET", shown)).status === 200);
await call("POST", "/approve", { uid: "Moder", body: { uid: "Vera", story: S1, id: second } });
check("reading: the new one takes its place", (await call("GET", shown)).status === 404 && (await call("GET", `/story/Vera/${S1}/${second}`)).status === 200);

/* ---- Deleting ---- */
check("drop: a stranger", (await call("POST", "/drop", { uid: "Gleb", body: { uid: "Vera", story: S1 } })).status === 403);
for (const bad of [{}, { uid: "a/b" }, { uid: "Vera", id }, { uid: "Vera", chat: CHAT }, { uid: "Vera", story: "x" }, { uid: "Vera", chat: "Vera", id }]) check("drop: odd " + JSON.stringify(bad), (await call("POST", "/drop", { uid: "Vera", body: bad })).status === 400);
check("drop: the team takes a story's readings down", (await call("POST", "/drop", { uid: "Moder", body: { uid: "Vera", story: S1 } })).status === 200 && store.size === 0);
await send("Vera"); await call("POST", dm, { uid: "Vera", ...MP4 }); rest(); await call("POST", dm, { uid: "Gleb", ...MP4 });
check("drop: everything of one reader, nothing of another", store.size === 3 && (await call("POST", "/drop", { uid: "Vera", body: { uid: "Vera" } })).status === 200 && [...store.keys()].join() === `dm/Gleb/${CHAT}/${M1}`, [...store.keys()].join());
for (const p of ["/nothing", "/constructor", "/dm/x", "/story/Vera", "/wait/a/b/c/d"]) check("no such address " + p, (await call("GET", p, { uid: "Vera" })).status === 404 && (await call("POST", p, { uid: "Vera", body: {} })).status >= 400);
firestoreDown = true; rest();
check("the database refuses: nothing goes through", (await send("Vera")).status === 403);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
