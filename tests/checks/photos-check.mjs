// Profile photos: the Worker (cloudflare/photos-worker.js) runs here in Node with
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

const db = { "admins/Moder": {}, "bans/Banned": { until: { nullValue: null } }, "bans/Served": { until: { timestampValue: "2020-01-01T00:00:00Z" } } };
let firestoreDown = false;
globalThis.fetch = async (url, init = {}) => {
  const json = (status, data) => new Response(JSON.stringify(data), { status });
  if (url === "https://firebaseappcheck.googleapis.com/v1/jwks") return json(200, { keys: jwks.site });
  if (url.startsWith("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@")) return json(200, { keys: jwks.signin });
  const m = /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/jojo-ing-45269\/databases\/\(default\)\/documents\/(.+)$/.exec(url);
  if (!m) throw new Error("unexpected request to " + url);
  if (firestoreDown || !init.headers["x-firebase-appcheck"] || !init.headers.authorization) return json(403, {});
  return db[m[1]] ? json(200, { fields: db[m[1]] }) : json(404, {});
};
const cache = new Map();
globalThis.caches = { default: { match: async (r) => cache.get(r.url), put: async (r, v) => { cache.set(r.url, v); } } };
const store = new Map();
const PHOTOS = {
  async put(k, v) { store.set(k, new Uint8Array(v)); },
  async get(k) { const v = store.get(k); return v ? { body: v, arrayBuffer: async () => v.slice().buffer } : null; },
  async head(k) { return store.has(k) ? {} : null; },
  async delete(ks) { [].concat(ks).forEach((k) => store.delete(k)); },
  // one at a time, so that paging is used
  async list({ prefix, cursor }) {
    const all = [...store.keys()].filter((k) => k.startsWith(prefix) && (!cursor || k > cursor)).sort();
    return { objects: all.slice(0, 1).map((key) => ({ key })), truncated: all.length > 1, cursor: all[0] };
  }
};
console.error = () => {};
const source = fs.readFileSync(path.join(SITE, "cloudflare/photos-worker.js"), "utf8");
const worker = (await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"))).default;
const BASE = "https://jojoing.com/api/photos";
async function call(method, p, { uid, token, check: c, body, origin = "https://jojoing.com", env = { PHOTOS } } = {}) {
  const headers = { origin };
  if (uid || token) headers.authorization = "Bearer " + (token || await signIn(uid));
  if (c !== null) headers["x-firebase-appcheck"] = c || await appCheck();
  const r = await worker.fetch(new Request(BASE + p, { method, headers, body: body && !(body instanceof Uint8Array) ? JSON.stringify(body) : body }), env);
  const bytes = new Uint8Array(await r.arrayBuffer());
  let data = null;
  try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { /* a picture */ }
  return { status: r.status, headers: r.headers, bytes, data };
}

/* ---- A JPEG with a place in it ---- */
const seg = (m, data) => [0xff, m, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
const text = (s) => [...Buffer.from(s)];
const frame = (w, h) => seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
const jpeg = ({ w = 320, h = 320, extra = [], end = [0xff, 0xd9], tail = [], scan = [1, 2, 0xff, 0, 3, 0xff, 0xd0, 4] } = {}) => Uint8Array.from([
  0xff, 0xd8, ...seg(0xe0, text("JFIF\0")), ...seg(0xe1, text("Exif\0\0GPS 32.08,34.78")), ...extra, ...seg(0xdb, Array(65).fill(1)), ...frame(w, h),
  ...seg(0xc4, Array(20).fill(0)), ...seg(0xda, [1, 1, 0, 0, 63, 0]), ...scan, ...end, ...tail]);
const has = (b, s) => Buffer.from(b).includes(s);

/* ---- Who may send ---- */
check("says it is ready", (await call("GET", "")).data.ready === true);
check("says it is not set up", (await call("GET", "", { env: {} })).data.ready === false);
check("no bucket: 503", (await call("POST", "", { uid: "Vera", body: jpeg(), env: {} })).status === 503);
check("no App Check: refused", (await call("POST", "", { uid: "Vera", body: jpeg(), check: null })).status === 403);
check("another app's App Check: refused", (await call("POST", "", { uid: "Vera", body: jpeg(), check: await appCheck({ sub: "1:1:web:x" }) })).status === 403);
check("not signed in: refused", (await call("POST", "", { body: jpeg() })).status === 403);
check("a forged sign-in: refused", (await call("POST", "", { token: await signIn("Vera", {}, strangerKey), body: jpeg() })).status === 403);
check("an expired sign-in: refused", (await call("POST", "", { token: await signIn("Vera", { exp: 1000 }), body: jpeg() })).status === 403);
check("a sign-in to another project: refused", (await call("POST", "", { token: await signIn("Vera", { aud: "other" }), body: jpeg() })).status === 403);
check("an unsigned token: refused", (await call("POST", "", { token: b64('{"alg":"none"}') + "." + b64('{"sub":"Vera","exp":9999999999}') + ".", body: jpeg() })).status === 403);
check("another site's page: refused", (await call("POST", "", { uid: "Vera", body: jpeg(), origin: "https://evil.example" })).data.error === "origin");
check("email not confirmed: refused", (await call("POST", "", { token: await signIn("Vera", { email_verified: false }), body: jpeg() })).data.error === "email");
check("a blocked reader: refused", (await call("POST", "", { uid: "Banned", body: jpeg() })).data.error === "blocked");
check("a block that is over: accepted", (await call("POST", "", { uid: "Served", body: jpeg() })).status === 200);

/* ---- What may be sent ---- */
const bad = async (body) => (await call("POST", "", { uid: "Vera", body })).data.error;
check("not a picture", await bad(Uint8Array.from(text("<script>alert(1)</script>"))) === "picture");
check("nothing", await bad(new Uint8Array(0)) === "picture");
check("too big a file", await bad(new Uint8Array(200 * 1024 + 1)) === "size");
check("too many pixels", await bad(jpeg({ w: 4000 })) === "picture");
check("cut off", await bad(jpeg({ end: [] })) === "picture");
check("no drawing", await bad(Uint8Array.from([0xff, 0xd8, ...frame(320, 320), 0xff, 0xd9])) === "picture");

const sent = await call("POST", "", { uid: "Vera", body: jpeg({ extra: [...seg(0xfe, text("secret note")), ...seg(0xe2, text("profile"))], tail: text("hidden after the end") }) });
const id1 = sent.data.id;
check("a photo is taken in", sent.status === 200 && /^[A-Za-z0-9]{20}$/.test(id1), JSON.stringify(sent.data));
const kept = store.get(`wait/Vera/${id1}.jpg`);
check("the place, notes and the tail are gone", kept && !["GPS", "Exif", "secret", "profile", "hidden", "JFIF"].some((s) => has(kept, s)));
check("the picture itself is whole", kept && has(kept, Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4, 0xff, 0xd9])) && kept[0] === 0xff && kept[1] === 0xd8);
check("another at once: wait", (await call("POST", "", { uid: "Vera", body: jpeg() })).status === 429);
cache.clear();
const id2 = (await call("POST", "", { uid: "Vera", body: jpeg() })).data.id;
check("a new one replaces the waiting one", !store.has(`wait/Vera/${id1}.jpg`) && store.has(`wait/Vera/${id2}.jpg`));

/* ---- Who sees and decides ---- */
check("waiting: not public", (await call("GET", `/Vera/${id2}.jpg`, { check: null })).status === 404);
check("waiting: not for a stranger", (await call("GET", `/wait/Vera/${id2}.jpg`, { uid: "Boris" })).status === 403);
check("waiting: not for a guest", (await call("GET", `/wait/Vera/${id2}.jpg`, { check: null })).status === 403);
check("waiting: its reader sees it", (await call("GET", `/wait/Vera/${id2}.jpg`, { uid: "Vera" })).status === 200);
const seen = await call("GET", `/wait/Vera/${id2}.jpg`, { uid: "Moder" });
check("waiting: the team sees it, nothing is cached", seen.status === 200 && /no-store/.test(seen.headers.get("cache-control")));
check("a reader cannot approve", (await call("POST", "/approve", { uid: "Vera", body: { uid: "Vera", id: id2 } })).status === 403 && store.has(`wait/Vera/${id2}.jpg`));
firestoreDown = true;
check("the team cannot be checked: nobody approves", (await call("POST", "/approve", { uid: "Moder", body: { uid: "Vera", id: id2 } })).status === 502);
firestoreDown = false;
check("a photo that is gone cannot be approved", (await call("POST", "/approve", { uid: "Moder", body: { uid: "Vera", id: id1 } })).status === 404);
check("the team approves", (await call("POST", "/approve", { uid: "Moder", body: { uid: "Vera", id: id2 } })).status === 200);
check("approving twice is fine", (await call("POST", "/approve", { uid: "Moder", body: { uid: "Vera", id: id2 } })).status === 200);
const open = await call("GET", `/Vera/${id2}.jpg`, { check: null });
check("approved: everyone sees a JPEG", open.status === 200 && open.headers.get("content-type") === "image/jpeg" && open.headers.get("x-content-type-options") === "nosniff" && open.bytes.length === store.get(`show/Vera/${id2}.jpg`).length);
check("odd addresses", (await call("GET", "/../../Vera/x.jpg", { check: null })).status === 404 && (await call("GET", "/Vera", { check: null })).status === 404 && (await call("GET", `/Vera/${id2}.png`, { check: null })).status === 404);

cache.clear();
const id3 = (await call("POST", "", { uid: "Vera", body: jpeg() })).data.id;
check("the old photo stays while the new one waits", store.has(`show/Vera/${id2}.jpg`));
await call("POST", "/approve", { uid: "Moder", body: { uid: "Vera", id: id3 } });
check("the new one takes its place", !store.has(`show/Vera/${id2}.jpg`) && store.has(`show/Vera/${id3}.jpg`));

/* ---- Deleting ---- */
check("a stranger cannot delete", (await call("POST", "/drop", { uid: "Boris", body: { uid: "Vera" } })).status === 403 && store.has(`show/Vera/${id3}.jpg`));
cache.clear();
const id4 = (await call("POST", "", { uid: "Vera", body: jpeg() })).data.id;
await call("POST", "/drop", { uid: "Moder", body: { uid: "Vera", id: id4 } });
check("one refused, the shown one stays", !store.has(`wait/Vera/${id4}.jpg`) && store.has(`show/Vera/${id3}.jpg`));
check("bad ids", (await call("POST", "/drop", { uid: "Vera", body: { uid: "../Vera" } })).status === 400 && (await call("POST", "/drop", { uid: "Vera", body: { uid: "Vera", id: "x" } })).status === 400);
store.set("show/VeraTwo/AAAAAAAAAAAAAAAAAAAA.jpg", new Uint8Array(1));
store.set("show/Vera/BBBBBBBBBBBBBBBBBBBB.jpg", new Uint8Array(1));
check("a reader deletes all of theirs", (await call("POST", "/drop", { token: await signIn("Vera", { email_verified: false }), body: { uid: "Vera" } })).status === 200 && ![...store.keys()].some((k) => k.includes("/Vera/")));
check("and nobody else's", store.has("show/VeraTwo/AAAAAAAAAAAAAAAAAAAA.jpg"));
check("other methods: 405", (await call("PUT", "", { uid: "Vera", body: jpeg() })).status === 405);

console.log(`photos: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
