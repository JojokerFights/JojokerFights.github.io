// Cloudflare Worker: readers' voices (jojoing.com/api/voice).
//
// Two kinds of recordings, both in one private R2 bucket:
//   - voice messages (messages.html, up to a minute): only the two readers of the
//     conversation can open one, and the team while it looks into a report on it;
//   - authors reading their own published stories: only the author and the team can open
//     one until a moderator approves it; then everyone can.
// The Worker checks that the request comes from the site (Firebase App Check) and from a
// signed-in reader (the Firebase ID token). Who may do what is asked from Firestore with the
// reader's own tokens, so firestore.rules stay the one place that decides.
//
// Setup, step by step: cloudflare/voice.md. In short:
//   Cloudflare dashboard → Workers & Pages → Create → Worker, paste this file,
//   Bindings → Add binding → R2 bucket: name VOICE, bucket jojoing-voice,
//   Settings → Domains & Routes → Add route: jojoing.com/api/voice*
//   The bucket → Settings → Object Lifecycle Rules: delete "dm/" after 31 days.
// Check: https://jojoing.com/api/voice answers {"ok":true,"ready":true}.
//
// In the bucket: dm/<uid>/<chat>/<message id>, wait/<uid>/<story id>/<id> (waiting for a
// moderator) and show/<uid>/<story id>/<id> (approved); uid is who recorded it.
// The site's side is js/voice.js.
//
// Requests
//   GET  /api/voice                            is it set up
//   GET  /api/voice/dm/<chat>/<message id>     a voice message, for those who may read the message
//   GET  /api/voice/story/<uid>/<story>/<id>   an approved reading, for everyone
//   GET  /api/voice/wait/<uid>/<story>/<id>    a waiting one, for its author and the team
//   POST /api/voice/dm/<chat>/<message id>     the recording itself, before the message is written
//   POST /api/voice/story/<story>              an author's reading → { ok, id }
//   POST /api/voice/approve { uid, story, id } the team: let everyone hear it, drop the older one
//   POST /api/voice/drop { uid, … }            its reader or the team: { chat, id } one message,
//                                              { story, id } one reading, { story } all of a story's,
//                                              { uid } alone everything this reader recorded
// This folder is not published with the site (see .github/workflows/static.yml).

const SITE = "https://jojoing.com";
// From js/config.js → firebase (all public).
const PROJECT_ID = "jojo-ing-45269";
const PROJECT_NUMBER = "475184734405";
const FIREBASE_APP = "1:475184734405:web:bd0af0cb86dea76d2dd0ac";
const APPCHECK_KEYS = "https://firebaseappcheck.googleapis.com/v1/jwks";
const SIGNIN_KEYS = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const DATABASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/`;

const DM_BYTES = 1.5 * 1024 * 1024;   // a minute is 0.2–1 MB
const STORY_BYTES = 30 * 1024 * 1024; // the same in js/voice.js
const DM_PAUSE = 3, STORY_PAUSE = 30; // seconds between two recordings of one reader
const UID = /^[A-Za-z0-9]{1,128}$/;
const CHAT = /^[A-Za-z0-9]{1,128}_[A-Za-z0-9]{1,128}$/;
const ID = /^[A-Za-z0-9]{20}$/;       // messages, stories and recordings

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
  // Firestore is asked with the reader's own tokens, so its rules decide: everyone may read
  // whether they are on the team (admins/{uid}) or blocked (bans/{uid}), and a message only
  // its two readers (and the team while it looks into a report).
  const ask = async (path) => {
    const r = await fetch(DATABASE + path, { headers: { authorization: "Bearer " + token, "x-firebase-appcheck": check } });
    if (r.status === 404) return null;
    if (r.status === 403) throw Object.assign(new Error("Firestore " + path.split("/")[0] + ": 403"), { refused: true });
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

/* ---------- The recording ---------- */

/* What the file really is, by its first bytes: the type it is stored and sent with. */
function soundType(b) {
  const at = (i, s) => [...s].every((c, n) => b[i + n] === c.charCodeAt(0));
  if (at(4, "ftyp")) return "audio/mp4";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "audio/webm";
  if (at(0, "OggS")) return "audio/ogg";
  if (at(0, "ID3") || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return "audio/mpeg"; // layer III
  return null;
}
const TYPES = ["audio/mp4", "audio/webm", "audio/ogg", "audio/mpeg"];

/* Passes the body straight to R2 (half an hour of sound is too much to hold and copy here),
   then looks at what arrived: a file that is not the sound it says it is goes at once. */
async function keep(env, key, request, most) {
  const type = (request.headers.get("content-type") || "").split(";")[0].trim();
  const size = Number(request.headers.get("content-length"));
  if (!TYPES.includes(type)) return answer(400, { error: "sound" });
  if (!(size > 0) || size > most || !request.body) return answer(413, { error: "size" });
  await env.VOICE.put(key, request.body, { httpMetadata: { contentType: type } });
  const start = await env.VOICE.get(key, { range: { offset: 0, length: 16 } });
  const good = start && start.size <= most && soundType(new Uint8Array(await start.arrayBuffer())) === type;
  if (!good) { await env.VOICE.delete(key); return answer(400, { error: "sound" }); }
  return null;
}

/* ---------- The bucket ---------- */

/* Deletes everything under a prefix, all but "but". */
async function clear(env, prefix, but) {
  let cursor;
  do {
    const found = await env.VOICE.list({ prefix, cursor });
    const old = found.objects.map((o) => o.key).filter((k) => k !== but);
    if (old.length) await env.VOICE.delete(old);
    cursor = found.truncated ? found.cursor : null;
  } while (cursor);
}

/* ---------- Requests ---------- */

const answer = (status, data) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});

/* Safari plays sound only from a server that can send a part of the file (Range). */
async function sound(env, key, request, cache) {
  const part = request.headers.get("range");
  let object;
  try { object = await env.VOICE.get(key, part ? { range: request.headers } : {}); } catch (e) {
    if (part && /10039|range/i.test(e.message)) return new Response(null, { status: 416 });
    throw e;
  }
  if (!object) return answer(404, { error: "none" });
  const type = object.httpMetadata && object.httpMetadata.contentType;
  const headers = {
    "content-type": TYPES.includes(type) ? type : "application/octet-stream", "cache-control": cache, "accept-ranges": "bytes",
    "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'",
    "cross-origin-resource-policy": "same-origin", "x-robots-tag": "noindex"
  };
  const r = part && object.range;
  if (!r || r.offset === undefined || r.length === undefined) {
    headers["content-length"] = String(object.size);
    return new Response(object.body, { headers });
  }
  headers["content-length"] = String(r.length);
  headers["content-range"] = `bytes ${r.offset}-${r.offset + r.length - 1}/${object.size}`;
  return new Response(object.body, { status: 206, headers });
}

async function show(env, [kind, ...path], request) {
  if (kind === "story" || kind === "wait") {
    const [uid, story, id] = path;
    if (path.length !== 3 || !UID.test(uid) || !ID.test(story) || !ID.test(id)) return answer(404, { error: "none" });
    if (kind === "story") return sound(env, `show/${uid}/${story}/${id}`, request, "public, max-age=86400");
    const who = await reader(request);
    if (!who || (who.uid !== uid && !(await onTeam(who)))) return answer(403, { error: "who" });
    return sound(env, `wait/${uid}/${story}/${id}`, request, "private, no-store");
  }
  const [chat, id] = path;
  if (kind !== "dm" || path.length !== 2 || !CHAT.test(chat) || !ID.test(id)) return answer(404, { error: "none" });
  const who = await reader(request);
  if (!who) return answer(403, { error: "who" });
  // whoever may read the message may hear it; once the message is gone, nobody can
  const message = await who.ask(`dms/${chat}/msgs/${id}`);
  const from = message && message.voice && message.uid && message.uid.stringValue;
  // its 30 days are over, even if nobody's browser has deleted it yet
  const until = message && message.expireAt && Date.parse(message.expireAt.timestampValue);
  if (!UID.test(from || "") || !(until > Date.now())) return answer(404, { error: "none" });
  return sound(env, `dm/${from}/${chat}/${id}`, request, "private, no-store");
}

/* One recording of a kind per pause. True if this one came too soon. */
async function tooSoon(who, kind, seconds) {
  const mark = new Request(SITE + "/api/voice/pause/" + kind + "/" + who.uid);
  if (await caches.default.match(mark)) return true;
  await caches.default.put(mark, new Response("1", { headers: { "cache-control": "max-age=" + seconds } }));
  return false;
}

async function sendMessage(env, who, [chat, id], request) {
  if (!CHAT.test(chat || "") || !ID.test(id || "") || !chat.split("_").includes(who.uid)) return answer(400, { error: "id" });
  // dmVoice/{chat} never exists: the rules let a reader ask for it only if they may send a voice
  // message there (the two follow each other, nobody is blocked or silenced)
  try { await who.ask("dmVoice/" + chat); } catch (e) {
    if (e.refused) return answer(403, { error: "mutual" });
    throw e;
  }
  if (await tooSoon(who, "dm", DM_PAUSE)) return answer(429, { error: "pause" });
  const key = `dm/${who.uid}/${chat}/${id}`;
  if (await env.VOICE.head(key)) return answer(409, { error: "id" }); // a sent message cannot be recorded over
  return (await keep(env, key, request, DM_BYTES)) || answer(200, { ok: true });
}

async function sendReading(env, who, [story], request) {
  if (!ID.test(story || "")) return answer(400, { error: "id" });
  if (!who.verified) return answer(403, { error: "email" });
  if (await blocked(who)) return answer(403, { error: "blocked" });
  const tale = await who.ask("tales/" + story);
  if (!tale || !tale.uid || tale.uid.stringValue !== who.uid) return answer(403, { error: "who" });
  if (await tooSoon(who, "story", STORY_PAUSE)) return answer(429, { error: "pause" });
  const id = newId(), key = `wait/${who.uid}/${story}/${id}`;
  const wrong = await keep(env, key, request, STORY_BYTES);
  if (wrong) return wrong;
  await clear(env, `wait/${who.uid}/${story}/`, key); // one waits at a time
  return answer(200, { ok: true, id });
}

async function approve(env, who, { uid, story, id }) {
  if (!UID.test(uid || "") || !ID.test(story || "") || !ID.test(id || "")) return answer(400, { error: "id" });
  if (!(await onTeam(who))) return answer(403, { error: "who" });
  const from = `wait/${uid}/${story}/${id}`, to = `show/${uid}/${story}/${id}`;
  const waiting = await env.VOICE.get(from);
  if (waiting) {
    await env.VOICE.put(to, waiting.body, { httpMetadata: waiting.httpMetadata });
    await env.VOICE.delete(from);
  } else if (!(await env.VOICE.head(to))) return answer(404, { error: "none" }); // pressed twice is fine
  await clear(env, `show/${uid}/${story}/`, to);
  return answer(200, { ok: true });
}

async function drop(env, who, { uid, chat, story, id }) {
  if (!UID.test(uid || "") || (id != null && !ID.test(id)) || (story != null && !ID.test(story))
    || (chat != null && (!CHAT.test(chat) || !id || story != null)) || (id != null && chat == null && story == null)) return answer(400, { error: "id" });
  if (who.uid !== uid && !(await onTeam(who))) return answer(403, { error: "who" });
  if (chat) await env.VOICE.delete(`dm/${uid}/${chat}/${id}`);
  else if (id) await env.VOICE.delete([`wait/${uid}/${story}/${id}`, `show/${uid}/${story}/${id}`]);
  else if (story) { await clear(env, `wait/${uid}/${story}/`); await clear(env, `show/${uid}/${story}/`); }
  else for (const kind of ["dm", "wait", "show"]) await clear(env, `${kind}/${uid}/`);
  return answer(200, { ok: true });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname.replace(/^\/api\/voice\/?/, "").split("/").filter(Boolean);
    try {
      if (request.method === "GET" || request.method === "HEAD") {
        if (!path.length) return answer(200, { ok: true, ready: !!env.VOICE });
        if (!env.VOICE) return answer(503, { error: "setup" });
        return await show(env, path, request);
      }
      if (request.method !== "POST") return answer(405, { error: "method" });
      if (request.headers.get("origin") !== SITE) return answer(403, { error: "origin" });
      if (!env.VOICE) return answer(503, { error: "setup" });
      const [what, ...rest] = path;
      if (rest.length !== { dm: 2, story: 1, approve: 0, drop: 0 }[what]) return answer(404, { error: "none" });
      const who = await reader(request);
      if (!who) return answer(403, { error: "who" });
      if (what === "dm") return await sendMessage(env, who, rest, request);
      if (what === "story") return await sendReading(env, who, rest, request);
      const raw = await readBody(request, 1000);
      let body;
      try { body = JSON.parse(new TextDecoder().decode(raw)) || {}; } catch { return answer(400, { error: "json" }); }
      return what === "approve" ? await approve(env, who, body) : await drop(env, who, body);
    } catch (e) {
      if (e.refused) return answer(403, { error: "who" }); // the rules said no
      console.error(e.message); // Workers & Pages → this Worker → Logs
      return answer(502, { error: "down" });
    }
  }
};
