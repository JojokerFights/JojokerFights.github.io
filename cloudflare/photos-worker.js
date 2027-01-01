// Cloudflare Worker: readers' profile photos (jojoing.com/api/photos).
//
// A reader's browser shrinks the picture to a small square JPEG and sends it here.
// The Worker checks that the request comes from the site (Firebase App Check) and
// from a signed-in reader with a confirmed email (the Firebase ID token), removes
// everything but the picture itself from the file (EXIF with the place it was taken,
// comments, previews) and keeps it in a private R2 bucket. Nobody but that reader and
// the team can open it until a moderator approves it; only then does it get an
// address everyone can read.
//
// Setup, step by step: cloudflare/photos.md. In short:
//   Cloudflare dashboard → Workers & Pages → Create → Worker, paste this file,
//   Bindings → Add binding → R2 bucket: name PHOTOS, bucket jojoing-photos,
//   Settings → Domains & Routes → Add route: jojoing.com/api/photos*
// Check: https://jojoing.com/api/photos answers {"ok":true,"ready":true}.
//
// In the bucket: wait/<uid>/<id>.jpg (waiting for a moderator) and
// show/<uid>/<id>.jpg (approved). What is decided and why is in Firestore,
// photos/{uid} (firestore.rules); the site's side is js/photos.js.
//
// Requests
//   GET  /api/photos                       is it set up
//   GET  /api/photos/<uid>/<id>.jpg        an approved photo, for everyone
//   GET  /api/photos/wait/<uid>/<id>.jpg   a waiting one, for its reader and the team
//   POST /api/photos                       the JPEG itself → { ok, id }
//   POST /api/photos/approve { uid, id }   the team: show it, drop the reader's older ones
//   POST /api/photos/drop { uid, id? }     its reader or the team: delete one, or all of them
// This folder is not published with the site (see .github/workflows/static.yml).

const SITE = "https://jojoing.com";
// From js/config.js → firebase (all public).
const PROJECT_ID = "jojo-ing-45269";
const PROJECT_NUMBER = "475184734405";
const FIREBASE_APP = "1:475184734405:web:bd0af0cb86dea76d2dd0ac";
const APPCHECK_KEYS = "https://firebaseappcheck.googleapis.com/v1/jwks";
const SIGNIN_KEYS = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const DATABASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/`;

const MAX_BYTES = 200 * 1024;
const MIN_SIDE = 64, MAX_SIDE = 400; // js/photos.js sends 320 × 320
const PAUSE = 60; // seconds between two photos of one reader
const UID = /^[A-Za-z0-9]{1,128}$/;
const ID = /^[A-Za-z0-9]{20}$/;

/* ---------- Who is asking: tokens signed by Google ---------- */

const bytes = (s) => new TextEncoder().encode(s);
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const keys = {}; // url → { at, list }

async function signKey(url, kid) {
  const known = keys[url];
  if (known && Date.now() - known.at < 6 * 3600e3) {
    const key = known.list.find((k) => k.kid === kid);
    if (key) return key;
    if (Date.now() - known.at < 60e3) return null; // asked a moment ago: an unknown key is a forged one
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error("keys: " + r.status);
  keys[url] = { at: Date.now(), list: (await r.json()).keys || [] };
  return keys[url].list.find((k) => k.kid === kid) || null;
}

/* The token's claims if Google signed it and it has not expired, or null. */
async function readJwt(token, url) {
  let head, body, sig, header, claims;
  try {
    [head, body, sig] = String(token).split(".");
    header = JSON.parse(new TextDecoder().decode(unb64(head)));
    claims = JSON.parse(new TextDecoder().decode(unb64(body)));
    sig = unb64(sig);
  } catch { return null; }
  if (header.alg !== "RS256" || !(claims.exp * 1000 > Date.now())) return null;
  const jwk = await signKey(url, header.kid);
  if (!jwk) return null;
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e }, alg, false, ["verify"]);
  return (await crypto.subtle.verify(alg, key, sig, bytes(head + "." + body))) ? claims : null;
}

async function fromSite(token) {
  const c = await readJwt(token, APPCHECK_KEYS);
  return !!c && c.iss === "https://firebaseappcheck.googleapis.com/" + PROJECT_NUMBER
    && [].concat(c.aud).includes("projects/" + PROJECT_NUMBER) && c.sub === FIREBASE_APP;
}

/* { uid, verified, ask } of the signed-in reader, or null. */
async function reader(request) {
  const check = request.headers.get("x-firebase-appcheck") || "";
  const token = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
  if (!(await fromSite(check))) return null;
  const c = await readJwt(token, SIGNIN_KEYS);
  if (!c || c.iss !== "https://securetoken.google.com/" + PROJECT_ID || c.aud !== PROJECT_ID || !UID.test(c.sub || "")) return null;
  // Firestore is asked with the reader's own tokens: its rules let everyone read
  // whether they are on the team (admins/{uid}) or blocked (bans/{uid}).
  const ask = async (path) => {
    const r = await fetch(DATABASE + path, { headers: { authorization: "Bearer " + token, "x-firebase-appcheck": check } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("Firestore " + path.split("/")[0] + ": " + r.status);
    return (await r.json()).fields || {};
  };
  return { uid: c.sub, verified: c.email_verified === true, ask };
}

const onTeam = async (who) => (await who.ask("admins/" + who.uid)) !== null;
async function blocked(who) {
  const ban = await who.ask("bans/" + who.uid);
  const until = ban && ban.until && ban.until.timestampValue;
  return !!ban && (!until || Date.parse(until) > Date.now());
}

/* ---------- The picture ---------- */

/* Rebuilds the JPEG from the parts that draw it. Everything else (EXIF, GPS, XMP,
   previews, comments, bytes after the end) is left out. Null if it is not a JPEG
   of the size the site makes. */
function cleanJpeg(data) {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
  const parts = [data.subarray(0, 2)];
  let i = 2, sized = false, drawn = false;
  while (i + 1 < data.length) {
    if (data[i] !== 0xff) return null;
    const marker = data[i + 1];
    if (marker === 0xff) { i++; continue; } // padding
    if (marker === 0xd9) { // the end
      if (!sized || !drawn) return null;
      parts.push(Uint8Array.of(0xff, 0xd9));
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
      return out;
    }
    if (i + 4 > data.length) return null;
    const size = (data[i + 2] << 8) | data[i + 3];
    let end = i + 2 + size;
    if (size < 2 || end > data.length) return null;
    const isApp = marker >= 0xe0 && marker <= 0xef, isNote = marker === 0xfe;
    const isFrame = marker === 0xc0 || marker === 0xc1 || marker === 0xc2;
    if (isFrame) {
      if (sized || size < 8) return null;
      const h = (data[i + 5] << 8) | data[i + 6], w = (data[i + 7] << 8) | data[i + 8];
      if (Math.min(w, h) < MIN_SIDE || Math.max(w, h) > MAX_SIDE) return null;
      sized = true;
    } else if (marker === 0xda) { // the drawing itself runs to the next marker
      if (!sized) return null;
      while (end + 1 < data.length && !(data[end] === 0xff && data[end + 1] !== 0 && !(data[end + 1] >= 0xd0 && data[end + 1] <= 0xd7))) end++;
      if (end + 1 >= data.length) return null;
      drawn = true;
    } else if (!isApp && !isNote && ![0xdb, 0xc4, 0xdd].includes(marker)) return null;
    if (!isApp && !isNote) parts.push(data.subarray(i, end));
    i = end;
  }
  return null;
}

/* The body, or null as soon as it is longer than allowed. */
async function readBody(request, most) {
  if (Number(request.headers.get("content-length")) > most) return null;
  if (!request.body) return new Uint8Array(0);
  const from = request.body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await from.read();
    if (done) break;
    size += value.length;
    if (size > most) { await from.cancel(); return null; }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  chunks.reduce((at, c) => { out.set(c, at); return at + c.length; }, 0);
  return out;
}

/* 32 letters, so that five bits of each byte pick one and all are equally likely. */
const newId = () => {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  return [...crypto.getRandomValues(new Uint8Array(20))].map((n) => abc[n & 31]).join("");
};

/* ---------- The bucket ---------- */

const place = (kind, uid, id) => `${kind}/${uid}/${id}.jpg`;

/* Deletes a reader's photos of one kind, all but "keep". */
async function clear(env, kind, uid, keep) {
  let cursor;
  do {
    const found = await env.PHOTOS.list({ prefix: `${kind}/${uid}/`, cursor });
    const old = found.objects.map((o) => o.key).filter((k) => !keep || k !== place(kind, uid, keep));
    if (old.length) await env.PHOTOS.delete(old);
    cursor = found.truncated ? found.cursor : null;
  } while (cursor);
}

/* ---------- Requests ---------- */

const answer = (status, data) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});
const picture = (object, cache) => new Response(object.body, {
  headers: {
    "content-type": "image/jpeg", "cache-control": cache, "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'", "cross-origin-resource-policy": "same-origin", "x-robots-tag": "noindex"
  }
});

async function show(env, path, request) {
  const waiting = path[0] === "wait";
  const [uid, file] = waiting ? path.slice(1) : path;
  const id = String(file || "").replace(/\.jpg$/, "");
  if (path.length !== (waiting ? 3 : 2) || !file.endsWith(".jpg") || !UID.test(uid) || !ID.test(id)) return answer(404, { error: "none" });
  if (waiting) {
    const who = await reader(request);
    if (!who || (who.uid !== uid && !(await onTeam(who)))) return answer(403, { error: "who" });
  }
  const object = await env.PHOTOS.get(place(waiting ? "wait" : "show", uid, id));
  if (!object) return answer(404, { error: "none" });
  // A day in the reader's browser: the address of a new photo is new, and a removed one
  // is no longer named anywhere on the site.
  return picture(object, waiting ? "private, no-store" : "public, max-age=86400");
}

async function send(env, who, request) {
  if (!who.verified) return answer(403, { error: "email" });
  if (await blocked(who)) return answer(403, { error: "blocked" });
  const pause = new Request(SITE + "/api/photos/pause/" + who.uid);
  if (await caches.default.match(pause)) return answer(429, { error: "pause" });
  const data = await readBody(request, MAX_BYTES);
  if (!data) return answer(413, { error: "size" });
  const clean = cleanJpeg(data);
  if (!clean) return answer(400, { error: "picture" });
  const id = newId();
  await env.PHOTOS.put(place("wait", who.uid, id), clean, { httpMetadata: { contentType: "image/jpeg" } });
  await clear(env, "wait", who.uid, id); // one waits at a time
  await caches.default.put(pause, new Response("1", { headers: { "cache-control": "max-age=" + PAUSE } }));
  return answer(200, { ok: true, id });
}

async function approve(env, who, { uid, id }) {
  if (!UID.test(uid || "") || !ID.test(id || "")) return answer(400, { error: "id" });
  if (!(await onTeam(who))) return answer(403, { error: "who" });
  const waiting = await env.PHOTOS.get(place("wait", uid, id));
  if (waiting) {
    await env.PHOTOS.put(place("show", uid, id), await waiting.arrayBuffer(), { httpMetadata: { contentType: "image/jpeg" } });
    await env.PHOTOS.delete(place("wait", uid, id));
  } else if (!(await env.PHOTOS.head(place("show", uid, id)))) return answer(404, { error: "none" }); // pressed twice is fine
  await clear(env, "show", uid, id);
  return answer(200, { ok: true });
}

async function drop(env, who, { uid, id }) {
  if (!UID.test(uid || "") || (id != null && !ID.test(id))) return answer(400, { error: "id" });
  if (who.uid !== uid && !(await onTeam(who))) return answer(403, { error: "who" });
  if (id) await env.PHOTOS.delete([place("wait", uid, id), place("show", uid, id)]);
  else { await clear(env, "wait", uid); await clear(env, "show", uid); }
  return answer(200, { ok: true });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname.replace(/^\/api\/photos\/?/, "").split("/").filter(Boolean);
    try {
      if (request.method === "GET" || request.method === "HEAD") {
        if (!path.length) return answer(200, { ok: true, ready: !!env.PHOTOS });
        if (!env.PHOTOS) return answer(503, { error: "setup" });
        return await show(env, path, request);
      }
      if (request.method !== "POST") return answer(405, { error: "method" });
      if (request.headers.get("origin") !== SITE) return answer(403, { error: "origin" });
      if (!env.PHOTOS) return answer(503, { error: "setup" });
      if (path.length > 1 || (path.length && !["approve", "drop"].includes(path[0]))) return answer(404, { error: "none" });
      const who = await reader(request);
      if (!who) return answer(403, { error: "who" });
      if (!path.length) return await send(env, who, request);
      const raw = await readBody(request, 1000);
      let body;
      try { body = JSON.parse(new TextDecoder().decode(raw)) || {}; } catch { return answer(400, { error: "json" }); }
      return path[0] === "approve" ? await approve(env, who, body) : await drop(env, who, body);
    } catch (e) {
      console.error(e.message); // Workers & Pages → this Worker → Logs
      return answer(502, { error: "down" });
    }
  }
};
