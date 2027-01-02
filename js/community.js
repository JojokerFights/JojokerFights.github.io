/*
 * Accounts, comments and likes on Google Firebase (Authentication + Cloud Firestore).
 *
 * - Header: a "Sign in" button, or the reader's avatar that opens their profile.
 * - Dialog: sign in, sign up, password reset, email confirmation, profile
 *   (name and avatar), sign out and account deletion. Email + password or Google.
 * - Threads: the element #thread[data-thread] ("project" on About, "story-N" on
 *   the reading page, "club-<id>" on a club page) shows live comments with one level of replies, editing,
 *   deleting, likes and, for moderators, hiding comments and blocking readers.
 * - Story likes: real counts replace the sample numbers through JOJO_SITE.setLikes.
 * - Readers' stories: published ones ("tales") are handed to main.js through
 *   JOJO_SITE.setTales, from one catalog document (catalog/tales) rather than
 *   every story; the form on write.html, "My stories" and the moderators' queue on add.html
 *   are in submit.js, loaded only there.
 *
 * Settings are in config.js (firebase block); while they are empty nothing
 * loads and the page keeps its "coming soon" text. What may be written is
 * enforced by firestore.rules, this script only offers what the rules allow.
 * Runs after main.js and uses window.JOJO_SITE (translations, escaping, likes).
 */

const site = window.JOJO_SITE;
const cfg = (window.JOJO_CONFIG || {}).firebase || {};
const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
const MAX_LEN = 2000;
const PAGE = 100; // comments of a thread read at a time
const WAIT_MS = 16000; // the rules allow one comment every 15 s
const PHOTO_RE = /^https:\/\/lh[0-9]\.googleusercontent\.com\/.{1,500}$/; // the Google account's photo
const OWN_PHOTO_RE = /^\/api\/photos\/[A-Za-z0-9]{1,128}\/[A-Za-z0-9]{20}\.jpg$/; // one the reader sent and a moderator approved
const PHOTOS = (window.JOJO_CONFIG || {}).photos || ""; // the Worker that keeps them; empty: readers cannot send photos
const VOICE = (window.JOJO_CONFIG || {}).voice || ""; // the Worker that keeps voice messages and authors' readings; empty: neither
const ID_RE = /^[A-Za-z0-9]{20}$/; // automatic document ids; anything else is not shown

let A, F, auth, db; // Firebase Auth and Firestore modules, then their instances

/* Pages with a comment thread load the full Firestore (live updates, ~190 KB);
   the rest load Firestore Lite (~45 KB), which reads once instead of listening. */
const LIVE = !!document.querySelector("#thread");
const FULL = LIVE || !!document.querySelector("[data-dm]"); // pages that need live updates
const refreshers = new Set();

/* Live listener on full pages; on lite pages one read now and again after refresh(). */
function watch(ref, next, error, options) {
  if (F.onSnapshot) return options ? F.onSnapshot(ref, options, next, error) : F.onSnapshot(ref, next, error);
  let alive = true;
  const load = () => (ref.type === "document" ? F.getDoc(ref) : F.getDocs(ref))
    .then((snap) => { if (alive) next(snap); }, error || (() => {}));
  load();
  refreshers.add(load);
  return () => { alive = false; refreshers.delete(load); };
}
let refreshedAt = Date.now();
function refresh() {
  refreshedAt = Date.now();
  refreshers.forEach((load) => load());
}

/* Lite pages read once: read again when the reader comes back to a tab left open
   (or the browser restores the page from memory), so new stories and likes show up. */
function catchUp() {
  if (F && !F.onSnapshot && Date.now() - refreshedAt > 30000) refresh();
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") catchUp(); });
window.addEventListener("pageshow", (e) => { if (e.persisted) catchUp(); });

const t = (key, vars) => site.t(key, vars);
const esc = (s) => site.esc(s == null ? "" : String(s));

/* ---------- Avatars: drawn signs and faces, the Google profile photo or the reader's own ---------- */

const SIGILS = [
  { c: "#4f6f45", d: "M12 2.5l2.7 5.8 6.3.7-4.7 4.3 1.3 6.3L12 16.4l-5.6 3.2 1.3-6.3L3 9l6.3-.7z", fill: 1 },              // star
  { c: "#3d6878", d: "M15 3a9 9 0 1 0 6 15.5A7.5 7.5 0 1 1 15 3z", fill: 1 },                                                // moon
  { c: "#7a5a37", d: "M5 19C5 10 10 4.5 20 4c-.5 10-6 15-15 15zM5 19l8-8" },                                                    // leaf
  { c: "#8a4433", d: "M12 2.5c1.2 4 5.5 6 5.5 11.3a5.5 5.5 0 0 1-11 0c0-3.2 2-4.6 2.3-7.6 1.6 1.2 2.4 2.8 2.4 4.6 1.3-1.7 1.6-4.7.8-8.3z", fill: 1 }, // flame
  { c: "#355f86", d: "M2.5 9.5c3-3 6.3 3 9.5 0s6.5 3 9.5 0M2.5 15c3-3 6.3 3 9.5 0s6.5 3 9.5 0" },                                // waves
  { c: "#66497c", d: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" }, // eye
  { c: "#5c5f6e", d: "M7 21V9.5L5.8 4.5H9v2h2v-2h2v2h2v-2h3.2L17 9.5V21zM10.5 21v-4a1.5 1.5 0 0 1 3 0v4", fill: 1 },           // tower
  { c: "#8a6d2c", d: "M4 18l-1.2-10 5.2 4.2L12 4.5l4 7.7 5.2-4.2L20 18z", fill: 1 }                                              // crown
];

// Drawn faces, images/avatars/<name>.svg; the same list in firestore.rules (drawnAvatar).
const FACES = ["dragon", "wizard", "fox", "owl", "cat", "raven", "knight", "mushroom"];

function hash(s) {
  let h = 0;
  for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h;
}

function sigilSVG(index, cls) {
  const s = SIGILS[((index % 8) + 8) % 8];
  const ink = s.fill ? 'fill="#f6efdd"' : 'fill="none" stroke="#f6efdd" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';
  return '<svg class="' + (cls || "avatar") + '" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="16" fill="' + s.c + '"/>' +
    '<g transform="translate(5.5 5.5) scale(.875)" ' + ink + ' fill-rule="evenodd"><path d="' + s.d + '"/></g></svg>';
}

const isOwnPhoto = (url) => OWN_PHOTO_RE.test(url || "");
const ownPhoto = (uid, id) => "/api/photos/" + uid + "/" + id + ".jpg";
const drawnFor = (uid) => "sigil-" + (hash(uid) % 8); // the sign a reader has until they pick one

/* person: { avatar: "sigil-3" | "face-fox" | "photo", photoURL, uid } */
function avatarHTML(person) {
  const cls = "avatar" + (person && isSupporter(person.uid) ? " is-supporter" : ""); // supporters have a ring
  const face = FACES.indexOf(String((person && person.avatar) || "").replace(/^face-/, ""));
  const src = face >= 0 ? "images/avatars/" + FACES[face] + ".svg"
    : person && person.avatar === "photo" && (PHOTO_RE.test(person.photoURL || "") || isOwnPhoto(person.photoURL)) ? person.photoURL : "";
  if (src) {
    return '<img class="' + cls + '" src="' + esc(src) + '" alt="" referrerpolicy="no-referrer" loading="lazy" data-sigil="' +
      (hash(person.uid || "") % 8) + '">';
  }
  const m = /^sigil-(\d)$/.exec((person && person.avatar) || "");
  return sigilSVG(m ? +m[1] : hash((person && person.uid) || "") % 8, cls);
}

// A photo that fails to load (or was deleted) turns into a sigil.
document.addEventListener("error", (e) => {
  const img = e.target;
  if (img && img.matches && img.matches("img.avatar[data-sigil]")) img.outerHTML = sigilSVG(+img.getAttribute("data-sigil"), img.getAttribute("class"));
}, true);

/* ---------- Home: what people are discussing now ---------- */
// The latest visible comments from any thread (stories, clubs, the project discussion).
// Only the last week counts, and one remark is not a discussion: until there are two the block stays
// hidden, so a quiet site does not show an empty room.
const recent = {
  RECENT_SHOWN: 4,
  RECENT_DAYS: 7,
  RECENT_MIN: 2,
  items: null,
  start() {
    this.box = document.querySelector("[data-recent]");
    if (!this.box) return;
    const q = F.query(F.collection(db, "comments"), F.orderBy("createdAt", "desc"), F.limit(30));
    watch(q, (snap) => {
      this.items = snap.docs.filter((d) => ID_RE.test(d.id))
        .map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })))
        .filter((c) => !c.hidden && !c.deleted && typeof c.text === "string" && c.text.trim());
      this.render();
    }, (e) => console.warn("[community] recent comments", e));
    document.addEventListener("jojo:lang", () => this.render());
    document.addEventListener("jojo:data", () => this.render());
  },
  render() {
    if (!this.box || !this.items) return;
    const since = Date.now() - this.RECENT_DAYS * 864e5;
    const shown = this.items.filter((c) => millis(c.createdAt) >= since && !/^club-/.test(c.thread)) // old general talks of clubs are no longer shown
      .map((c) => Object.assign({ place: site.place(c.thread) }, c)).filter((c) => c.place).slice(0, this.RECENT_SHOWN);
    this.box.hidden = shown.length < this.RECENT_MIN;
    this.box.querySelector("[data-recent-list]").innerHTML = shown.map((c) => {
      const text = c.text.trim().replace(/\s+/g, " ");
      const short = text.length > 160 ? text.slice(0, 157).trimEnd() + "…" : text;
      return '<li class="recent-item"><a href="' + esc(c.place.href) + '">' + avatarHTML(c) +
        '<span class="recent-main"><span class="recent-top"><strong>' + esc(c.name || "") + "</strong>" + roleMark(c.uid) +
        '<span class="recent-place">' + esc(t("home.recentIn", { place: c.place.title })) + "</span>" +
        '<time datetime="' + esc(new Date(millis(c.createdAt)).toISOString()) + '">' + esc(relTime(millis(c.createdAt))) + "</time></span>" +
        '<span class="recent-text">' + esc(short) + "</span></span></a></li>";
    }).join("");
  }
};

/* ---------- Role marks beside names ----------
   roles/team (read by everyone): the owner, shown as the site's administrator, the
   deputies and the moderators. A writer has at least one published story (the catalog); everyone else
   with a profile is a reader. A mark shows once both lists are in, so nothing flickers. */
const roles = { team: null, writers: null, stories: null };
const TEAM_ROLES = ["owner", "deputy", "moderator"];
const RANKS = { moderator: 1, deputy: 2, owner: 3 };
const teamRole = (role) => (TEAM_ROLES.indexOf(role) >= 0 ? role : "moderator"); // an entry without a role is a moderator
function rankOf(uid) { return RANKS[(team && team[uid] && team[uid].role) || (roles.team && roles.team[uid])] || 0; }
/* Whether the signed-in member may decide about this person's comments, stories, photo…: a reader's,
   or those of the team below their rank. Nobody judges themselves, except the administrator.
   The same in firestore.rules (canModerate). */
function canModerate(uid) {
  return me.admin && (me.owner || (!!(team || roles.team) && uid !== me.user.uid && me.rank > rankOf(uid)));
}
const UID_RE = /^[A-Za-z0-9]{1,128}$/;
const NAME_PAGES = "#thread, [data-recent], [data-reader], [data-profile], [data-users], [data-team], [data-supporters], [data-dm]";
function roleOf(uid) {
  if (!uid || !roles.team || !roles.writers) return null;
  return roles.team[uid] || (roles.writers.has(uid) ? "writer" : "reader");
}
function roleMark(uid) {
  const role = roleOf(uid);
  return (role ? '<span class="role-mark role-' + role + '" title="' + esc(t("role." + role + "Hint")) + '">' + esc(t("role." + role)) + "</span>" : "") +
    (isSupporter(uid) ? '<span class="role-mark role-supporter" title="' + esc(t("role.supporterHint")) + '">' + esc(t("role.supporter")) + "</span>" : "");
}

/* ---------- Supporters ----------
   supporters/list (read by everyone): readers who support the site monthly on Ko-fi and
   asked for the mark. The owner gives it on the "Readers" panel until a date (or for
   good, until null); past that date the mark goes out by itself. */
const supporters = {}; // uid → { since, until }
function isSupporter(uid) {
  return !!uid && Object.prototype.hasOwnProperty.call(supporters, uid) && inForce(supporters[uid]);
}
function watchSupporters() {
  watch(F.doc(db, "supporters", "list"), (snap) => {
    const m = (snap.exists() && snap.data({ serverTimestamps: "estimate" }).members) || {};
    Object.keys(supporters).forEach((uid) => { delete supporters[uid]; });
    Object.keys(m).forEach((uid) => { if (UID_RE.test(uid) && m[uid]) supporters[uid] = m[uid]; });
    rolesChanged();
    renderSupporters();
  }, (e) => { console.warn("[community] supporters", e); renderSupporters(); });
}
/* months: 0 = for good. A mark still in force is prolonged from its end. */
function giveSupport(uid, months) {
  const had = isSupporter(uid) ? supporters[uid] : null;
  let until = null;
  if (months) {
    const d = new Date(had && had.until ? millis(had.until) : Date.now());
    const day = d.getDate();
    d.setMonth(d.getMonth() + months);
    if (d.getDate() !== day) d.setDate(0); // January 31 + a month = the last day of February
    until = F.Timestamp.fromMillis(d.getTime());
  }
  const entry = { since: had ? had.since : F.serverTimestamp(), until };
  return F.setDoc(F.doc(db, "supporters", "list"), { members: { [uid]: entry }, last: uid }, { merge: true })
    .then(() => refresh());
}
function endSupport(uid) {
  return F.setDoc(F.doc(db, "supporters", "list"), { members: { [uid]: F.deleteField() }, last: uid }, { merge: true })
    .then(() => refresh());
}
/* The "thank you" list on support.html, with the names and avatars the readers have now. */
const SUPPORTERS_SHOWN = 100;
let supporterGen = 0;
async function renderSupporters() {
  const box = document.querySelector("[data-supporters]");
  if (!box) return;
  const gen = ++supporterGen;
  const ids = Object.keys(supporters).filter(isSupporter)
    .sort((a, b) => millis(supporters[a].since) - millis(supporters[b].since)).slice(0, SUPPORTERS_SHOWN);
  const people = (await Promise.all(ids.map(async (uid) => {
    try { const u = await F.getDoc(F.doc(db, "users", uid)); return u.exists() ? Object.assign({ uid }, u.data()) : null; } catch (e) { return null; }
  }))).filter(Boolean);
  if (gen !== supporterGen) return;
  box.hidden = people.length === 0;
  box.innerHTML = people.map((p) => '<li><a href="' + profileHref(p.uid) + '">' + avatarHTML(p) + "<span>" + esc(p.name || "—") + "</span></a></li>").join("");
  const none = document.querySelector("[data-supporters-none]");
  if (none) none.hidden = people.length > 0;
}
function profileHref(uid) { return "profile.html#" + (UID_RE.test(uid || "") ? uid : ""); }
let rolesQueued = false;
function rolesChanged() {
  if (rolesQueued) return;
  rolesQueued = true;
  queueMicrotask(() => {
    rolesQueued = false;
    changed();
    recent.render();
    document.dispatchEvent(new CustomEvent("jojo:roles"));
    // the reading page redraws its author line
    if (document.querySelector("[data-reader]")) document.dispatchEvent(new CustomEvent("jojo:data"));
  });
}
function watchRoles() {
  watch(F.doc(db, "roles", "team"), (snap) => {
    const m = (snap.exists() && snap.data().members) || {};
    const next = {};
    Object.keys(m).forEach((uid) => { if (TEAM_ROLES.indexOf(m[uid]) >= 0) next[uid] = m[uid]; });
    roles.team = next;
    roles.fresh = !(snap.metadata && snap.metadata.fromCache);
    rolesChanged();
    syncRoles();
  }, () => { roles.team = roles.team || {}; rolesChanged(); }, SERVER_TOO);
}
function setWriters(list) {
  const count = {};
  (list || []).forEach((x) => { if (UID_RE.test(x.uid || "")) count[x.uid] = (count[x.uid] || 0) + 1; });
  const same = roles.stories && JSON.stringify(count) === JSON.stringify(roles.stories);
  roles.stories = count; // uid → published stories
  if (same && roles.writers) return;
  roles.writers = new Set(Object.keys(count));
  rolesChanged();
}
/* Pages that do not list the stories read the catalog once, for the writers. */
async function loadWriters() {
  try {
    const snap = await F.getDoc(catalogRef());
    const items = snap.exists() ? snap.data().items || {} : {};
    setWriters(Object.keys(items).map((id) => items[id]));
  } catch (e) { setWriters([]); }
}
// Also told when the server confirms what the browser's cache said (fromCache turns false).
const SERVER_TOO = { includeMetadataChanges: true };
/* One write per member: the rules compare it with admins/ after the write. */
function roleEntry(batch, uid, role) {
  batch.set(F.doc(db, "roles", "team"), { members: { [uid]: role || F.deleteField() }, last: uid }, { merge: true });
}
/* A team member's visit brings roles/team in line with admins/ (an owner set in the
   console, or a team from before the marks). */
let rolesSyncing = false;
let rolesRefused = false; // a refused write is not tried again until the next visit or sign-in
const rolesTouched = {}; // uid → when this page changed their role: the lists may lag behind a little
async function syncRoles() {
  // only from what the server says: a cached list may be missing members
  if (!me.admin || !team || !teamFresh || !roles.team || !roles.fresh || rolesSyncing || rolesRefused) return;
  const want = {};
  Object.keys(team).forEach((uid) => { want[uid] = team[uid].role; });
  const stale = [...new Set(Object.keys(want).concat(Object.keys(roles.team)))]
    .filter((uid) => UID_RE.test(uid) && want[uid] !== roles.team[uid] && !(Date.now() - (rolesTouched[uid] || 0) < 60000));
  if (!stale.length) return;
  rolesSyncing = true;
  try {
    // The two lists arrive separately, so right after a change one of them is behind. Ask for the
    // entry itself before writing; and a moderator just removed must not try to put their mark back.
    await checkStillTeam();
    for (const uid of stale) {
      if (!me.admin) break;
      const snap = await F.getDoc(F.doc(db, "admins", uid));
      const role = snap.exists() ? teamRole(snap.data().role) : undefined;
      if (role === roles.team[uid]) continue;
      const batch = F.writeBatch(db);
      roleEntry(batch, uid, role);
      await batch.commit();
      if (role) roles.team[uid] = role; else delete roles.team[uid];
    }
  } catch (e) {
    console.warn("[community] role marks", e);
    rolesRefused = true;
    checkStillTeam();
  }
  rolesSyncing = false;
  rolesChanged();
}

/* ---------- Small helpers ---------- */

function plural(base, n) {
  let cat = "other";
  try { cat = new Intl.PluralRules(site.lang()).select(n); } catch (e) { /* old browser */ }
  const key = base + "." + cat;
  return t(key, { n }) !== key ? t(key, { n }) : t(base + ".other", { n });
}

function millis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  return +ts || 0;
}

function relTime(ms) {
  const lang = site.lang();
  const diff = (ms - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return t("c.justNow");
  try {
    const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
    if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
    if (abs < 7 * 86400) return rtf.format(Math.round(diff / 86400), "day");
  } catch (e) { /* fall through to a date */ }
  const d = new Date(ms);
  const opts = { day: "numeric", month: "long" };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString(lang, opts);
}

function fullTime(ms) {
  try { return new Date(ms).toLocaleString(site.lang(), { dateStyle: "long", timeStyle: "short" }); } catch (e) { return new Date(ms).toISOString(); }
}

/* Names a reader picks: no invisible or direction-changing characters, nothing that
   passes for the site or its team (the team may use it). The same check is in firestore.rules. */
const NAME_BAD = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;
const NAME_RESERVED = /jojo|admin|moderator|модератор|администр|support|поддержк|deputy|заместител|адміністр|заступник/;
const NAME_LETTER = /[\p{L}\p{N}]/u; // a name has a letter or a digit (the rules ask the same)
function nameProblem(name, admin) {
  if (name.length < 2 || name.length > 40) return "err.name";
  if (NAME_BAD.test(name)) return "err.nameChars";
  if (!NAME_LETTER.test(name) || /^__.*__$/.test(name)) return "err.nameLetter";
  if (!admin && NAME_RESERVED.test(name.toLowerCase())) return "err.nameReserved";
  return "";
}

/* One name, one reader: names/{key} holds who uses it. The key ignores case, ё/е and
   repeated spaces — the same as nameKey() in firestore.rules. */
// Only Latin and Russian capitals are lowered: the rules can do no more.
function nameKey(name) {
  return String(name).replace(/[A-ZА-Я]/g, (c) => c.toLowerCase()).replace(/[ёЁ]/g, "е").replace(/\s+/g, " ").replace(/\//g, "∕");
}
const nameRef = (name) => F.doc(db, "names", nameKey(name));
/* uid of the reader who holds the name, or null when it is free */
async function nameOwner(name) {
  const snap = await F.getDoc(nameRef(name));
  return snap.exists() ? snap.data().uid || null : null;
}
function cleanName(s) {
  const name = String(s || "").replace(NAME_BAD, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim();
  return nameProblem(name, false) ? t("auth.defaultName") : name;
}

/* The Google account's photo, unless a moderator took it down. */
function googlePhoto(user) {
  if (me.photo && me.photo.googleOff) return null;
  const g = (user.providerData || []).find((p) => p.providerId === "google.com");
  const url = (g && g.photoURL) || user.photoURL || "";
  return PHOTO_RE.test(url) ? url : null;
}

function hasPassword(user) {
  return (user.providerData || []).some((p) => p.providerId === "password");
}

const ERRORS = {
  "auth/invalid-email": "err.email",
  "auth/missing-email": "err.email",
  "auth/user-not-found": "err.credentials",
  "auth/wrong-password": "err.credentials",
  "auth/invalid-credential": "err.credentials",
  "auth/invalid-login-credentials": "err.credentials",
  "auth/missing-password": "err.password",
  "auth/user-disabled": "err.disabled",
  "auth/email-already-in-use": "err.emailTaken",
  "auth/weak-password": "err.weakPassword",
  "auth/password-does-not-meet-requirements": "err.weakPassword",
  "auth/too-many-requests": "err.tooMany",
  "auth/network-request-failed": "err.network",
  "auth/popup-blocked": "err.popupBlocked",
  "auth/account-exists-with-different-credential": "err.otherMethod",
  "auth/requires-recent-login": "err.recentLogin",
  "auth/unauthorized-domain": "err.setup",
  "auth/operation-not-allowed": "err.setup",
  "auth/user-mismatch": "err.mismatch",
  "auth/internal-error": "err.googleLoad", // e.g. Google's sign-in script blocked by an ad blocker
  "permission-denied": "err.denied",
  "unavailable": "err.network",
  "jojo/wait": "c.wait",
  "jojo/empty": "c.emptyText",
  "jojo/long": "c.tooLong",
  "jojo/links": "c.tooManyLinks",
  "jojo/linksNew": "c.linksNew",
  "jojo/deleteLater": "err.deleteLater",
  "jojo/photoFile": "photo.err.file",
  "jojo/photoSmall": "photo.err.small",
  "jojo/photoPause": "photo.err.pause",
  "jojo/photoEmail": "photo.err.email",
  "jojo/photoBlocked": "c.banned",
  "jojo/photoDown": "photo.err.down",
  "jojo/photoDelete": "photo.err.delete",
  "jojo/voiceMic": "voice.err.mic",
  "jojo/voiceNoMic": "voice.err.noMic",
  "jojo/voiceMutual": "voice.err.mutual",
  "jojo/voiceFile": "voice.err.file",
  "jojo/voiceShort": "voice.err.short",
  "jojo/voiceLong": "voice.err.long",
  "jojo/voicePause": "voice.err.pause",
  "jojo/voiceEmail": "voice.err.email",
  "jojo/voiceBlocked": "c.banned",
  "jojo/voiceGone": "voice.err.play",
  "jojo/voiceDown": "voice.err.down",
  "jojo/voiceDelete": "voice.err.delete"
};
const SILENT = ["auth/popup-closed-by-user", "auth/cancelled-popup-request"];

// links wait a day after sign-up (the team is trusted); the rules check the same
function tooNewForLinks() {
  if (me.admin || !me.profile || !me.profile.createdAt) return false;
  return Date.now() - millis(me.profile.createdAt) < site.linksAfter;
}

function errorText(e) {
  const key = ERRORS[e && e.code];
  if (!key) console.warn("[community]", e);
  return t(key || "err.generic", { n: e && e.n });
}

let toastTimer = 0;
function toast(message) {
  let el = document.querySelector(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 4000);
}

/* ---------- The signed-in reader ---------- */

const me = { user: null, profile: null, verified: false, admin: false, owner: false, rank: 0, ban: null, mute: null, photo: null, known: false };
// bans/{uid} and mutes/{uid} hold the reason and the end ("until", null = for good);
// one past its end no longer counts (the rules check the same)
function inForce(d) { return !!d && (d.until == null || millis(d.until) > Date.now()); }
Object.defineProperty(me, "banned", { get() { return inForce(this.ban); } });
Object.defineProperty(me, "muted", { get() { return !!this.mute && this.mute.until != null && inForce(this.mute); } });
let watches = [];
let generation = 0;
let pendingName = ""; // the name typed on the sign-up form, used when the profile is created
/* The same name kept for this tab until the profile is saved: a reload right after signing up
   would otherwise name the reader after their email address. */
const PENDING_KEY = "jojo-signup-name";
function keepPendingName(email, name) {
  pendingName = name;
  try {
    if (name) sessionStorage.setItem(PENDING_KEY, JSON.stringify([email.toLowerCase(), name]));
    else sessionStorage.removeItem(PENDING_KEY);
  } catch (e) { /* storage off */ }
}
function keptName(user) {
  if (pendingName) return pendingName;
  try {
    const [email, name] = JSON.parse(sessionStorage.getItem(PENDING_KEY)) || [];
    return email === (user.email || "").toLowerCase() ? name : "";
  } catch (e) { return ""; }
}
let bans = {};              // for moderators: uid -> the block (bans/{uid})
let mutes = {};             // for moderators: uid -> the silence in the comments (mutes/{uid})
let sanctionLog = null;     // for moderators: the latest blocks and silences, null while loading
let team = null;            // for moderators: { uid: { role, name } }, the administrator, deputies and moderators
let teamFresh = false;      // team came from the server, not the browser's cache
let reports = [];           // for moderators: every open report
let reportedComments = {};  // for moderators: the reported comments, by id (null once gone)
let myReports = new Set();  // comment ids this reader has reported
let taleReports = [];       // for moderators: every open report on a published story
let reportedTales = {};     // for moderators: the reported stories, by id (null once gone)
let myTaleReports = {};     // story ids this reader has reported
const TALE_REASONS = ["source", "abuse", "warning", "spam", "other"];
let pendingPhotos = null;   // for moderators: photos waiting for a check (photos/{uid})
let photoReports = [];      // for moderators: every open report on a profile photo
let photoPeople = {};       // for moderators: the readers whose photos are reported, by uid (null once gone)
let myPhotoReports = {};    // uid → the photo this reader has reported (on profile pages)
let aboutReports = [];      // for moderators: every open report on an "about me"
let myAboutReports = {};    // uid → the text this reader has reported
const ABOUT_REASONS = ["spam", "abuse", "other"]; // the same in firestore.rules
const ABOUT_MAX = 300;
let mySends = {};           // story id → voiceSends/{id}: readings this author sent
let sendsWatched = false;
let pendingVoices = null;   // for moderators: readings waiting for a check
const PHOTO_REASONS = ["indecent", "person", "rights", "spam", "other"]; // the same in js/photos.js
let pendingSubs = null;     // for moderators: stories waiting for a check
let dmChats = null;         // the reader's private conversations (dms), null while loading
let dmFlags = [];           // for moderators: open flags on private messages (dmFlags)
const changeHooks = [];     // submit.js redraws on every change too
const REASONS = ["spam", "abuse", "spoiler", "other"];
const FOCUS_KEY = "jojo-focus"; // a comment to scroll to after opening its page

function stopWatches() {
  watches.forEach((stop) => stop());
  watches = [];
}

async function onUser(user) {
  const gen = ++generation;
  stopWatches();
  nameClash = false;
  clashChecked = "";
  Object.assign(me, { user, profile: null, verified: !!(user && user.emailVerified), admin: false, owner: false, rank: 0, ban: null, mute: null, photo: null, known: true });
  team = null;
  teamFresh = false;
  rolesRefused = false;
  bans = {};
  mutes = {};
  sanctionLog = null;
  reports = [];
  myReports = new Set();
  taleReports = [];
  myTaleReports = {};
  pendingSubs = null;
  pendingPhotos = null;
  pendingVoices = null;
  mySends = {};
  sendsWatched = false;
  photoReports = [];
  photoPeople = {};
  myPhotoReports = {};
  aboutReports = [];
  myAboutReports = {};
  aboutOffTold = false;
  dmChats = null;
  dmFlags = [];
  mine = { subs: null, tales: null };
  news = [];
  myLiked = null;
  taleLog = null;
  teamLog = null;
  versions = {};
  nameOffTold = false;
  seenLoaded = false;
  passportLoaded = false;
  replies = null;
  follows = null;
  followCatalog = null;
  if (site.shelf) site.shelf.setSaver(null);
  changed();
  renderFollowSlots();
  if (!user) return;

  // The profile first: a reload right after signing up must not lose the chosen name.
  try { await ensureProfile(user); } catch (e) { console.warn("[community] profile", e); }
  if (gen !== generation) return;

  // A link opened in another tab may have confirmed the email since the last visit.
  if (!user.emailVerified) {
    try { await refreshVerified(); } catch (e) { /* offline */ }
    if (gen !== generation) return;
  } else {
    // The account can be confirmed while the saved token still says otherwise
    // (the rules read the token): get a fresh one, or every write is refused.
    try {
      if (!(await user.getIdTokenResult()).claims.email_verified) await user.getIdToken(true);
    } catch (e) { /* offline */ }
    if (gen !== generation) return;
  }
  watches.push(watch(F.doc(db, "users", user.uid), (snap) => {
    me.profile = snap.exists() ? snap.data({ serverTimestamps: "estimate" }) : null;
    checkNameClash(user.uid, gen);
    tellNameOff();
    tellAboutOff();
    changed();
  }, () => {}));
  watches.push(watch(F.doc(db, "bans", user.uid), (snap) => { me.ban = snap.exists() ? snap.data() : null; changed(); }, () => {}));
  watches.push(watch(F.doc(db, "mutes", user.uid), (snap) => { me.mute = snap.exists() ? snap.data() : null; changed(); }, () => {}));
  watches.push(watch(F.doc(db, "photos", user.uid), (snap) => {
    me.photo = snap.exists() ? snap.data({ serverTimestamps: "estimate" }) : null;
    tellPhotoNews();
    changed();
  }, (e) => console.warn("[community] photo", e)));
  if (document.querySelector("[data-profile]")) {
    watches.push(watch(F.query(F.collection(db, "photoReports"), F.where("uid", "==", user.uid)), (snap) => {
      myPhotoReports = {};
      snap.docs.forEach((d) => { myPhotoReports[d.data().target] = d.data().photo; });
      changed();
    }, () => {}));
    watches.push(watch(F.query(F.collection(db, "aboutReports"), F.where("uid", "==", user.uid)), (snap) => {
      myAboutReports = {};
      snap.docs.forEach((d) => { myAboutReports[d.data().target] = d.data().text; });
      changed();
    }, () => {}));
  }
  loadSeen(user.uid, gen);
  watches.push(watchReplies(user.uid));
  watches.push(watch(F.query(F.collection(db, "dms"), F.where("members", "array-contains", user.uid)), (snap) => {
    dmChats = snap.docs.map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })));
    toastMessages();
    changed();
  }, (e) => { console.warn("[community] messages", e); dmChats = []; changed(); }));
  // pages without live updates look for new messages once a minute while the tab is open
  if (!FULL) {
    const timer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, DM_POLL_MS);
    watches.push(() => clearInterval(timer));
  }
  loadShelf(user.uid, gen);
  watches.push(watch(F.doc(db, "follows", user.uid), (snap) => {
    const a = snap.exists() && snap.data().authors;
    follows = a && typeof a === "object" ? a : {};
    if (Object.keys(follows).length) loadFollowCatalog();
    renderFollowSlots();
    changed();
  }, (e) => { console.warn("[community] follows", e); follows = {}; renderFollowSlots(); }));
  if (document.querySelector("[data-map], [data-reader]")) loadPassport(user.uid, gen);
  // the like button is on the reading page only; elsewhere counts are enough
  if (document.querySelector("[data-reader]")) watches.push(watchMyLikes(user.uid));
  if (!document.querySelector("[data-submit-page]")) {
    const own = (d) => ID_RE.test(d.id);
    const rows = (snap) => snap.docs.filter(own).map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })));
    watches.push(watch(F.query(F.collection(db, "submissions"), F.where("uid", "==", user.uid)), (snap) => {
      setMine(rows(snap), mine.tales);
    }, (e) => console.warn("[community] my submissions", e)));
    watches.push(watch(F.query(F.collection(db, "tales"), F.where("uid", "==", user.uid)), (snap) => {
      setMine(mine.subs, rows(snap));
    }, (e) => console.warn("[community] my stories", e)));
  }
  if (LIVE) {
    watches.push(watch(F.query(F.collection(db, "reports"), F.where("uid", "==", user.uid)), (snap) => {
      myReports = new Set(snap.docs.map((d) => d.data().comment));
      changed();
    }, () => {}));
    watches.push(watch(F.query(F.collection(db, "taleReports"), F.where("uid", "==", user.uid)), (snap) => {
      myTaleReports = {};
      snap.docs.forEach((d) => { myTaleReports[d.data().tale] = true; });
      changed();
    }, () => {}));
  }
  try {
    const entry = await F.getDoc(F.doc(db, "admins", user.uid));
    me.admin = entry.exists();
    me.owner = me.admin && entry.data().role === "owner";
    me.rank = me.admin ? RANKS[teamRole(entry.data().role)] : 0;
  } catch (e) { me.admin = false; me.owner = false; me.rank = 0; }
  if (gen !== generation) return;
  if (me.admin && catalog.exists !== true) catalogState(); // builds the catalog if there is none yet
  if (me.admin && document.querySelector("[data-tale-log]")) watches.push(watchTaleLog());
  if (me.admin && document.querySelector("[data-team-log]")) watches.push(watchTeamLog());
  if (me.admin) watches.push(watchTeam()); // the ranks say whom this member may judge
  if (me.admin) {
    const byUid = (snap) => { const all = {}; snap.docs.forEach((d) => { all[d.id] = d.data({ serverTimestamps: "estimate" }); }); return all; };
    watches.push(watch(F.collection(db, "bans"), (snap) => { bans = byUid(snap); changed(); }, () => {}));
    watches.push(watch(F.collection(db, "mutes"), (snap) => { mutes = byUid(snap); changed(); }, () => {}));
    if (document.querySelector("[data-sanction-log]")) watches.push(watchSanctionLog());
    watches.push(watch(F.collection(db, "reports"), (snap) => {
      reports = snap.docs.map((d) => Object.assign({ id: d.id }, d.data())).filter((r) => ID_RE.test(r.comment || ""));
      loadReportedComments();
      changed();
    }, () => {}));
    watches.push(watch(F.collection(db, "dmFlags"), (snap) => {
      dmFlags = snap.docs.map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" }))).filter((f) => ID_RE.test(f.msg || ""));
      loadDmNames();
      changed();
    }, (e) => console.warn("[community] message flags", e)));
    watches.push(watch(F.collection(db, "taleReports"), (snap) => {
      taleReports = snap.docs.map((d) => Object.assign({ id: d.id }, d.data())).filter((r) => ID_RE.test(r.tale || ""));
      loadReportedTales();
      changed();
    }, (e) => console.warn("[community] story reports", e)));
    watches.push(watch(F.collection(db, "photoReports"), (snap) => {
      photoReports = snap.docs.map((d) => Object.assign({ id: d.id }, d.data())).filter((r) => UID_RE.test(r.target || ""));
      loadPhotoPeople();
      changed();
    }, (e) => console.warn("[community] photo reports", e)));
    watches.push(watch(F.collection(db, "aboutReports"), (snap) => {
      aboutReports = snap.docs.map((d) => Object.assign({ id: d.id }, d.data())).filter((r) => UID_RE.test(r.target || ""));
      loadPhotoPeople();
      changed();
    }, (e) => console.warn("[community] profile reports", e)));
    watches.push(watch(F.query(F.collection(db, "photos"), F.where("status", "==", "wait")), (snap) => {
      pendingPhotos = snap.docs.filter((d) => UID_RE.test(d.id)).map((d) => Object.assign({ uid: d.id }, d.data({ serverTimestamps: "estimate" })))
        .filter((p) => ID_RE.test(p.id || ""));
      changed();
    }, (e) => console.warn("[community] photo queue", e)));
    if (VOICE) watches.push(watch(F.query(F.collection(db, "voiceSends"), F.where("status", "==", "wait")), (snap) => {
      pendingVoices = snap.docs.filter((d) => ID_RE.test(d.id)).map((d) => Object.assign({ story: d.id }, d.data({ serverTimestamps: "estimate" })))
        .filter((s) => ID_RE.test(s.id || "") && UID_RE.test(s.uid || ""));
      changed();
    }, (e) => console.warn("[community] voice queue", e)));
    watches.push(watch(F.query(F.collection(db, "submissions"), F.where("status", "==", "pending")), (snap) => {
      pendingSubs = snap.docs.filter((d) => ID_RE.test(d.id)).map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })));
      changed();
    }, (e) => console.warn("[community] story queue", e)));
  }
  changed();
}

/* Readers from before names/ may share a name: the team gives it to the one who came
   first, and the others are asked (gently, once a visit) to pick another. */
let nameClash = false;
let clashChecked = "";
async function checkNameClash(uid, gen) {
  const name = (me.profile && me.profile.name) || "";
  if (!name || clashChecked === uid + "|" + name) return;
  clashChecked = uid + "|" + name;
  let owner = null;
  try { owner = await nameOwner(name); } catch (e) { return; }
  if (gen !== generation) return;
  nameClash = !!owner && owner !== uid;
  if (nameClash) {
    let told = false;
    try { told = sessionStorage.getItem("jojo-name-clash") === name; sessionStorage.setItem("jojo-name-clash", name); } catch (e) { /* storage off */ }
    if (!told) toast(t("auth.nameClash", { name }));
  }
  changed();
}

/* The team took the reader's name off (users/{uid}.nameOff): they are "Reader 1234" until they pick
   another. Told once a visit; the profile dialog keeps saying so. */
let nameOffTold = false;
function tellNameOff() {
  if (nameOffTold || !me.profile || !me.profile.nameOff) return;
  nameOffTold = true;
  toast(t("auth.nameOff", { name: me.profile.name }));
}
/* The same for the "about me" the team cleared (users/{uid}.aboutOff). */
let aboutOffTold = false;
function tellAboutOff() {
  if (aboutOffTold || !me.profile || !me.profile.aboutOff) return;
  aboutOffTold = true;
  toast(t("bio.off"));
}

const profileChecks = {}; // one check per account, even if sign-in events repeat
function ensureProfile(user) {
  if (!profileChecks[user.uid]) {
    profileChecks[user.uid] = createProfile(user).catch((e) => { delete profileChecks[user.uid]; throw e; });
  }
  return profileChecks[user.uid];
}

async function createProfile(user) {
  const ref = F.doc(db, "users", user.uid);
  if ((await F.getDoc(ref)).exists()) { keepPendingName("", ""); return; }
  const photo = googlePhoto(user);
  // The name is taken in the same batch; a name already in use gets a number
  // (a Google name or the default "Reader" often is).
  const base = cleanName(keptName(user) || user.displayName || (user.email || "").split("@")[0]);
  let lastError, taken = 0;
  for (let i = 0; i < 6; i++) {
    const name = taken === 0 ? base : (base.slice(0, 34) + " " + (100 + Math.floor(Math.random() * 9900)));
    const owner = await nameOwner(name).catch(() => null);
    if (owner && owner !== user.uid) { taken++; continue; }
    const batch = F.writeBatch(db);
    batch.set(ref, { name, avatar: photo ? "photo" : "sigil-" + (hash(user.uid) % 8), photoURL: photo, createdAt: F.serverTimestamp() });
    if (!owner) batch.set(nameRef(name), { uid: user.uid });
    try { await batch.commit(); keepPendingName("", ""); return; } catch (e) { lastError = e; }
    // Confirming the email (a new token) or a short disconnect can cut off the answer to a write
    // that went through; Firestore then sends it again and is refused, as the profile is there.
    if (await F.getDoc(ref).then((snap) => snap.exists(), () => false)) { keepPendingName("", ""); return; }
    // refused: the name was taken a moment ago, so the next try has a number;
    // a lost connection says nothing about the name, which is tried again as it is
    if (lastError.code === "permission-denied") taken++;
  }
  throw lastError || new Error("no free name");
}

/* The reader's profile; right after signing up it may still be on its way. Null if it does not come. */
async function profileSoon() {
  const uid = me.user && me.user.uid;
  for (let i = 0; i < 100 && !me.profile; i++) await new Promise((r) => setTimeout(r, 100));
  return me.user && me.user.uid === uid ? me.profile : null;
}

/* Reloads the account and, once the email is confirmed, gets a token that says so
   (the rules read email_verified from the token). Returns true when confirmed. */
async function refreshVerified() {
  const user = auth.currentUser;
  if (!user) return false;
  await user.reload();
  if (user.emailVerified) {
    await user.getIdToken(true);
    if (!me.verified) {
      me.verified = true;
      changed();
    }
  }
  return user.emailVerified;
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !me.user || me.verified || !auth) return;
  refreshVerified().then((ok) => {
    if (!ok) return;
    if (dialog.view === "verify") dialog.close();
    toast(t("auth.verifiedNow"));
  }, () => {});
});

function sendVerification(user) {
  return A.sendEmailVerification(user, { url: location.href }).catch((e) => {
    // The page's domain may be missing from the authorized domains: send without a return link.
    if (/continue-uri|unauthorized/.test(e.code || "")) return A.sendEmailVerification(user);
    throw e;
  });
}

/* Readers must be signed in and confirmed to write or like. */
function canWrite() {
  if (!me.user) { dialog.open("signin"); return false; }
  if (!me.verified) { dialog.open("verify"); return false; }
  return true;
}

let changeQueued = false;
function changed() {
  if (changeQueued) return;
  changeQueued = true;
  queueMicrotask(() => {
    changeQueued = false;
    renderAccount();
    thread.renderComposer();
    thread.renderList();
    pushStoryLikes();
    site.setViewer(me.user ? me.user.uid : null, me.admin, myTaleReports, me.owner, !!reading.data && canModerate(reading.data.uid));
    if (site.setWorldSaver) site.setWorldSaver(me.admin && window.JOJO_WORLD ? saveWorldPlace : null);
    changeHooks.forEach((fn) => fn());
    syncVoice();
    renderFollowSlots();
    renderReportsPage();
    renderTaleLog();
    renderTeamLog();
    renderTeam();
    renderSanctions();
    dialog.refresh();
  });
}

/* ---------- News for authors: the moderator's decisions ---------- */

/* A story published (or an edit of it), or a submission returned with a reason,
   since the author last looked. What the author has seen is kept in seen/{uid}
   (only they can read it), so "mark as read" holds on every device and in private
   windows; this browser keeps a copy (localStorage) to show the news at once. */
const NEWS_DAYS = 3; // with nothing saved yet, stories published in the last days count as news
let mine = { subs: null, tales: null };
let news = [];
let seenLoaded = false; // seen/{uid} read: no news is shown before, so nothing flashes

function seenKey() { return "jojo-seen-" + me.user.uid; }
function readSeen() {
  try { return JSON.parse(localStorage.getItem(seenKey()) || "null"); } catch (e) { return null; }
}
function writeSeen(seen, local) {
  try { localStorage.setItem(seenKey(), JSON.stringify(seen)); } catch (e) { /* storage off */ }
  if (local || !me.user) return;
  const rejected = seen.rejected.slice(-200), tales = {};
  Object.keys(seen.tales).slice(-1000).forEach((id) => { tales[id] = seen.tales[id]; });
  const data = { rejected, tales };
  if (Number.isInteger(seen.replies)) data.replies = seen.replies;
  F.setDoc(F.doc(db, "seen", me.user.uid), data).catch((e) => console.warn("[community] seen", e));
}
function validSeen(x) {
  return !!x && Array.isArray(x.rejected) && x.tales && typeof x.tales === "object";
}
/* What this browser and the server know together: either one having seen it is enough. */
function mergeSeen(a, b) {
  if (!validSeen(a)) return validSeen(b) ? b : null;
  if (!validSeen(b)) return a;
  const tales = Object.assign({}, b.tales);
  Object.keys(a.tales).forEach((id) => { tales[id] = Math.max(a.tales[id] || 0, tales[id] || 0); });
  const both = { rejected: [...new Set(b.rejected.concat(a.rejected))], tales };
  const replies = Math.max(Number(a.replies) || 0, Number(b.replies) || 0);
  if (replies) both.replies = replies;
  return both;
}
async function loadSeen(uid, gen) {
  let server = null;
  try {
    const snap = await F.getDoc(F.doc(db, "seen", uid));
    if (snap.exists()) server = snap.data();
  } catch (e) { console.warn("[community] seen", e); }
  if (gen !== generation) return;
  const local = readSeen();
  const both = mergeSeen(local, server);
  if (both) writeSeen(both, JSON.stringify(both) === JSON.stringify(server));
  seenLoaded = true;
  computeNews();
  changed();
}
function newsKey(item) { return item.kind === "rejected" ? "r:" + item.id + "|" + item.reason : "t:" + item.id + "|" + item.at; }

/* The team's corrections of the author's stories: taleVersions/{id} keeps the version before each
   one and a note for the author. Read only for stories that have one (tales/{id}.edit). */
let versions = {}; // version id → its document, null while loading or gone
function loadVersions() {
  (mine.tales || []).forEach((d) => {
    if (!ID_RE.test(d.edit || "") || d.edit in versions) return;
    versions[d.edit] = null;
    const known = versions;
    F.getDoc(F.doc(db, "taleVersions", d.edit)).then((snap) => {
      if (!snap.exists() || known !== versions) return;
      versions[d.edit] = snap.data();
      computeNews();
      changed();
    }, (e) => console.warn("[community] version", e));
  });
}
const noteOf = (d) => (versions[d.edit] && versions[d.edit].note) || "";

/* The author's own submissions and stories, from community.js or from add.html (submit.js). */
function setMine(subs, tales) {
  mine = { subs, tales };
  loadVersions();
  watchMySends();
  computeNews();
  changed();
}

function computeNews() {
  news = [];
  if (!me.user || !mine.subs || !mine.tales || !seenLoaded) return;
  let seen = readSeen();
  if (!seen) {
    const recent = Date.now() - NEWS_DAYS * 864e5;
    seen = { rejected: [], tales: {} };
    mine.tales.forEach((d) => { const at = millis(d.updatedAt); if (at && at < recent) seen.tales[d.id] = at; });
    writeSeen(seen);
  }
  mine.subs.forEach((s) => {
    const item = { kind: "rejected", id: s.id, title: s.title, lang: s.lang, reason: s.reason || "" };
    if (s.status === "rejected" && seen.rejected.indexOf(newsKey(item)) < 0) news.push(item);
  });
  mine.tales.forEach((d) => {
    const at = millis(d.updatedAt);
    if (!at || seen.tales[d.id] === at) return;
    news.push({ kind: d.edit ? "edited" : seen.tales[d.id] ? "updated" : "published", id: d.id, title: d.title, lang: d.lang, at, note: d.edit ? noteOf(d) : "" });
  });
  toastNews();
}

/* One message per decision and browser session, on whatever page the author is. */
function toastNews() {
  let told = [];
  try { told = JSON.parse(sessionStorage.getItem("jojo-news-told") || "[]"); } catch (e) { /* storage off */ }
  const fresh = news.filter((n) => told.indexOf(newsKey(n)) < 0);
  if (!fresh.length) return;
  try { sessionStorage.setItem("jojo-news-told", JSON.stringify(told.concat(fresh.map(newsKey)))); } catch (e) { /* storage off */ }
  if (fresh.length > 1) { toast(t("news.toastMany", { n: fresh.length })); return; }
  const n = fresh[0];
  toast(t(n.kind === "rejected" ? "news.toastRejected" : n.kind === "edited" ? "news.toastEdited" : n.kind === "updated" ? "news.toastUpdated" : "news.toastPublished", { title: n.title }));
}

/* item: one decision, or nothing for all of them. */
function markNewsSeen(item) {
  if (!me.user || !mine.subs || !mine.tales || !seenLoaded) return;
  const seen = readSeen() || { rejected: [], tales: {} };
  const items = item ? [item] : news;
  if (!item) {
    // Start afresh from what is there now, so old entries do not pile up.
    seen.rejected = [];
    seen.tales = {};
    mine.tales.forEach((d) => { const at = millis(d.updatedAt); if (at) seen.tales[d.id] = at; });
    mine.subs.forEach((s) => { if (s.status === "rejected") seen.rejected.push(newsKey({ kind: "rejected", id: s.id, reason: s.reason || "" })); });
  } else {
    items.forEach((n) => {
      if (n.kind === "rejected") seen.rejected.push(newsKey(n));
      else seen.tales[n.id] = n.at;
    });
  }
  writeSeen(seen);
  computeNews();
  changed();
}

function newsHTML() {
  if (!news.length) return "";
  const kind = { published: "news.published", updated: "news.updated", edited: "news.edited", rejected: "news.rejected" };
  return '<section class="news-box" aria-labelledby="news-title"><h3 id="news-title">' + esc(t("news.title")) + '</h3><ul class="news-list">' +
    news.map((n) => {
      const href = n.kind === "rejected" ? "write.html#edit-" + n.id : "story.html#tale-" + n.id;
      return '<li class="news-' + n.kind + '"><span class="news-kind">' + esc(t(kind[n.kind])) + "</span> " +
        '<b lang="' + esc(n.lang) + '" dir="' + (n.lang === "he" ? "rtl" : "ltr") + '">' + esc(n.title) + "</b>" +
        (n.kind === "rejected" && n.reason ? '<span class="news-reason">' + esc(t("add.reason", { reason: n.reason })) + "</span>" : "") +
        (n.note ? '<span class="news-reason">' + esc(t("add.editNote", { note: n.note })) + "</span>" : "") +
        ' <a href="' + href + '" data-news="' + esc(newsKey(n)) + '">' + esc(t(n.kind === "rejected" ? "news.fix" : "news.open")) + "</a></li>";
    }).join("") +
    '</ul><button class="link-btn" type="button" data-act="newsSeen">' + esc(t("news.seen")) + "</button></section>";
}

/* ---------- Reports ---------- */

function reportsFor(commentId) { return reports.filter((r) => r.comment === commentId); }
const allReportedIds = () => [...new Set(reports.map((r) => r.comment))];
/* Reports this member may decide: on the team's own comments, only someone above them (canModerate). */
function reportedIds() { return allReportedIds().filter((id) => !reportedComments[id] || canModerate(reportedComments[id].uid)); }

/* Moderators see a piece of each reported comment in their profile. */
async function loadReportedComments() {
  const missing = allReportedIds().filter((id) => !(id in reportedComments));
  if (!missing.length) return;
  await Promise.all(missing.map(async (id) => {
    try {
      const snap = await F.getDoc(F.doc(db, "comments", id));
      reportedComments[id] = snap.exists() ? snap.data() : null;
    } catch (e) { reportedComments[id] = null; }
  }));
  changed();
}

/* Removes every report on a comment: after hiding it, or when the reports are dismissed. */
function dismissReports(commentId, batch) {
  const own = !batch;
  batch = batch || F.writeBatch(db);
  reportsFor(commentId).forEach((r) => batch.delete(F.doc(db, "reports", r.id)));
  return own ? batch.commit().then(() => refresh()) : batch;
}

function threadLink(threadId) {
  if (/^club-[a-z]+$/.test(threadId || "")) return { href: "club.html#" + threadId, title: t("auth.clubThread") + ": " + site.clubName(threadId.slice(5)) };
  if (/^topic-[A-Za-z0-9]{20}$/.test(threadId || "")) return { href: "club.html#" + threadId, title: topicTitles[threadId.slice(6)] || t("topic.inClub") };
  if (!/^(story|tale)-/.test(threadId || "")) return { href: "about.html#discussion", title: t("auth.projectThread") };
  const story = site.findStory(threadId);
  return { href: "story.html#" + threadId, title: story ? site.storyTitle(story) : t("auth.readerStory") };
}

function taleReportsFor(taleId) { return taleReports.filter((r) => r.tale === taleId); }
const allReportedTaleIds = () => [...new Set(taleReports.map((r) => r.tale))];
function reportedTaleIds() { return allReportedTaleIds().filter((id) => !reportedTales[id] || canModerate(reportedTales[id].uid)); }

async function loadReportedTales() {
  const missing = allReportedTaleIds().filter((id) => !(id in reportedTales));
  if (!missing.length) return;
  await Promise.all(missing.map(async (id) => {
    try {
      const snap = await F.getDoc(F.doc(db, "tales", id));
      reportedTales[id] = snap.exists() ? snap.data() : null;
    } catch (e) { reportedTales[id] = null; }
  }));
  changed();
}

/* ---------- Moderators' log of story decisions ----------
   taleLog/{id}: who published, sent back, returned to the author or corrected a story, dismissed the
   reports on it, or put on / took off its AI mark; the author's "undo" of a correction too. Added to
   the decision's own batch (the rules refuse one without it); the team only, never edited.
   ("takedown" is from before stories were returned to their authors.) */
const LOG_ACTIONS = ["publish", "reject", "return", "edit", "undo", "takedown", "dismiss", "aimark", "aiunmark"];
/* The id of an entry about a document that cannot name it: the action, the document and the time
   the document had (ms). The same in firestore.rules (logKey). */
function stampKey(action, id, at) { return action + "_" + id + "_" + Math.floor(millis(at)); }
/* Adds the entry and returns its id. */
function logTale(batch, action, story, info, key) {
  info = info || {};
  const ref = key ? F.doc(db, "taleLog", key) : F.doc(F.collection(db, "taleLog"));
  batch.set(ref, {
    action, story,
    title: String(info.title || "").slice(0, 120),
    author: String(info.uid || ""),
    note: String(info.note || "").slice(0, 500),
    by: me.user.uid,
    byName: (me.profile && me.profile.name) || "",
    at: F.serverTimestamp()
  });
  return ref.id;
}

/* teamLog/{id}: the team's other decisions, required by the rules in the same way. */
const TEAM_ACTIONS = ["hide", "unhide", "topichide", "topicshow", "lock", "unlock", "topicdel", "photook", "photono", "photooff", "voiceok", "voiceno", "voiceoff", "dmdel", "name", "about"];
function logTeam(batch, action, target, info, key) {
  info = info || {};
  const ref = key ? F.doc(db, "teamLog", key) : F.doc(F.collection(db, "teamLog"));
  batch.set(ref, {
    action, target,
    uid: String(info.uid || ""),
    name: String(info.name || "").slice(0, 120),
    note: String(info.note || "").slice(0, 300),
    by: me.user.uid,
    byName: (me.profile && me.profile.name) || "",
    at: F.serverTimestamp()
  });
  return ref.id;
}
let teamLog = null; // the latest entries for the team's page, null while loading
function watchTeamLog() {
  return watch(F.query(F.collection(db, "teamLog"), F.orderBy("at", "desc"), F.limit(LOG_SIZE)), (snap) => {
    teamLog = snap.docs.map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })))
      .filter((x) => TEAM_ACTIONS.indexOf(x.action) >= 0);
    renderTeamLog();
  }, (e) => console.warn("[community] team log", e));
}
function renderTeamLog() {
  const box = document.querySelector("[data-team-log]");
  if (!box) return;
  if (!me.admin) { box.innerHTML = ""; return; }
  if (!teamLog) { box.innerHTML = '<p class="lede">…</p>'; return; }
  if (!teamLog.length) { box.innerHTML = '<p class="lede">' + esc(t("log.empty")) + "</p>"; return; }
  const place = { photook: 1, photono: 1, photooff: 1, name: 1, about: 1 }; // what the entry leads to
  box.innerHTML = '<ol class="log-list">' + teamLog.map((x) => {
    const when = millis(x.at);
    const href = place[x.action] && UID_RE.test(x.target) ? profileHref(x.target)
      : /^voice/.test(x.action) && ID_RE.test(x.target) ? "story.html#tale-" + x.target
      : /^(topichide|topicshow|lock|unlock)$/.test(x.action) && ID_RE.test(x.target) ? "club.html#topic-" + x.target
      : /^(un)?hide$/.test(x.action) && x.note ? threadLink(x.note).href : "";
    const what = esc(x.name || "—");
    const focus = /^(un)?hide$/.test(x.action) ? ' data-focus="' + esc(x.target) + '"' : "";
    return '<li class="log-item"><time datetime="' + esc(new Date(when).toISOString()) + '">' + esc(fullTime(when)) + "</time> " +
      "<b>" + esc(x.byName || "—") + "</b> " + esc(t("tlog." + x.action)) + " «" + (href ? '<a href="' + esc(href) + '"' + focus + ">" + what + "</a>" : what) + "»" +
      (/^(photo|voice)/.test(x.action) && x.note ? '<span class="log-note">' + esc(t("add.reason", { reason: t((x.action[0] === "p" ? "photo" : "voice") + ".why." + x.note) })) + "</span>" : "") +
      (x.action === "about" && x.note ? '<span class="log-note">«' + esc(x.note) + "»</span>" : "") + "</li>";
  }).join("") + "</ol>";
}

let taleLog = null; // the latest entries for the moderators' page, null while loading
const LOG_SIZE = 50;
function watchTaleLog() {
  return watch(F.query(F.collection(db, "taleLog"), F.orderBy("at", "desc"), F.limit(LOG_SIZE)), (snap) => {
    taleLog = snap.docs.map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })))
      .filter((x) => LOG_ACTIONS.indexOf(x.action) >= 0);
    renderTaleLog();
  }, (e) => console.warn("[community] story log", e));
}

function renderTaleLog() {
  const box = document.querySelector("[data-tale-log]");
  if (!box) return;
  box.closest("section").hidden = !me.admin;
  if (!me.admin) { box.innerHTML = ""; return; }
  if (!taleLog) { box.innerHTML = '<p class="lede">…</p>'; return; }
  if (!taleLog.length) { box.innerHTML = '<p class="lede">' + esc(t("log.empty")) + "</p>"; return; }
  box.innerHTML = '<ol class="log-list">' + taleLog.map((x) => {
    const when = millis(x.at);
    const story = ["takedown", "reject", "return"].indexOf(x.action) >= 0
      ? esc(x.title) : '<a href="story.html#tale-' + esc(x.story) + '">' + esc(x.title) + "</a>";
    return '<li class="log-item"><time datetime="' + esc(new Date(when).toISOString()) + '">' + esc(fullTime(when)) + "</time> " +
      "<b>" + esc(x.byName || "—") + "</b> " + esc(t("log." + x.action)) + " «" + story + "»" +
      (x.note ? '<span class="log-note">' + esc(t("add.reason", { reason: x.note })) + "</span>" : "") + "</li>";
  }).join("") + "</ol>";
}

/* ---------- The team: the administrator, the deputies and the moderators ----------
   admins/{uid}: role "owner" (set in the Firebase console), "deputy" or "moderator" (an owner
   gives, changes and takes them here). The whole team sees the list; only an owner changes it. */
function watchTeam() {
  return watch(F.collection(db, "admins"), async (snap) => {
    const next = {};
    await Promise.all(snap.docs.map(async (d) => {
      let name = (team && team[d.id] && team[d.id].name) || "";
      if (!name) {
        try { const u = await F.getDoc(F.doc(db, "users", d.id)); name = u.exists() ? u.data().name || "" : ""; } catch (e) { /* no profile */ }
      }
      next[d.id] = { role: teamRole(d.data().role), name };
    }));
    team = next;
    teamFresh = !(snap.metadata && snap.metadata.fromCache);
    changed();
    syncRoles();
  }, (e) => { console.warn("[community] team", e); checkStillTeam(); }, SERVER_TOO);
}

/* A moderator removed while their page is open: the lists stop coming (the rules refuse
   them), so the page asks once more and, if they are off the team, puts its tools away. */
async function checkStillTeam() {
  if (!me.admin || !me.user) return;
  const gen = generation;
  let still = true;
  try { still = (await F.getDoc(F.doc(db, "admins", me.user.uid))).exists(); } catch (e) { return; }
  if (still || gen !== generation) return;
  me.admin = false;
  me.owner = false;
  me.rank = 0;
  team = null;
  teamFresh = false;
  bans = {};
  mutes = {};
  sanctionLog = null;
  reports = [];
  taleReports = [];
  pendingSubs = null;
  pendingPhotos = null;
  pendingVoices = null;
  photoReports = [];
  aboutReports = [];
  taleLog = null;
  teamLog = null;
  changed();
}

// Takes a reader on the team, or moves a member between the two roles. The public role mark
// changes in the same batch (roles/team).
function addModerator(uid, role) {
  role = role === "deputy" ? "deputy" : "moderator";
  rolesTouched[uid] = Date.now();
  const batch = F.writeBatch(db);
  batch.set(F.doc(db, "admins", uid), { role, by: me.user.uid, at: F.serverTimestamp() });
  roleEntry(batch, uid, role);
  return batch.commit().then(() => { if (roles.team) roles.team[uid] = role; rolesChanged(); refresh(); });
}
function removeModerator(uid) {
  rolesTouched[uid] = Date.now();
  const batch = F.writeBatch(db);
  batch.delete(F.doc(db, "admins", uid));
  roleEntry(batch, uid, null);
  return batch.commit().then(() => { if (roles.team) delete roles.team[uid]; rolesChanged(); refresh(); });
}

function renderTeam() {
  const box = document.querySelector("[data-team]");
  if (!box) return;
  box.closest("section").hidden = !me.admin;
  if (!me.admin) { box.innerHTML = ""; return; }
  if (!team) { box.innerHTML = '<p class="lede">…</p>'; return; }
  const ids = Object.keys(team).sort((a, b) => RANKS[team[b].role] - RANKS[team[a].role] || team[a].name.localeCompare(team[b].name));
  const rows = ids.map((uid) => {
    const m = team[uid];
    const remove = me.owner && m.role !== "owner" && uid !== me.user.uid
      ? ' <button class="btn btn-quiet btn-sm" type="button" data-act="changeRole" data-role="' + (m.role === "deputy" ? "moderator" : "deputy") + '" data-id="' + esc(uid) + '">' + esc(t(m.role === "deputy" ? "team.toModerator" : "team.toDeputy")) + "</button>" +
        ' <button class="btn btn-quiet btn-sm" type="button" data-act="removeMod" data-id="' + esc(uid) + '">' + esc(t("team.remove")) + "</button>" : "";
    return '<li class="team-item"><a class="team-name" href="' + profileHref(uid) + '">' + esc(m.name || "—") + "</a> " +
      '<span class="st st-' + (m.role === "owner" ? "published" : "pending") + '">' + esc(t("team." + m.role)) + "</span>" +
      (uid === me.user.uid ? ' <span class="c-you">' + esc(t("c.you")) + "</span>" : "") + remove + "</li>";
  }).join("");
  const add = me.owner
    ? '<form class="team-add" data-form="addMod"><label for="team-uid">' + esc(t("team.addLabel")) + "</label>" +
      '<div class="c-form-row"><input id="team-uid" name="uid" autocomplete="off" spellcheck="false" maxlength="128" required>' +
      '<select name="role" aria-label="' + esc(t("team.role")) + '"><option value="moderator">' + esc(t("role.moderator")) + '</option><option value="deputy">' + esc(t("role.deputy")) + "</option></select>" +
      '<button class="btn btn-primary btn-sm" type="submit">' + esc(t("team.addBtn")) + "</button></div>" +
      '<p class="form-note">' + esc(t("team.addHint")) + "</p></form>"
    : '<p class="form-note">' + esc(t("team.ownerOnly")) + "</p>";
  // the list is drawn again with every news from the database: keep what the owner has typed and picked
  const picked = (box.querySelector('select[name="role"]') || {}).value;
  const old = box.querySelector("#team-uid"), typed = old ? old.value : "", focused = !!old && old === document.activeElement;
  box.innerHTML = '<ul class="team-list">' + rows + "</ul>" + add;
  const field = box.querySelector("#team-uid");
  if (field && typed) field.value = typed;
  if (field && focused) field.focus();
  const role = box.querySelector('select[name="role"]');
  if (role && picked) role.value = picked;
}

/* ---------- Blocks and silences ----------
   Blocked (bans/{uid}): no comments, likes, reports or stories. The owner blocks for some days
   or for good, a deputy for up to 30 days, a moderator for 24 hours, until the others are back.
   Anyone on the team silences a reader in the comments (mutes/{uid}) for up to 30 days.
   Both carry a reason the reader sees; sanctionLog keeps who did what. */
const BAN_TERMS = { 1: [24], 2: [24, 24 * 7, 24 * 30], 3: [24, 24 * 7, 24 * 30, 24 * 365, 0] }; // by rank, in hours, 0 = for good
function termsOf(kind) { return kind === "ban" ? BAN_TERMS[me.rank] || [] : [1, 24, 24 * 7, 24 * 30]; }
const usualTerm = (kind) => { const all = termsOf(kind); return all[1] || all[0]; };
/* One's own block or silence, or one set by someone of one's rank or below. */
function mayLift(d) { return !!d && me.admin && (d.by === me.user.uid || me.rank >= rankOf(d.by)); }
const banWhat = (kind) => t(kind === "ban" ? "c.banWhat" : "c.muteWhat") + (kind === "ban" && me.rank === 1 ? " " + t("c.banShort") : "");

function termText(h) {
  if (!h) return t("ban.forever");
  return h < 24 ? plural("ban.hours", h) : plural("ban.days", h / 24);
}
function untilText(d) {
  return d.until == null ? t("ban.forever") : t("ban.until", { date: fullTime(millis(d.until)) });
}

function sanctionEntry(action, uid, name, reason, until) {
  return {
    action, target: uid, name: String(name || "").slice(0, 40), reason: String(reason || "").slice(0, 300), until: until || null,
    by: me.user.uid, byName: (me.profile && me.profile.name) || "", at: F.serverTimestamp()
  };
}
function applySanction(kind, uid, name, reason, hours) {
  const until = hours ? F.Timestamp.fromMillis(Date.now() + hours * 3600e3) : null;
  const batch = F.writeBatch(db), entry = F.doc(F.collection(db, "sanctionLog"));
  batch.set(F.doc(db, kind === "ban" ? "bans" : "mutes", uid), { by: me.user.uid, at: F.serverTimestamp(), name: String(name || "").slice(0, 40), reason, until, log: entry.id });
  batch.set(entry, sanctionEntry(kind, uid, name, reason, until));
  return batch.commit().then(() => refresh());
}
function liftSanction(kind, uid) {
  const d = (kind === "ban" ? bans : mutes)[uid] || {};
  const batch = F.writeBatch(db);
  batch.delete(F.doc(db, kind === "ban" ? "bans" : "mutes", uid));
  batch.set(F.doc(db, "sanctionLog", stampKey("un" + kind, uid, d.at)), sanctionEntry("un" + kind, uid, d.name, "", null));
  return batch.commit().then(() => refresh());
}
function isBanned(uid) { return inForce(bans[uid]); }
function isMuted(uid) { return !!mutes[uid] && mutes[uid].until != null && inForce(mutes[uid]); }

/* What a blocked or silenced reader reads instead of the comment form. */
function sanctionNote() {
  const d = me.banned ? me.ban : me.mute;
  const key = me.banned ? (d.until == null ? "c.bannedForever" : "c.bannedUntil") : "c.mutedUntil";
  const until = d.until == null ? "" : fullTime(millis(d.until));
  return "<p>" + esc(t(key, { date: until })) + "</p>" + (d.reason ? '<p class="c-hint">' + esc(t("ban.reason", { reason: d.reason })) + "</p>" : "");
}

const SANCTION_LOG_SIZE = 50;
function watchSanctionLog() {
  return watch(F.query(F.collection(db, "sanctionLog"), F.orderBy("at", "desc"), F.limit(SANCTION_LOG_SIZE)), (snap) => {
    sanctionLog = snap.docs.map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })))
      .filter((x) => ["ban", "unban", "mute", "unmute"].indexOf(x.action) >= 0);
    renderSanctions();
  }, (e) => console.warn("[community] sanction log", e));
}

/* add.html#sanctions: who is blocked or silenced now, and the log. */
function renderSanctions() {
  const box = document.querySelector("[data-sanctions]");
  if (!box) return;
  box.closest("section").hidden = !me.admin;
  if (!me.admin) { box.innerHTML = ""; return; }
  const who = (uid) => (team && team[uid] && team[uid].name) || "—";
  const rows = [];
  Object.keys(bans).filter(isBanned).forEach((uid) => rows.push({ kind: "ban", uid, d: bans[uid] }));
  Object.keys(mutes).filter(isMuted).forEach((uid) => rows.push({ kind: "mute", uid, d: mutes[uid] }));
  rows.sort((a, b) => millis(b.d.at) - millis(a.d.at));
  const list = rows.length ? '<ul class="team-list sanction-list">' + rows.map((r) => {
    const lift = mayLift(r.d)
      ? ' <button class="btn btn-quiet btn-sm" type="button" data-act="lift" data-kind="' + r.kind + '" data-id="' + esc(r.uid) + '">' + esc(t("ban.lift")) + "</button>" : "";
    return '<li class="team-item"><b>' + esc(r.d.name || r.uid) + "</b> " +
      '<span class="st st-' + (r.kind === "ban" ? "rejected" : "pending") + '">' + esc(t("ban.kind." + r.kind)) + "</span> " +
      esc(untilText(r.d)) + lift +
      '<span class="log-note">' + esc(t("ban.reason", { reason: r.d.reason || "—" })) + " · " + esc(t("ban.by", { name: who(r.d.by) })) + "</span></li>";
  }).join("") + "</ul>" : '<p class="lede">' + esc(t("ban.none")) + "</p>";
  const log = box.parentNode.querySelector("[data-sanction-log]");
  if (log) {
    log.innerHTML = !sanctionLog ? '<p class="lede">…</p>' : !sanctionLog.length ? '<p class="lede">' + esc(t("log.empty")) + "</p>" :
      '<ol class="log-list">' + sanctionLog.map((x) => {
        const when = millis(x.at);
        const term = (x.action === "ban" || x.action === "mute") ? " (" + untilText(x) + ")" : "";
        return '<li class="log-item"><time datetime="' + esc(new Date(when).toISOString()) + '">' + esc(fullTime(when)) + "</time> " +
          "<b>" + esc(x.byName || "—") + "</b> " + esc(t("ban.log." + x.action)) + " " + esc(x.name || x.target) + esc(term) +
          (x.reason ? '<span class="log-note">' + esc(t("ban.reason", { reason: x.reason })) + "</span>" : "") + "</li>";
      }).join("") + "</ol>";
  }
  box.innerHTML = list + (me.owner ? '<p class="form-note">' + esc(t("ban.ipHint")) + "</p>" : "");
}

/* Removes every report on a story: when they are dismissed or the story is taken down. */
function dismissTaleReports(taleId, batch) {
  const own = !batch;
  batch = batch || F.writeBatch(db);
  taleReportsFor(taleId).forEach((r) => batch.delete(F.doc(db, "taleReports", r.id)));
  return own ? batch.commit().then(() => refresh()) : batch;
}

function taleReportHTML(id) {
  const list = taleReportsFor(id);
  const story = reportedTales[id];
  const reasons = TALE_REASONS.filter((r) => list.some((x) => x.reason === r))
    .map((r) => { const n = list.filter((x) => x.reason === r).length; return t("tale.reason." + r) + (n > 1 ? " ×" + n : ""); }).join(", ");
  const notes = list.filter((x) => x.note).map((x) => '<li>«' + esc(x.note) + "»</li>").join("");
  const title = story === undefined ? "…" : !story ? t("tale.gone") : story.title + " — " + story.authorName;
  return '<li class="report-item"><p class="report-where"><span class="report-kind">' + esc(t("auth.kindStory")) + "</span> " +
    esc(title) + ' · <b>' + esc(plural("c.flags", list.length)) + "</b></p>" +
    '<p class="report-why">' + esc(reasons) + "</p>" + (notes ? '<ul class="report-notes">' + notes + "</ul>" : "") +
    '<p class="report-actions">' + (story ? '<a class="btn btn-quiet btn-sm" href="story.html#tale-' + esc(id) + '">' + esc(t("auth.reportsOpen")) + "</a>" : "") +
    '<button class="btn btn-quiet btn-sm" type="button" data-act="dismissTale" data-id="' + esc(id) + '">' + esc(t("c.dismiss")) + "</button></p></li>";
}

/* ---------- Profile photos (js/photos.js) ---------- */

let photoTools = null;
function photos() {
  photoTools = photoTools || import("./photos.js?v=dev").then((m) => Object.assign({ shrink: m.shrink }, m.start({
    F, db, me, t, esc, toast, errorText, relTime, millis, site, refresh, profileHref, copyPerson,
    api: PHOTOS, isOwnPhoto, ownPhoto, drawnFor,
    waiting: () => queueOf(pendingPhotos), canModerate, logTeam, stampKey, reportsOn: photoReportsFor,
    onChange: (fn) => changeHooks.push(fn)
  }))).catch((e) => { photoTools = null; throw e; });
  return photoTools;
}

/* A moderator's decision is told once in each browser; the profile keeps showing it. */
const PHOTO_SEEN = "jojo-photo-seen";
function tellPhotoNews() {
  const p = me.photo;
  if (!p || ["ok", "no", "off"].indexOf(p.status) < 0) return;
  const key = p.status + ":" + millis(p.at);
  try {
    if (localStorage.getItem(PHOTO_SEEN) === key) return;
    localStorage.setItem(PHOTO_SEEN, key);
  } catch (e) { return; }
  toast(photoSays(p));
}
function photoSays(p) {
  return p.status === "wait" ? t("photo.waiting") : p.status === "ok" ? t("photo.isOk")
    : p.status === "no" ? t("photo.isNo", { reason: t("photo.why." + p.reason) })
    : p.status === "off" ? t("photo.isOff", { reason: t("photo.why." + p.reason) }) : "";
}

/* ---------- Voices (js/voice.js): voice messages and stories read by their authors ---------- */

let voiceTools = null;
function voices() {
  voiceTools = voiceTools || import("./voice.js?v=dev").then((m) => Object.assign(m.start({
    F, db, me, t, esc, toast, errorText, millis, fullTime, site, refresh,
    api: VOICE, voiceMark, waiting: () => queueOf(pendingVoices), canModerate, logTeam, stampKey, mySends: () => mySends, says: voiceSays,
    voicesChanged: (story) => { if (story === reading.id) readVoice(story); refresh(); },
    onChange: (fn) => changeHooks.push(fn)
  }), { lib: m })).catch((e) => { voiceTools = null; throw e; });
  return voiceTools;
}
function voiceSays(s) {
  return s.status === "wait" ? t("voice.waiting") : s.status === "ok" ? t("voice.isOk")
    : s.status === "no" ? t("voice.isNo", { reason: t("voice.why." + s.reason) })
    : s.status === "off" ? t("voice.isOff", { reason: t("voice.why." + s.reason) }) : "";
}
/* Only authors of published stories have anything to read here. */
function watchMySends() {
  if (!VOICE || sendsWatched || !me.user || !mine.tales || !mine.tales.length) return;
  sendsWatched = true;
  watches.push(watch(F.query(F.collection(db, "voiceSends"), F.where("uid", "==", me.user.uid)), (snap) => {
    mySends = {};
    snap.docs.forEach((d) => { mySends[d.id] = d.data({ serverTimestamps: "estimate" }); });
    tellVoiceNews();
    changed();
  }, (e) => console.warn("[community] my readings", e)));
}
/* A moderator's decision is told once in each browser; the story's page keeps showing it. */
const VOICE_SEEN = "jojo-voice-seen";
function tellVoiceNews() {
  try {
    const seen = JSON.parse(localStorage.getItem(VOICE_SEEN) || "{}"), now = {};
    let fresh = null;
    Object.keys(mySends).forEach((id) => {
      const s = mySends[id];
      if (s.status === "wait") return;
      now[id] = s.status + ":" + millis(s.at);
      if (seen[id] !== now[id]) fresh = s;
    });
    localStorage.setItem(VOICE_SEEN, JSON.stringify(now));
    if (fresh) toast(voiceSays(fresh));
  } catch (e) { /* storage off */ }
}
/* The reading page: the open story's approved reading goes to js/listen.js. */
let voiced = null; // { uid, id, secs } of the open story
function readVoice(id) {
  const tell = (v) => {
    voiced = v;
    document.dispatchEvent(new CustomEvent("jojo:voice", { detail: v && { story: "tale-" + id, secs: v.secs, url: VOICE + "/story/" + v.uid + "/" + id + "/" + v.id } }));
    syncVoice();
  };
  if (!id || !VOICE) { tell(null); return; }
  F.getDoc(F.doc(db, "voices", id)).then((snap) => {
    if (id !== reading.id) return;
    const v = snap.exists() ? snap.data() : null;
    tell(v && UID_RE.test(v.uid || "") && ID_RE.test(v.id || "") && v.secs > 0 ? v : null);
  }, (e) => { console.warn("[community] reading", e); if (id === reading.id) tell(null); });
}
/* The panel for the story's author, or for a moderator when there is a reading to take down. */
function syncVoice() {
  if (!VOICE || !document.querySelector("[data-voice-panel]")) return;
  const own = reading.id && reading.data && { id: reading.id, uid: reading.data.uid };
  const needed = own && me.user && (me.user.uid === own.uid || (canModerate(own.uid) && voiced));
  if (!needed && !voiceTools) return;
  voices().then((v) => v.open(needed ? own : null, voiced), (e) => console.warn("[community] voice", e));
}
/* Before a story goes: its recordings. A moderator is not stopped by a Worker that is down. */
async function dropVoices(story, uid) {
  if (!VOICE) return;
  try {
    if (!(await F.getDoc(F.doc(db, "voices", story))).exists() && !(me.user.uid === uid && mySends[story]) && !(pendingVoices || []).some((s) => s.story === story)) return;
    await (await voices()).removeAll(story, uid);
  } catch (e) {
    if (!me.admin) throw { code: "jojo/voiceDelete" };
    console.warn("[community] recordings", e);
  }
}

/* The profile dialog: the reader's own photo, from choosing a file to the decision. */
function ownPhotoHTML() {
  if (!PHOTOS) return me.photo && me.photo.status === "off" ? '<p class="field-hint">' + esc(photoSays(me.photo)) + "</p>" : "";
  const p = me.photo, draft = dialog.draft.photo;
  const btn = (act, key, cls) => '<button class="btn ' + (cls || "btn-quiet") + ' btn-sm" type="button" data-act="' + act + '">' + esc(t(key)) + "</button>";
  const pick = (key) => '<label class="btn btn-quiet btn-sm photo-pick">' + esc(t(key)) +
    '<input class="visually-hidden" type="file" data-photo-file accept="image/jpeg,image/png,image/webp"></label>';
  let html;
  if (!me.verified) html = '<p class="field-hint">' + esc(t("photo.err.email")) + "</p>";
  else if (me.banned) html = "";
  else if (draft) {
    html = '<div class="photo-draft"><img class="photo-big" src="' + esc(draft.url) + '" alt="' + esc(t("photo.preview")) + '"><div><p class="field-hint">' + esc(t("photo.previewHint")) + "</p>" +
      '<p class="photo-acts">' + btn("photoSend", "photo.send", "btn-primary") + btn("photoDrop", "auth.cancel") + "</p></div></div>";
  } else {
    const says = p ? photoSays(p) : "";
    html = (says ? '<p class="photo-says" data-photo-says="' + esc(p.status) + '">' + esc(says) + "</p>" : "") +
      '<p class="field-hint">' + esc(t("photo.hint")) + "</p>" +
      '<p class="photo-acts">' + pick(p && (p.shown || p.status === "wait") ? "photo.pickOther" : "photo.pick") +
      (p && p.status === "wait" ? btn("photoWithdraw", "photo.withdraw") : "") +
      (p && p.shown ? btn("photoRemove", "photo.remove") : "") + "</p>";
  }
  return html ? '<div class="field own-photo"><span class="label">' + esc(t("photo.title")) + "</span>" + html + "</div>" : "";
}

function photoReportsFor(uid) { return photoReports.filter((r) => r.target === uid); }
function reportedPhotoIds() { return [...new Set(photoReports.map((r) => r.target))].filter(canModerate); }
/* What waits for a check and this member may decide (null while loading). */
const queueOf = (list) => list && list.filter((x) => canModerate(x.uid));
async function loadPhotoPeople() {
  const missing = [...new Set(reportedPhotoIds().concat(reportedAboutIds()))].filter((uid) => !(uid in photoPeople));
  if (!missing.length) return;
  await Promise.all(missing.map(async (uid) => {
    try {
      const snap = await F.getDoc(F.doc(db, "users", uid));
      photoPeople[uid] = snap.exists() ? snap.data() : null;
    } catch (e) { photoPeople[uid] = null; }
  }));
  changed();
}
function dismissPhotoReports(uid) {
  const batch = F.writeBatch(db);
  photoReportsFor(uid).forEach((r) => batch.delete(F.doc(db, "photoReports", r.id)));
  return batch.commit().then(() => { delete photoPeople[uid]; loadPhotoPeople(); refresh(); });
}
/* Reports on "about me" and the team's decision: cleared, with the text kept in the team's log. */
function aboutReportsFor(uid) { return aboutReports.filter((r) => r.target === uid); }
function reportedAboutIds() { return [...new Set(aboutReports.map((r) => r.target))].filter(canModerate); }
function dismissAboutReports(uid, batch) {
  batch = batch || F.writeBatch(db);
  aboutReportsFor(uid).forEach((r) => batch.delete(F.doc(db, "aboutReports", r.id)));
  return batch.commit().then(() => { delete photoPeople[uid]; loadPhotoPeople(); refresh(); });
}
async function clearAbout(uid) {
  const ref = F.doc(db, "users", uid), snap = await F.getDoc(ref);
  const u = snap.exists() ? snap.data() : {}, batch = F.writeBatch(db);
  if (u.about) batch.update(ref, { about: F.deleteField(), aboutOff: logTeam(batch, "about", uid, { uid, name: u.name, note: u.about }) });
  await dismissAboutReports(uid, batch);
  document.dispatchEvent(new CustomEvent("jojo:photo", { detail: uid }));
}
function aboutReportHTML(uid) {
  const list = aboutReportsFor(uid), u = photoPeople[uid];
  const still = !!u && !!u.about && list.some((r) => r.text === u.about); // it may have been rewritten since
  const reasons = ABOUT_REASONS.filter((r) => list.some((x) => x.reason === r))
    .map((r) => { const n = list.filter((x) => x.reason === r).length; return t("c.reason." + r) + (n > 1 ? " ×" + n : ""); }).join(", ");
  const notes = list.filter((x) => x.note).map((x) => "<li>«" + esc(x.note) + "»</li>").join("");
  return '<li class="report-item"><p class="report-where"><span class="report-kind">' + esc(t("bio.kind")) + "</span> " +
    esc(u === undefined ? "…" : !u ? t("profile.missing") : u.name) + " · <b>" + esc(plural("c.flags", list.length)) + "</b></p>" +
    (u === undefined ? "" : '<p class="report-text">' + esc(still ? u.about : t("bio.changed")) + "</p>") +
    '<p class="report-why">' + esc(reasons) + "</p>" + (notes ? '<ul class="report-notes">' + notes + "</ul>" : "") +
    '<p class="report-actions">' + (still ? '<button class="btn btn-danger btn-sm" type="button" data-act="aboutClear" data-id="' + esc(uid) + '">' + esc(t("bio.clear")) + "</button>" : "") +
    (u ? '<a class="btn btn-quiet btn-sm" href="' + profileHref(uid) + '">' + esc(t("auth.reportsOpen")) + "</a>" : "") +
    '<button class="btn btn-quiet btn-sm" type="button" data-act="dismissAbout" data-id="' + esc(uid) + '">' + esc(t("c.dismiss")) + "</button></p></li>";
}
function photoReportHTML(uid) {
  const list = photoReportsFor(uid), u = photoPeople[uid];
  // the reader may have changed the photo since
  const still = !!u && u.avatar === "photo" && list.some((r) => r.photo === u.photoURL);
  const reasons = PHOTO_REASONS.filter((r) => list.some((x) => x.reason === r))
    .map((r) => { const n = list.filter((x) => x.reason === r).length; return t("photo.why." + r) + (n > 1 ? " ×" + n : ""); }).join(", ");
  const notes = list.filter((x) => x.note).map((x) => '<li>«' + esc(x.note) + "»</li>").join("");
  return '<li class="report-item photo-item">' + (still ? avatarHTML(Object.assign({ uid }, u)).replace('class="avatar', 'class="avatar photo-big') : "") +
    '<div class="photo-side"><p class="report-where"><span class="report-kind">' + esc(t("photo.kind")) + "</span> " +
    esc(u === undefined ? "…" : !u ? t("profile.missing") : u.name) + ' · <b>' + esc(plural("c.flags", list.length)) + "</b></p>" +
    (u !== undefined && !still ? '<p class="report-text">' + esc(t("photo.changed")) + "</p>" : "") +
    '<p class="report-why">' + esc(reasons) + "</p>" + (notes ? '<ul class="report-notes">' + notes + "</ul>" : "") +
    '<p class="report-actions">' + (still ? '<button class="btn btn-danger btn-sm" type="button" data-act="photoDown" data-id="' + esc(uid) + '">' + esc(t("photo.takeDown")) + "</button>" : "") +
    (u ? '<a class="btn btn-quiet btn-sm" href="' + profileHref(uid) + '">' + esc(t("auth.reportsOpen")) + "</a>" : "") +
    '<button class="btn btn-quiet btn-sm" type="button" data-act="dismissPhoto" data-id="' + esc(uid) + '">' + esc(t("c.dismiss")) + "</button></p></div></li>";
}

/* Every open report, stories first: in the moderator's profile and on add.html#reports. */
function reportsListHTML() {
  const ids = reportedIds();
  const tales = reportedTaleIds();
  const dms = dmFlaggedIds().sort((a, b) => dmRank(dmFlags.filter((f) => f.msg === a)) - dmRank(dmFlags.filter((f) => f.msg === b)));
  const faces = reportedPhotoIds(), abouts = reportedAboutIds();
  if (!ids.length && !tales.length && !dms.length && !faces.length && !abouts.length) return '<p class="modal-lede">' + esc(t("auth.reportsNone")) + "</p>";
  return '<ul class="report-list">' + dms.map(dmFlagHTML).join("") + faces.map(photoReportHTML).join("") + abouts.map(aboutReportHTML).join("") + tales.map(taleReportHTML).join("") + ids.map((id) => {
    const list = reportsFor(id);
    const c = reportedComments[id];
    const link = threadLink(list[0].thread);
    const reasons = REASONS.filter((r) => list.some((x) => x.reason === r))
      .map((r) => { const n = list.filter((x) => x.reason === r).length; return t("c.reason." + r) + (n > 1 ? " ×" + n : ""); }).join(", ");
    const notes = list.filter((x) => x.note).map((x) => '<li>«' + esc(x.note) + "»</li>").join("");
    const excerpt = c === undefined ? "…" : !c || c.deleted ? t("c.commentGone") : c.hidden ? t("c.hidden") : (c.name + ": " + c.text).slice(0, 140);
    return '<li class="report-item"><p class="report-where"><span class="report-kind">' + esc(t("auth.kindComment")) + "</span> " + esc(link.title) + ' · <b>' + esc(plural("c.flags", list.length)) + "</b></p>" +
      '<p class="report-text">' + esc(excerpt) + "</p>" +
      '<p class="report-why">' + esc(reasons) + "</p>" + (notes ? '<ul class="report-notes">' + notes + "</ul>" : "") +
      '<p class="report-actions"><a class="btn btn-quiet btn-sm" href="' + link.href + '" data-focus="' + esc(id) + '">' + esc(t("auth.reportsOpen")) + "</a>" +
      '<button class="btn btn-quiet btn-sm" type="button" data-act="dismiss" data-id="' + esc(id) + '">' + esc(t("c.dismiss")) + "</button></p></li>";
  }).join("") + "</ul>";
}

function reportsHTML() {
  return '<section class="reports" aria-labelledby="reports-title"><h3 id="reports-title">' + esc(t("auth.reportsTitle")) + "</h3>" +
    reportsListHTML() + "</section>";
}

/* add.html: the same list in its own section, for moderators. */
function renderReportsPage() {
  const box = document.querySelector("[data-reports]");
  if (!box) return;
  const section = box.closest("section");
  section.hidden = !me.admin;
  box.innerHTML = me.admin ? reportsListHTML() : "";
}

/* ---------- The bell: replies to the reader ---------- */

/* A comment names whom it notifies in "to" (firestore.rules checks it): the author of the
   comment it answers, of the topic or of the reader's story it is under. The bell lists the
   latest of them; until when they were read is kept in seen/{uid}.replies (ms). */
const REPLIES_SHOWN = 30;
let replies = null;          // the latest comments to the reader, newest first
let bellSince = 0;           // what counted as read when the bell was opened (the new ones stay marked)
const topicTitles = {};      // topic id → title, for the links

function repliesSeen() { const s = readSeen(); return s && Number(s.replies) || 0; }
function liveReply(c) { return !c.deleted && !c.hidden && typeof c.text === "string" && me.user && c.uid !== me.user.uid; }
function unreadReplies() {
  if (!replies || !seenLoaded) return [];
  const since = repliesSeen();
  return replies.filter((c) => liveReply(c) && millis(c.createdAt) > since).concat(followedNews().filter((x) => x.published > since));
}

/* ---------- Bookmarks (shelf/{uid}) ---------- */
async function loadShelf(uid, gen) {
  if (!site.shelf) return;
  let server = [];
  try {
    const snap = await F.getDoc(F.doc(db, "shelf", uid));
    if (snap.exists() && Array.isArray(snap.data().items)) server = snap.data().items;
  } catch (e) { console.warn("[community] shelf", e); }
  if (gen !== generation) return;
  const both = site.shelf.merge(server);
  const save = (items) => F.setDoc(F.doc(db, "shelf", uid), { items }).catch((e) => console.warn("[community] shelf", e));
  if (JSON.stringify(both) !== JSON.stringify(server)) save(both);
  site.shelf.setSaver(save);
}

/* ---------- Following authors (follows/{uid}): their new stories ring the bell ---------- */
let follows = null;          // { authorUid: followed at (ms) } of the signed-in reader
let followCatalog = null;    // catalog entries read for the bell on pages that show no stories
const FOLLOW_DAYS = 30;      // a followed author's story counts as news for this long

function storyList() {
  if (catalog.exists) return catalog.items;
  if (talesFallback && talesFallback.list) return talesFallback.list;
  return followCatalog || [];
}
async function loadFollowCatalog() {
  if (followCatalog || document.querySelector(TALE_PAGES)) return;
  followCatalog = [];
  try {
    const snap = await F.getDoc(catalogRef());
    const items = snap.exists() ? snap.data().items || {} : {};
    followCatalog = Object.keys(items).filter((id) => ID_RE.test(id)).map((id) => taleRow(id, items[id]));
  } catch (e) { console.warn("[community] catalog for the bell", e); }
  changed();
}
function followedNews() {
  if (!follows || !me.user) return [];
  const from = Date.now() - FOLLOW_DAYS * 864e5;
  return storyList().filter((x) => follows[x.uid] && x.uid !== me.user.uid && x.published > from && x.published > Number(follows[x.uid]))
    .map((x) => ({ kind: "story", id: x.id, uid: x.uid, name: x.authorName, title: x.title, lang: x.lang, published: x.published }));
}
function followHTML(uid) {
  if (!me.known || !UID_RE.test(uid || "") || (me.user && me.user.uid === uid)) return "";
  // signed in, but the follow list is still loading: a button now would do nothing when pressed
  if (me.user && follows === null) return "";
  const on = !!(follows && follows[uid]);
  return '<button class="btn btn-quiet btn-sm follow-btn' + (on ? " is-on" : "") + '" type="button" data-follow="' + esc(uid) + '" aria-pressed="' + on + '">' +
    esc(t(on ? "follow.on" : "follow.off")) + "</button>";
}
function renderFollowSlots() {
  document.querySelectorAll("[data-follow-slot]").forEach((slot) => { slot.innerHTML = followHTML(slot.getAttribute("data-follow-slot")); });
}
async function toggleFollow(btn) {
  const uid = btn.getAttribute("data-follow");
  if (!me.user) { dialog.open("signin"); return; }
  if (follows === null) return;
  const next = Object.assign({}, follows);
  const on = !next[uid];
  if (on) next[uid] = Date.now(); else delete next[uid];
  btn.disabled = true;
  try {
    await F.setDoc(F.doc(db, "follows", me.user.uid), { authors: next });
    follows = next;
    toast(t(on ? "follow.added" : "follow.removed"));
    renderFollowSlots();
    changed();
  } catch (e) {
    toast(errorText(e));
  } finally {
    btn.disabled = false;
  }
}
document.addEventListener("jojo:data", renderFollowSlots);
document.addEventListener("jojo:follow-slots", renderFollowSlots);

function watchReplies(uid) {
  const base = F.query(F.collection(db, "comments"), F.where("to", "==", uid));
  let stop = null, whole = false, alive = true;
  const listen = () => {
    const q = whole ? base : F.query(base, F.orderBy("createdAt", "desc"), F.limit(REPLIES_SHOWN));
    stop = watch(q, (snap) => {
      if (!alive) return;
      replies = snap.docs.filter((d) => ID_RE.test(d.id)).map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })))
        .sort((a, b) => millis(b.createdAt) - millis(a.createdAt)).slice(0, REPLIES_SHOWN);
      loadTopicTitles();
      toastReplies();
      changed();
    }, (e) => {
      if (!whole && e && e.code === "failed-precondition") { // no index (to, createdAt) yet
        whole = true;
        if (stop) stop();
        listen();
        return;
      }
      console.warn("[community] replies", e);
    });
  };
  listen();
  return () => { alive = false; if (stop) stop(); };
}

async function loadTopicTitles() {
  const ids = [...new Set((replies || []).map((c) => (/^topic-([A-Za-z0-9]{20})$/.exec(c.thread) || [])[1]).filter((id) => id && !(id in topicTitles)))];
  if (!ids.length) return;
  await Promise.all(ids.map(async (id) => {
    topicTitles[id] = "";
    try {
      const snap = await F.getDoc(F.doc(db, "topics", id));
      if (snap.exists() && !snap.data().deleted) topicTitles[id] = snap.data().title || "";
    } catch (e) { /* the generic name stays */ }
  }));
  dialog.refresh();
}

/* One message per reply and browser session. */
function toastReplies() {
  const fresh = unreadReplies();
  if (!fresh.length) return;
  let told = [];
  try { told = JSON.parse(sessionStorage.getItem("jojo-replies-told") || "[]"); } catch (e) { /* storage off */ }
  const untold = fresh.filter((c) => told.indexOf(c.id) < 0);
  if (!untold.length) return;
  try { sessionStorage.setItem("jojo-replies-told", JSON.stringify(told.concat(untold.map((c) => c.id)).slice(-200))); } catch (e) { /* storage off */ }
  toast(untold.length > 1 ? t("bell.toastMany", { n: untold.length }) : t("bell.toastOne", { name: untold[0].name || t("topic.someone") }));
}

function markRepliesSeen() {
  if (!me.user || !seenLoaded || !replies) return;
  const seen = readSeen() || { rejected: [], tales: {} };
  const newest = replies.reduce((m, c) => Math.max(m, millis(c.createdAt)), followedNews().reduce((m, x) => Math.max(m, x.published), 0));
  seen.replies = Math.max(Number(seen.replies) || 0, Math.min(Date.now(), newest || Date.now()));
  writeSeen(seen);
}

function bellHTML() {
  if (replies === null) return '<p class="modal-lede">' + esc(t("c.loading")) + "</p>";
  const list = replies.filter(liveReply).map((c) => Object.assign({ at: millis(c.createdAt) }, c))
    .concat(followedNews().map((x) => Object.assign({ at: x.published }, x)))
    .sort((a, b) => b.at - a.at).slice(0, REPLIES_SHOWN);
  if (!list.length) return '<p class="modal-lede">' + esc(t("bell.empty")) + "</p>";
  return '<ul class="bell-list">' + list.map((c) => {
    if (c.kind === "story") {
      return '<li class="bell-item' + (c.at > bellSince ? " is-new" : "") + '">' + avatarHTML({ uid: c.uid }) +
        '<div><p class="bell-head"><b>' + esc(c.name || t("topic.someone")) + "</b> · " + esc(t("bell.newStory")) + "</p>" +
        '<p class="bell-where"><a href="tale-' + esc(c.id) + '.html" lang="' + esc(c.lang || "ru") + '">' + esc(c.title) + "</a> · " + esc(relTime(c.at)) + "</p></div></li>";
    }
    const link = threadLink(c.thread);
    const kind = c.parent ? "bell.reply" : /^topic-/.test(c.thread) ? "bell.inTopic" : "bell.onStory";
    const text = String(c.text).replace(/\s+/g, " ");
    return '<li class="bell-item' + (millis(c.createdAt) > bellSince ? " is-new" : "") + '">' + avatarHTML(c) +
      '<div><p class="bell-head"><b>' + esc(c.name || t("topic.someone")) + "</b> · " + esc(t(kind)) + "</p>" +
      '<p class="bell-text">' + esc(text.length > 160 ? text.slice(0, 157) + "…" : text) + "</p>" +
      '<p class="bell-where"><a href="' + link.href + '" data-focus="' + esc(c.id) + '">' + esc(link.title) + "</a> · " + esc(relTime(millis(c.createdAt))) + "</p></div></li>";
  }).join("") + "</ul>";
}

const BELL = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>';

const MAIL = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/></svg>';

/* ---------- Private messages: the header's count and the team's flags ---------- */

const DM_POLL_MS = 60000;
/* A pop-up for a message that came since the last one told about (kept in this browser),
   on every page but messages.html, which shows it by itself. */
function toastMessages() {
  if (!me.user || !dmChats || document.querySelector("[data-dm]")) return;
  const key = "jojo-dm-told-" + me.user.uid;
  let told = 0;
  try { told = Number(localStorage.getItem(key) || 0); } catch (e) { /* storage off */ }
  const fresh = dmChats.filter((c) => c.lastFrom !== me.user.uid && millis(c.lastAt) > Math.max(told, millis((c.read || {})[me.user.uid])));
  if (!fresh.length) return;
  try { localStorage.setItem(key, String(Math.max(...fresh.map((c) => millis(c.lastAt))))); } catch (e) { /* storage off */ }
  if (fresh.length > 1) { toast(t("dm.toastMany", { n: fresh.length })); return; }
  const from = fresh[0].lastFrom;
  if (!UID_RE.test(from || "")) return;
  F.getDoc(F.doc(db, "users", from)).then((snap) => {
    toast(t("dm.toastOne", { name: snap.exists() ? snap.data().name : t("topic.someone") }));
  }, () => toast(t("dm.toastMany", { n: 1 })));
}

/* Conversations with a message from the other reader after the time this one last read it. */
function dmUnread() {
  if (!me.user || !dmChats) return 0;
  return dmChats.filter((c) => c.lastFrom !== me.user.uid && millis(c.lastAt) > millis((c.read || {})[me.user.uid])).length;
}
// The automatic check finds the worst first: these go to the top of the team's list.
const DM_ORDER = ["threat", "selfharm", "sexual", "swear", "insult", "personal", "spam"];
/* A flagged conversation of the team itself goes to someone above both of its readers. */
function dmJudge(chat) { return String(chat).split("_").every(canModerate); }
function dmFlaggedIds() { return [...new Set(dmFlags.filter((f) => dmJudge(f.chat)).map((f) => f.msg))]; }
const dmNames = {}; // uid → name, for the flags (the team reads profiles)
function loadDmNames() {
  dmFlags.forEach((f) => [f.uid, f.to].forEach((uid) => {
    if (!UID_RE.test(uid || "") || uid in dmNames) return;
    dmNames[uid] = "…";
    F.getDoc(F.doc(db, "users", uid)).then((s) => { dmNames[uid] = s.exists() ? s.data().name : t("dm.gone"); changed(); }, () => {});
  }));
}
function dmRank(list) {
  const cats = new Set(list.flatMap((f) => f.cats || []));
  const i = DM_ORDER.findIndex((k) => cats.has(k));
  return i < 0 ? DM_ORDER.length : i;
}
function dmFlagHTML(msgId) {
  const list = dmFlags.filter((f) => f.msg === msgId);
  const f = list[0];
  const cats = DM_ORDER.filter((k) => list.some((x) => (x.cats || []).indexOf(k) >= 0));
  const how = list.map((x) => x.source === "report"
    ? t("dm.byReport") + (x.reason ? ": " + reasonText(x.reason) : "")
    : t(x.by === x.uid ? "dm.bySender" : "dm.byReader"));
  const text = String(f.text || "").replace(/\s+/g, " ") || "🎤 " + t("voice.message"); // only a voice message has no text
  return '<li class="report-item report-dm' + (cats[0] === "threat" || cats[0] === "selfharm" ? " is-urgent" : "") + '"><p class="report-where"><span class="report-kind">' + esc(t("dm.kind")) + "</span> " +
    esc(t("dm.fromTo", { from: dmNames[f.uid] || "…", to: dmNames[f.to] || "…" })) + " · " + esc(relTime(millis(f.at))) + "</p>" +
    '<p class="report-text">' + esc(text.length > 200 ? text.slice(0, 197) + "…" : text) + "</p>" +
    '<p class="report-why">' + cats.map((k) => '<span class="dm-cat dm-cat-' + esc(k) + '">' + esc(t("dm.cat." + k)) + "</span>").join("") +
    " " + esc([...new Set(how)].join("; ")) + "</p>" +
    (cats.indexOf("selfharm") >= 0 ? '<p class="report-notes">' + esc(t("dm.selfharmHint")) + "</p>" : "") +
    '<p class="report-actions"><a class="btn btn-quiet btn-sm" href="messages.html#case-' + esc(f.chat) + '">' + esc(t("dm.openCase")) + "</a>" +
    '<button class="btn btn-quiet btn-sm" type="button" data-act="dmFine" data-chat="' + esc(f.chat) + '" data-id="' + esc(msgId) + '">' + esc(t("dm.fine")) + "</button></p></li>";
}
function reasonText(r) {
  const m = /^([a-z]+)(?::\s?(.*))?$/.exec(String(r));
  if (!m) return String(r);
  return t("dm.reason." + m[1]) + (m[2] ? " — «" + m[2] + "»" : "");
}
/* The team is done with one flagged message: its flags go, and the case with the last of them. */
function dmDismiss(chatId, msgId, batch, msgGone) {
  batch = batch || F.writeBatch(db);
  dmFlags.filter((f) => f.msg === msgId).forEach((f) => batch.delete(F.doc(db, "dmFlags", f.id)));
  if (!dmFlags.some((f) => f.chat === chatId && f.msg !== msgId)) batch.delete(F.doc(db, "dmCases", chatId));
  if (!msgGone) batch.update(F.doc(db, "dms", chatId, "msgs", msgId), { cleared: true });
  return batch.commit();
}
function dmCloseCase(chatId) {
  const batch = F.writeBatch(db);
  dmFlags.filter((f) => f.chat === chatId).forEach((f) => batch.delete(F.doc(db, "dmFlags", f.id)));
  batch.delete(F.doc(db, "dmCases", chatId));
  return batch.commit();
}

/* ---------- Header: sign-in button or avatar ---------- */

function renderAccount() {
  const slot = document.querySelector("[data-account]");
  if (!slot) return;
  if (!me.known) { slot.innerHTML = ""; return; }
  if (!me.user) {
    slot.innerHTML = '<button class="btn btn-quiet account-signin" type="button" data-act="signin">' + esc(t("auth.signin")) + "</button>";
    return;
  }
  const name = (me.profile && me.profile.name) || "";
  const flagged = me.admin ? reportedIds().length + reportedTaleIds().length + reportedPhotoIds().length + reportedAboutIds().length + dmFlaggedIds().length : 0;
  const waiting = (queueOf(pendingSubs) || []).length;
  const faces = (queueOf(pendingPhotos) || []).length;
  const spoken = (queueOf(pendingVoices) || []).length;
  const open = flagged + waiting + faces + spoken + news.length;
  const label = t("auth.profileOf", { name }) + (flagged ? ", " + t("auth.reportsBadge", { n: flagged }) : "") +
    (waiting ? ", " + t("auth.queueBadge", { n: waiting }) : "") + (faces ? ", " + t("photo.badge", { n: faces }) : "") + (spoken ? ", " + t("voice.badge", { n: spoken }) : "") + (news.length ? ", " + t("news.badge", { n: news.length }) : "");
  const unread = unreadReplies().length;
  const bell = '<button class="icon-btn bell-btn" type="button" data-act="bell" aria-label="' +
    esc(t("bell.title") + (unread ? ", " + t("bell.unread", { n: unread }) : "")) + '" title="' + esc(t("bell.title")) + '">' + BELL +
    (unread ? '<span class="bell-badge" aria-hidden="true">' + (unread > 99 ? "99+" : unread) + "</span>" : "") + "</button>";
  const dmNew = dmUnread();
  const mail = '<a class="icon-btn dm-btn" href="messages.html" aria-label="' +
    esc(t("dm.title") + (dmNew ? ", " + t("bell.unread", { n: dmNew }) : "")) + '" title="' + esc(t("dm.title")) + '">' + MAIL +
    (dmNew ? '<span class="bell-badge" aria-hidden="true">' + (dmNew > 99 ? "99+" : dmNew) + "</span>" : "") + "</a>";
  slot.innerHTML = mail + bell + '<button class="account-btn" type="button" data-act="profile" aria-label="' + esc(label) +
    '" title="' + esc(name) + '">' + avatarHTML(Object.assign({ uid: me.user.uid }, me.profile)) +
    (open ? '<span class="account-badge" aria-hidden="true">' + (open > 99 ? "99+" : open) + "</span>"
      : me.verified ? "" : '<span class="account-dot" aria-hidden="true"></span>') + "</button>";
}

/* ---------- Dialog: sign in, sign up, reset, verify, profile, delete ---------- */

const GOOGLE_G = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"/></svg>';
const CLOSE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function field(name, type, labelKey, opts) {
  opts = opts || {};
  const id = "f-" + name;
  return '<div class="field"><label for="' + id + '">' + esc(t(labelKey)) + "</label>" +
    '<input id="' + id + '" name="' + name + '" type="' + type + '"' + (opts.auto ? ' autocomplete="' + opts.auto + '"' : "") +
    (opts.max ? ' maxlength="' + opts.max + '"' : "") + (opts.value != null ? ' value="' + esc(opts.value) + '"' : "") +
    (opts.hint ? ' aria-describedby="' + id + '-hint"' : "") + (type === "email" ? ' dir="ltr" spellcheck="false"' : "") + ">" +
    (opts.hint ? '<p class="field-hint" id="' + id + '-hint">' + esc(t(opts.hint)) + "</p>" : "") + "</div>";
}

const status = '<p class="form-error" role="alert" data-error></p><p class="form-note" role="status" data-note></p>';
function googleButton(key) {
  return '<button class="btn btn-quiet btn-google" type="button" data-act="google">' + GOOGLE_G + esc(t(key)) + "</button>" +
    '<p class="or"><span>' + esc(t("auth.or")) + "</span></p>";
}
function go(view, key) {
  return '<button class="link-btn" type="button" data-go="' + view + '">' + esc(t(key)) + "</button>";
}

const VIEWS = {
  signin: () =>
    '<h2 id="modal-title">' + esc(t("auth.signinTitle")) + "</h2>" +
    '<p class="modal-lede">' + esc(t("auth.signinLede")) + "</p>" +
    googleButton("auth.google") +
    '<form data-form="signin" novalidate>' +
    field("email", "email", "auth.email", { auto: "email" }) +
    field("password", "password", "auth.password", { auto: "current-password" }) +
    '<p class="field-extra">' + go("reset", "auth.forgot") + "</p>" +
    status + '<button class="btn btn-primary btn-block" type="submit">' + esc(t("auth.signinBtn")) + "</button></form>" +
    '<p class="modal-switch">' + esc(t("auth.noAccount")) + " " + go("signup", "auth.signupLink") + "</p>",

  signup: () =>
    '<h2 id="modal-title">' + esc(t("auth.signupTitle")) + "</h2>" +
    '<p class="modal-lede">' + esc(t("auth.signupLede")) + "</p>" +
    googleButton("auth.googleSignup") +
    '<form data-form="signup" novalidate>' +
    field("name", "text", "auth.name", { auto: "nickname", max: 40, hint: "auth.nameHint" }) +
    field("email", "email", "auth.email", { auto: "email" }) +
    field("password", "password", "auth.password", { auto: "new-password", hint: "auth.passwordHint" }) +
    '<label class="check"><input type="checkbox" name="agree"> <span>' +
    esc(t("auth.agree")).replace("{rules}", '<a href="rules.html" target="_blank">' + esc(t("auth.rulesLink")) + "</a>")
      .replace("{privacy}", '<a href="privacy.html" target="_blank">' + esc(t("auth.privacyLink")) + "</a>") + "</span></label>" +
    status + '<button class="btn btn-primary btn-block" type="submit">' + esc(t("auth.signupBtn")) + "</button></form>" +
    '<p class="modal-switch">' + esc(t("auth.haveAccount")) + " " + go("signin", "auth.signinLink") + "</p>",

  reset: () =>
    '<h2 id="modal-title">' + esc(t("auth.resetTitle")) + "</h2>" +
    '<p class="modal-lede">' + esc(t("auth.resetLede")) + "</p>" +
    '<form data-form="reset" novalidate>' + field("email", "email", "auth.email", { auto: "email" }) +
    status + '<button class="btn btn-primary btn-block" type="submit">' + esc(t("auth.resetBtn")) + "</button></form>" +
    '<p class="modal-switch">' + go("signin", "auth.backToSignin") + "</p>",

  verify: () => !me.user ? VIEWS.signin() :
    '<h2 id="modal-title">' + esc(t("auth.verifyTitle")) + "</h2>" +
    '<p class="modal-lede">' + esc(t("auth.verifyLede")) + '</p><p class="modal-email" dir="ltr">' + esc(me.user.email) + "</p>" +
    '<p class="modal-lede">' + esc(t("auth.verifyHelp")) + "</p>" +
    '<form data-form="verify" novalidate>' + status +
    '<button class="btn btn-primary btn-block" type="submit">' + esc(t("auth.verifyDone")) + "</button>" +
    '<button class="btn btn-quiet btn-block" type="button" data-act="resend">' + esc(t("auth.verifyResend")) + "</button></form>" +
    '<p class="modal-switch">' + esc(t("auth.wrongEmail")) + ' <button class="link-btn" type="button" data-act="signout">' + esc(t("auth.signout")) + "</button></p>",

  profile: () => {
    if (!me.user) return VIEWS.signin();
    const p = me.profile || {};
    const photo = googlePhoto(me.user);
    const own = me.photo && me.photo.shown ? ownPhoto(me.user.uid, me.photo.shown) : null;
    // "own" and "photo" are both the avatar "photo" in the database, with different addresses
    const options = (own ? ["own"] : []).concat(photo ? ["photo"] : [], FACES.map((f) => "face-" + f), SIGILS.map((s, i) => "sigil-" + i));
    const chosen = dialog.draft.avatar || (p.avatar === "photo" && isOwnPhoto(p.photoURL) ? "own" : p.avatar) || "sigil-0";
    const says = (a) => a === "own" ? t("photo.title") : a === "photo" ? t("auth.avatarPhoto")
      : a.indexOf("face-") === 0 ? t("avatar." + a.slice(5)) : t("auth.avatarN", { n: +a.slice(6) + 1 });
    return '<h2 id="modal-title">' + esc(t("auth.profileTitle")) + "</h2>" +
      (nameClash ? '<p class="modal-lede name-clash" role="note">' + esc(t("auth.nameClash", { name: p.name || "" })) + "</p>" : "") +
      (p.nameOff ? '<p class="modal-lede name-clash" role="note">' + esc(t("auth.nameOff", { name: p.name || "" })) + "</p>" : "") +
      '<form data-form="profile" novalidate>' +
      field("name", "text", "auth.name", { auto: "nickname", max: 40, value: dialog.draft.name != null ? dialog.draft.name : p.name || "", hint: "auth.nameHint" }) +
      (me.verified ? '<div class="field"><label for="f-about">' + esc(t("bio.label")) + "</label>" +
        '<textarea id="f-about" name="about" rows="3" maxlength="' + ABOUT_MAX + '" dir="auto" aria-describedby="f-about-hint">' + esc(dialog.draft.about != null ? dialog.draft.about : p.about || "") + "</textarea>" +
        '<p class="field-hint" id="f-about-hint">' + esc((p.aboutOff ? t("bio.off") + " " : "") + t("bio.hint", { n: ABOUT_MAX })) + "</p></div>" : "") +
      '<fieldset class="avatars"><legend>' + esc(t("auth.avatar")) + "</legend>" +
      options.map((a) => '<label class="avatar-pick"><input type="radio" name="avatar" value="' + a + '"' + (a === chosen ? " checked" : "") + ">" +
        '<span class="visually-hidden">' + esc(says(a)) + "</span>" +
        avatarHTML({ avatar: a === "own" ? "photo" : a, photoURL: a === "own" ? own : photo, uid: me.user.uid }) + "</label>").join("") +
      "</fieldset>" + ownPhotoHTML() +
      '<div class="field"><span class="label">' + esc(t("auth.email")) + '</span><p class="modal-email" dir="ltr">' + esc(me.user.email) +
      (me.verified ? "" : ' <span class="badge">' + esc(t("auth.unverified")) + "</span>") + "</p>" +
      (me.verified ? "" : go("verify", "auth.verifyOpen")) + "</div>" +
      status + '<button class="btn btn-primary btn-block" type="submit">' + esc(t("auth.save")) + "</button></form>" +
      newsHTML() +
      '<p class="profile-links"><a class="btn btn-quiet btn-sm" href="' + profileHref(me.user.uid) + '">' + esc(t("auth.myPage")) + "</a>" +
      '<a class="btn btn-quiet btn-sm" href="write.html">' + esc(t("map.write")) + "</a>" +
      '<a class="btn btn-quiet btn-sm" href="add.html#mine">' + esc(t("auth.myStories")) + "</a>" +
      (me.admin ? '<a class="btn btn-quiet btn-sm" href="add.html#users">' + esc(t("auth.usersLink")) + "</a>" : "") +
      (me.admin ? '<a class="btn btn-quiet btn-sm" href="add.html#queue">' + esc(t("auth.queueLink", { n: (queueOf(pendingSubs) || []).length })) + "</a>" +
        (PHOTOS || (queueOf(pendingPhotos) || []).length ? '<a class="btn btn-quiet btn-sm" href="add.html#photos">' + esc(t("photo.queueLink", { n: (queueOf(pendingPhotos) || []).length })) + "</a>" : "") +
        (VOICE ? '<a class="btn btn-quiet btn-sm" href="add.html#voices">' + esc(t("voice.queueLink", { n: (queueOf(pendingVoices) || []).length })) + "</a>" : "") +
        '<a class="btn btn-quiet btn-sm" href="add.html#reports">' + esc(t("auth.reportsLink", { n: reportedIds().length + reportedTaleIds().length + reportedPhotoIds().length + reportedAboutIds().length })) + "</a>" : "") + "</p>" +
      (me.admin ? reportsHTML() : "") +
      '<div class="modal-foot"><button class="btn btn-quiet" type="button" data-act="signout">' + esc(t("auth.signout")) + "</button>" +
      go("delete", "auth.deleteLink") + "</div>";
  },

  taleReport: () => !me.user ? VIEWS.signin() :
    '<h2 id="modal-title">' + esc(t("tale.reportTitle")) + "</h2>" +
    '<p class="modal-lede">' + esc(t("tale.reportLede")) + "</p>" +
    '<form data-form="taleReport" novalidate><fieldset class="report-reasons"><legend class="visually-hidden">' + esc(t("tale.reportTitle")) + "</legend>" +
    TALE_REASONS.map((r) => '<label class="check"><input type="radio" name="reason" value="' + r + '"' + (dialog.draft.reason === r ? " checked" : "") + "> <span>" +
      esc(t("tale.reason." + r)) + "</span></label>").join("") + "</fieldset>" +
    field("note", "text", "c.reportNote", { max: 300 }) +
    status + '<button class="btn btn-primary btn-block" type="submit">' + esc(t("c.reportSend")) + "</button>" +
    '<button class="btn btn-quiet btn-block" type="button" data-act="close">' + esc(t("auth.cancel")) + "</button></form>",

  taleReturn: () => !me.user ? VIEWS.signin() :
    '<h2 id="modal-title">' + esc(t("tale.returnTitle")) + "</h2>" +
    '<p class="modal-lede">' + esc(t("tale.returnLede")) + "</p>" +
    '<form data-form="taleReturn" novalidate><div class="field"><label for="f-why">' + esc(t("add.qReason")) + "</label>" +
    '<textarea id="f-why" name="why" rows="3" maxlength="500">' + esc(dialog.draft.why || "") + "</textarea></div>" +
    status + '<button class="btn btn-danger btn-block" type="submit">' + esc(t("tale.return")) + "</button>" +
    '<button class="btn btn-quiet btn-block" type="button" data-act="close">' + esc(t("auth.cancel")) + "</button></form>",

  photoReport: () => photoReasonView("photoReport", "photo.reportTitle", "photo.reportLede",
    field("note", "text", "c.reportNote", { max: 300 }), '<button class="btn btn-primary btn-block" type="submit">' + esc(t("c.reportSend")) + "</button>"),
  photoDown: () => photoReasonView("photoDown", "photo.downTitle", "photo.downLede",
    "", '<button class="btn btn-danger btn-block" type="submit">' + esc(t("photo.takeDown")) + "</button>"),
  aboutReport: () => photoReasonView("aboutReport", "bio.reportTitle", "bio.reportLede",
    field("note", "text", "c.reportNote", { max: 300 }), '<button class="btn btn-primary btn-block" type="submit">' + esc(t("c.reportSend")) + "</button>", ABOUT_REASONS, "c.reason."),

  bell: () => !me.user ? VIEWS.signin() :
    '<h2 id="modal-title">' + esc(t("bell.title")) + "</h2>" +
    '<p class="modal-lede">' + esc(t("bell.lede")) + "</p>" + bellHTML(),

  delete: () => !me.user ? VIEWS.signin() :
    '<h2 id="modal-title">' + esc(t("auth.deleteTitle")) + "</h2>" +
    '<p class="modal-lede">' + esc(t("auth.deleteLede")) + "</p>" +
    '<form data-form="delete" novalidate>' +
    (hasPassword(me.user) ? field("password", "password", "auth.deletePassword", { auto: "current-password" }) :
      '<p class="modal-lede">' + esc(t("auth.deleteGoogle")) + "</p>") +
    status + '<button class="btn btn-danger btn-block" type="submit">' + esc(t("auth.deleteBtn")) + "</button>" +
    '<button class="btn btn-quiet btn-block" type="button" data-go="profile">' + esc(t("auth.cancel")) + "</button></form>"
};

/* One reason to pick: a reader's report on a photo or an "about me", or a moderator taking it down. */
function photoReasonView(kind, title, lede, extra, button, reasons, names) {
  return !me.user ? VIEWS.signin() :
    '<h2 id="modal-title">' + esc(t(title)) + "</h2>" +
    '<p class="modal-lede">' + esc(t(lede)) + "</p>" +
    '<form data-form="' + kind + '" novalidate><fieldset class="report-reasons"><legend class="visually-hidden">' + esc(t(title)) + "</legend>" +
    (reasons || PHOTO_REASONS).map((r) => '<label class="check"><input type="radio" name="reason" value="' + r + '"' + (dialog.draft.reason === r ? " checked" : "") + "> <span>" +
      esc(t((names || "photo.why.") + r)) + "</span></label>").join("") + "</fieldset>" + extra + status + button +
    '<button class="btn btn-quiet btn-block" type="button" data-act="close">' + esc(t("auth.cancel")) + "</button></form>";
}

const dialog = {
  el: null,
  view: null,
  busy: false,
  dirty: false,
  draft: {}, // profile form values kept across re-renders
  target: null, // the story being reported, or the reader whose photo it is
  targetPhoto: "", // the reported photo's address

  build() {
    if (this.el) return;
    const el = document.createElement("dialog");
    el.className = "modal";
    el.setAttribute("aria-labelledby", "modal-title");
    el.innerHTML = '<div class="modal-box"><button class="icon-btn modal-close" type="button" data-act="close">' + CLOSE + "</button>" +
      '<div class="modal-body"></div></div>';
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) this.close(); // backdrop
      else if (e.target.closest("a[href]")) this.close(); // a link may only change the #hash
    });
    el.addEventListener("close", () => { this.view = null; this.draft = {}; });
    el.addEventListener("submit", (e) => { e.preventDefault(); this.submit(e.target); });
    el.addEventListener("input", (e) => {
      if (e.target.type === "file") return;
      this.dirty = true;
      e.target.setAttribute("data-typed", "");
      if (["name", "avatar", "why", "about"].indexOf(e.target.name) >= 0) this.draft[e.target.name] = e.target.value;
    });
    el.addEventListener("change", (e) => {
      if (e.target.hasAttribute("data-photo-file")) this.pickPhoto(e.target);
      if (e.target.name === "avatar" || e.target.name === "reason") this.draft[e.target.name] = e.target.value;
    });
    this.el = el;
  },

  /* The chosen picture, cut and shrunk, is shown before it is sent. */
  pickPhoto(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    input.value = ""; // the same file can be picked again
    return this.run(null, async () => {
      this.draft.photo = await (await photos()).shrink(file);
      this.show("profile", true);
    }).then(() => { const b = this.el.querySelector('[data-act="photoSend"]'); if (b) b.focus(); });
  },
  /* One step with the reader's own photo; the job returns what photos/{uid} holds now. */
  photoStep(button, job, note) {
    return this.run(button, async () => {
      me.photo = await job(await photos());
      delete this.draft.photo;
      delete this.draft.avatar;
      refresh();
      this.show("profile", true);
      this.setStatus("", t(note));
    });
  },

  open(view) {
    this.build();
    this.show(view);
    if (!this.el.open) this.el.showModal();
  },

  close() {
    if (this.el && this.el.open) this.el.close();
  },

  show(view, keep) {
    const values = keep ? this.values() : {};
    const said = keep ? ["[data-error]", "[data-note]"].map((sel) => { const el = this.el.querySelector(sel); return el ? el.textContent : ""; }) : null;
    if (!keep) { this.dirty = false; if (view !== this.view) this.draft = {}; }
    this.view = view;
    this.el.querySelector(".modal-close").setAttribute("aria-label", t("auth.close"));
    const picker = keep && this.el.querySelector("[data-photo-file]");
    this.el.querySelector(".modal-body").innerHTML = VIEWS[view]();
    // the reader may be looking for a file right now: it comes to the field they pressed, so that one stays
    const fresh = picker && this.el.querySelector("[data-photo-file]");
    if (fresh) fresh.replaceWith(picker);
    Object.keys(values).forEach((name) => {
      const input = this.el.querySelector('input[name="' + name + '"]:not([type=radio])');
      if (input && input.type !== "checkbox") { input.value = values[name]; input.setAttribute("data-typed", ""); }
      else if (input) input.checked = values[name];
    });
    if (said) this.setStatus(said[0], said[1]); // a re-render keeps the message on screen
    if (!keep) {
      const first = this.el.querySelector(".modal-body input:not([type=radio]):not([type=checkbox]), .modal-body textarea, .modal-body .btn");
      if (first) first.focus();
    }
  },

  values() {
    const out = {};
    this.el.querySelectorAll(".modal-body input[data-typed]:not([type=radio]), .modal-body input[type=checkbox]").forEach((i) => { out[i.name] = i.type === "checkbox" ? i.checked : i.value; });
    return out;
  },

  /* Re-render after a change of language or account, keeping what was typed. */
  refresh() {
    if (!this.el || !this.el.open || this.busy) return;
    if (this.view === "verify" && me.verified) return this.close();
    if ((this.view === "profile" || this.view === "taleReturn") && this.dirty) return;
    this.show(this.view, true);
  },

  setStatus(error, note) {
    const err = this.el.querySelector("[data-error]");
    const nt = this.el.querySelector("[data-note]");
    if (err) err.textContent = error || "";
    if (nt) nt.textContent = note || "";
  },

  async run(button, task) {
    if (this.busy) return;
    this.busy = true;
    this.setStatus("", "");
    const buttons = this.el.querySelectorAll("button");
    buttons.forEach((b) => { b.disabled = true; });
    if (button) button.setAttribute("aria-busy", "true");
    try {
      await task();
    } catch (e) {
      if (SILENT.indexOf(e && e.code) < 0) this.setStatus(e && e.message && e.local ? e.message : errorText(e));
    } finally {
      this.busy = false;
      if (this.el.isConnected) {
        this.el.querySelectorAll("button").forEach((b) => { b.disabled = false; });
        if (button) button.removeAttribute("aria-busy");
        this.refresh(); // catch up with changes that arrived while busy
      }
    }
  },

  async submit(form) {
    const kind = form.getAttribute("data-form");
    const v = (name) => { const i = form.querySelector('[name="' + name + '"]'); return i ? (i.type === "checkbox" ? i.checked : i.value) : ""; };
    const fail = (key) => { const e = new Error(t(key)); e.local = true; throw e; };
    const emailOk = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
    const btn = form.querySelector('[type="submit"]');

    if (kind === "signin") return this.run(btn, async () => {
      const email = v("email").trim();
      if (!emailOk(email)) fail("err.email");
      if (!v("password")) fail("err.password");
      const cred = await A.signInWithEmailAndPassword(auth, email, v("password"));
      if (cred.user.emailVerified) { this.close(); toast(t("auth.welcome")); } else this.show("verify");
    });

    if (kind === "signup") return this.run(btn, async () => {
      const name = v("name").replace(/\s+/g, " ").trim();
      const email = v("email").trim();
      if (nameProblem(name, false)) fail(nameProblem(name, false));
      if (!emailOk(email)) fail("err.email");
      if (v("password").length < 8) fail("err.weakPassword");
      if (!v("agree")) fail("err.agree");
      if (await nameOwner(name)) fail("err.nameTaken");
      keepPendingName(email, name);
      const cred = await A.createUserWithEmailAndPassword(auth, email, v("password"));
      try { await sendVerification(cred.user); } catch (e) { console.warn("[community] verification email", e); }
      this.show("verify");
      this.setStatus("", t("auth.verifySent"));
    });

    if (kind === "reset") return this.run(btn, async () => {
      const email = v("email").trim();
      if (!emailOk(email)) fail("err.email");
      try {
        await A.sendPasswordResetEmail(auth, email);
      } catch (e) {
        if (e.code !== "auth/user-not-found") throw e; // do not reveal whether the address has an account
      }
      this.setStatus("", t("auth.resetSent"));
    });

    if (kind === "verify") return this.run(btn, async () => {
      if (await refreshVerified()) { this.close(); toast(t("auth.verifiedNow")); } else fail("auth.notYet");
    });

    if (kind === "profile") return this.run(btn, async () => {
      const name = v("name").replace(/\s+/g, " ").trim();
      // a name kept as it is passes, even one picked before these checks
      const problem = name === ((me.profile && me.profile.name) || "") ? "" : nameProblem(name, me.admin);
      if (problem) fail(problem);
      const owner = name === ((me.profile && me.profile.name) || "") ? null : await nameOwner(name);
      if (owner && owner !== me.user.uid) fail("err.nameTaken");
      const checked = form.querySelector('input[name="avatar"]:checked');
      const area = form.querySelector('[name="about"]');
      const about = area ? area.value.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, ABOUT_MAX) : undefined;
      if (about && about !== ((me.profile && me.profile.about) || "")) {
        if (me.banned) fail("c.banned");
        if (site.countLinks(about) > site.maxLinks) throw { code: "jojo/links", n: site.maxLinks };
        if (site.countLinks(about) && tooNewForLinks()) throw { code: "jojo/linksNew" };
      }
      await saveProfile(name, checked ? checked.value : "sigil-0", about);
      document.dispatchEvent(new CustomEvent("jojo:photo", { detail: me.user.uid })); // their page, if it is open
      refresh();
      this.dirty = false;
      this.draft = this.draft.photo ? { photo: this.draft.photo } : {};
      this.setStatus("", t("auth.saved"));
    });

    if (kind === "taleReport") return this.run(btn, async () => {
      const checked = form.querySelector('input[name="reason"]:checked');
      if (!checked) fail("c.reportPick");
      const id = this.target;
      if (!ID_RE.test(id || "")) return this.close();
      await F.setDoc(F.doc(db, "taleReports", id + "_" + me.user.uid), {
        tale: id, uid: me.user.uid, reason: checked.value, note: v("note").replace(/\s+/g, " ").trim().slice(0, 300), at: F.serverTimestamp()
      });
      myTaleReports = Object.assign({}, myTaleReports, { [id]: true });
      changed();
      this.close();
      toast(t("c.reportThanks"));
    });

    if (kind === "taleReturn") return this.run(btn, async () => {
      const why = v("why").replace(/\s+/g, " ").trim().slice(0, 500);
      if (why.length < 3) fail("add.errReason");
      await returnTale(this.target, why);
      this.close();
      toast(t("tale.returned"));
      location.href = "stories.html";
    });

    if (kind === "photoReport" || kind === "photoDown") return this.run(btn, async () => {
      const checked = form.querySelector('input[name="reason"]:checked');
      if (!checked) fail("c.reportPick");
      const uid = this.target;
      if (kind === "photoReport") {
        const photo = this.targetPhoto;
        await F.setDoc(F.doc(db, "photoReports", uid + "_" + me.user.uid), {
          target: uid, uid: me.user.uid, photo, reason: checked.value, note: v("note").replace(/\s+/g, " ").trim().slice(0, 300), at: F.serverTimestamp()
        });
        myPhotoReports = Object.assign({}, myPhotoReports, { [uid]: photo });
      } else {
        await (await photos()).takeDown(uid, checked.value);
        delete photoPeople[uid];
        refresh();
        document.dispatchEvent(new CustomEvent("jojo:photo", { detail: uid }));
      }
      changed();
      this.close();
      toast(t(kind === "photoReport" ? "c.reportThanks" : "photo.downDone"));
    });

    if (kind === "aboutReport") return this.run(btn, async () => {
      const checked = form.querySelector('input[name="reason"]:checked');
      if (!checked) fail("c.reportPick");
      const uid = this.target, u = (await F.getDoc(F.doc(db, "users", uid))).data();
      if (u && u.about) { // else it is gone already
        await F.setDoc(F.doc(db, "aboutReports", uid + "_" + me.user.uid), {
          target: uid, uid: me.user.uid, text: u.about, reason: checked.value, note: v("note").replace(/\s+/g, " ").trim().slice(0, 300), at: F.serverTimestamp()
        });
        myAboutReports = Object.assign({}, myAboutReports, { [uid]: u.about });
      }
      changed();
      this.close();
      toast(t("c.reportThanks"));
    });

    if (kind === "delete") return this.run(btn, async () => {
      if (hasPassword(me.user) && !v("password")) fail("err.password");
      await deleteAccount(v("password"));
      this.close();
      toast(t("auth.deleted"));
    });
  },

  async act(name, button) {
    if (name === "close") return this.close();
    if (name === "google") return this.run(button, async () => {
      const provider = new A.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await A.signInWithPopup(auth, provider);
      this.close();
      toast(t("auth.welcome"));
    });
    if (name === "resend") return this.run(button, async () => {
      await sendVerification(auth.currentUser);
      this.setStatus("", t("auth.verifySent"));
    });
    if (name === "dismissTale" || name === "dismiss") {
      const id = button.getAttribute("data-id");
      const task = () => (name === "dismiss" ? dismissReports(id)
        : (() => {
          const batch = F.writeBatch(db);
          if (reportedTales[id]) logTale(batch, "dismiss", id, reportedTales[id]);
          return dismissTaleReports(id, batch).commit().then(() => refresh());
        })())
        .then(() => toast(t("c.dismissDone")));
      if (this.el && this.el.contains(button)) return this.run(button, task);
      // The list on add.html, outside the dialog.
      button.disabled = true;
      return task().catch((e) => { button.disabled = false; toast(errorText(e)); });
    }
    if (name === "photoSend") { const d = this.draft.photo; return d && this.photoStep(button, (p) => p.send(d.blob), "photo.sent"); }
    if (name === "photoDrop") { delete this.draft.photo; return this.show("profile", true); }
    if (name === "photoWithdraw") return this.photoStep(button, (p) => p.withdraw(), "photo.withdrawn");
    if (name === "photoRemove") {
      if (!confirm(t("photo.removeAsk"))) return;
      return this.photoStep(button, (p) => p.remove(), "photo.removed");
    }
    if (name === "photoReport" || name === "photoDown" || name === "aboutReport") {
      if (!canWrite()) return;
      if (name !== "photoDown" && me.banned) { toast(t("c.banned")); return; }
      this.build();
      this.target = button.getAttribute("data-id");
      this.targetPhoto = button.getAttribute("data-photo") || "";
      return this.open(name);
    }
    if (name === "aboutClear") {
      if (!confirm(t("bio.clearAsk"))) return;
      button.disabled = true;
      return clearAbout(button.getAttribute("data-id")).then(() => toast(t("bio.cleared")), (e) => { button.disabled = false; toast(errorText(e)); });
    }
    if (name === "dismissAbout") {
      button.disabled = true;
      return dismissAboutReports(button.getAttribute("data-id")).then(() => toast(t("c.dismissDone")), (e) => { button.disabled = false; toast(errorText(e)); });
    }
    if (name === "dismissPhoto") {
      button.disabled = true;
      return dismissPhotoReports(button.getAttribute("data-id")).then(() => toast(t("c.dismissDone")), (e) => { button.disabled = false; toast(errorText(e)); });
    }
    if (name === "newsSeen") { markNewsSeen(); return; }
    if (name === "lift") { // the list of blocks and silences on add.html
      const kind = button.getAttribute("data-kind") === "ban" ? "ban" : "mute";
      const uid = button.getAttribute("data-id");
      const d = (kind === "ban" ? bans : mutes)[uid] || {};
      if (!confirm(t("ban.liftAsk." + kind, { name: d.name || uid }))) return;
      button.disabled = true;
      return liftSanction(kind, uid).then(() => toast(t("ban.lifted." + kind)), (e) => { button.disabled = false; toast(errorText(e)); });
    }
    if (name === "removeMod") { // the team list on add.html
      const uid = button.getAttribute("data-id");
      const who = (team && team[uid] && team[uid].name) || uid;
      if (!confirm(t("team.removeAsk", { name: who }))) return;
      button.disabled = true;
      return removeModerator(uid).then(() => toast(t("team.removed")), (e) => { button.disabled = false; toast(errorText(e)); });
    }
    if (name === "changeRole") { // the same list: a moderator becomes a deputy, or back
      const uid = button.getAttribute("data-id"), role = button.getAttribute("data-role") === "deputy" ? "deputy" : "moderator";
      const who = (team && team[uid] && team[uid].name) || uid;
      if (!confirm(t(role === "deputy" ? "team.makeDeputyAsk" : "team.toModeratorAsk", { name: who }))) return;
      button.disabled = true;
      return addModerator(uid, role).then(() => toast(t("team.changed")), (e) => { button.disabled = false; toast(errorText(e)); });
    }
    if (name === "signout") {
      await A.signOut(auth);
      this.close();
      toast(t("auth.signedOut"));
    }
  }
};

/* avatar: a drawn one, "photo" (from Google) or "own" (the reader's approved photo). */
async function saveProfile(name, avatar, about) { // about: undefined leaves it as it is
  const user = auth.currentUser;
  const photoURL = avatar === "own" ? (me.photo && me.photo.shown ? ownPhoto(user.uid, me.photo.shown) : null)
    : avatar === "photo" ? googlePhoto(user) : null;
  if (avatar === "own") avatar = "photo";
  if (avatar === "photo" && !photoURL) avatar = "sigil-0";
  const old = (me.profile && me.profile.name) || "";
  const batch = F.writeBatch(db);
  const now = me.profile || {};
  batch.update(F.doc(db, "users", user.uid), { name, avatar, photoURL, ...(now.nameOff ? { nameOff: F.deleteField() } : {}),
    ...(about === undefined || about === (now.about || "") ? {} : { about: about || F.deleteField() }),
    ...(about && now.aboutOff ? { aboutOff: F.deleteField() } : {}) });
  if (name !== old) {
    // the new name is taken and the old one let go, together with the profile
    if (await nameOwner(name) !== user.uid) batch.set(nameRef(name), { uid: user.uid });
    if (old && nameKey(old) !== nameKey(name) && await nameOwner(old).catch(() => null) === user.uid) batch.delete(nameRef(old));
  }
  await batch.commit();
  nameClash = false;
  await copyPerson(user.uid, { name, avatar, photoURL });
  await copyAuthorName(user.uid, name);
}

/* So do the reader's published stories and their catalog entries (one story a batch:
   the rules let one entry change at a time). */
async function copyAuthorName(uid, name) {
  try {
    const tales = await F.getDocs(F.query(F.collection(db, "tales"), F.where("uid", "==", uid)));
    const stale = tales.docs.filter((d) => d.data().authorName !== name);
    const listed = stale.length ? await catalogState() : null;
    for (const d of stale) {
      const batch = F.writeBatch(db);
      batch.update(d.ref, { authorName: name });
      if (listed && listed.has(d.id)) catalogRename(batch, d.id, name);
      await batch.commit();
    }
  } catch (e) { console.warn("[community] story author names", e); }
}

/* Comments and club topics carry a copy of the author's name and avatar: brings them up to
   date. The team's decision on a photo or a name is copied the same way, as the profile has it now. */
async function copyPerson(uid, fields) {
  if (uid !== me.user.uid) {
    const u = (await F.getDoc(F.doc(db, "users", uid))).data();
    if (!u) return;
    fields = { name: u.name, avatar: u.avatar, photoURL: u.photoURL == null ? null : u.photoURL };
  }
  const differs = (c) => Object.keys(fields).some((k) => c[k] !== fields[k]);
  const mine = await F.getDocs(F.query(F.collection(db, "comments"), F.where("uid", "==", uid)));
  await inBatches(mine.docs.filter((d) => differs(d.data())), (batch, d) => batch.update(d.ref, fields));
  try {
    const topics = await F.getDocs(F.query(F.collection(db, "topics"), F.where("uid", "==", uid)));
    await inBatches(topics.docs.filter((d) => !d.data().deleted && differs(d.data())), (batch, d) => batch.update(d.ref, fields));
  } catch (e) { console.warn("[community] topics", e); }
}

/* The team takes off a name that breaks the rules: the reader becomes "Reader 4821" (in the language
   the team member reads the site in) until they pick another; nobody can take the old one again. */
const NEUTRAL = { ru: "Читатель", en: "Reader", he: "קורא", uk: "Читач" };
async function resetName(uid) {
  const user = await F.getDoc(F.doc(db, "users", uid));
  if (!user.exists()) return;
  const old = user.data().name || "";
  let name = "";
  for (let i = 0; i < 8 && !name; i++) {
    const next = (NEUTRAL[site.lang()] || NEUTRAL.en) + " " + (1000 + Math.floor(Math.random() * (i < 4 ? 9000 : 999000)));
    if (!(await nameOwner(next))) name = next;
  }
  if (!name) throw { code: "unavailable" };
  const batch = F.writeBatch(db);
  const nameOff = logTeam(batch, "name", uid, { uid, name: old });
  batch.update(F.doc(db, "users", uid), { name, nameOff });
  batch.set(nameRef(name), { uid });
  if (old && await nameOwner(old) === uid) batch.update(nameRef(old), { uid: "off" });
  await batch.commit();
  await copyPerson(uid);
  await copyAuthorName(uid, name);
  refresh();
}

/* The pace limits live in the profile, and the rules let it go only once they are over
   (otherwise deleting it would reset them). Checked first, before anything is deleted. */
function deleteWaitMs(p) {
  const now = Date.now();
  return Math.max(0,
    millis(p && p.lastCommentAt) + 16e3 - now,
    millis(p && p.lastSubmitAt) + 61e3 - now,
    millis(p && p.lastTopicAt) + 61e3 - now,
    millis(p && p.lastChatAt) + 61e3 - now,
    millis(p && p.sendsFrom) ? millis(p.sendsFrom) + 24 * 3600e3 + 60e3 - now : 0);
}

async function deleteAccount(password) {
  const user = auth.currentUser;
  const profile = await F.getDoc(F.doc(db, "users", user.uid));
  const wait = profile.exists() ? deleteWaitMs(profile.data()) : 0;
  if (wait > 0 && wait < 120e3) throw { code: "jojo/wait", n: Math.ceil(wait / 1000) };
  if (wait > 0) throw { code: "jojo/deleteLater", n: Math.ceil(wait / 3600e3) };
  // Deleting needs a fresh sign-in; doing it first also confirms it is really them.
  if (hasPassword(user)) await A.reauthenticateWithCredential(user, A.EmailAuthProvider.credential(user.email, password));
  else await A.reauthenticateWithPopup(user, new A.GoogleAuthProvider());

  const uid = user.uid;
  // The photo's file goes first: if it cannot be deleted now, nothing is, and the reader tries again.
  const photo = await F.getDoc(F.doc(db, "photos", uid));
  if (photo.exists() && (photo.data().id || photo.data().shown)) {
    try { await (await photos()).dropAll(); } catch (e) { throw { code: "jojo/photoDelete" }; }
  }
  // Private messages: the reader's own go now, with the profile. The rules let a reader delete
  // their own messages only in the batch that deletes their profile, so nobody can take back a
  // message otherwise. The other reader's messages stay with them until their 30 days are up.
  let recorded = false; // has this reader anything in the Worker's store
  const dm = { mine: [], blank: [] };
  try {
    const chats = await F.getDocs(F.query(F.collection(db, "dms"), F.where("members", "array-contains", uid)));
    for (const c of chats.docs) {
      const own = await F.getDocs(F.query(F.collection(db, "dms", c.id, "msgs"), F.where("uid", "==", uid)));
      own.docs.forEach((d) => { dm.mine.push(d.ref); if (d.data().voice) recorded = true; });
      if (c.data().lastFrom === uid && c.data().last) dm.blank.push(c.ref); // the preview quotes their message
    }
  } catch (e) { console.warn("[community] messages", e); }
  // Recordings go like the photo's file: first, or the reader tries again.
  const readings = [];
  if (VOICE) {
    for (const coll of ["voices", "voiceSends"]) {
      const own = await F.getDocs(F.query(F.collection(db, coll), F.where("uid", "==", uid)));
      own.docs.forEach((d) => readings.push(d));
    }
    if (recorded || readings.length) {
      try { await (await voices()).dropMine(); } catch (e) { throw { code: "jojo/voiceDelete" }; }
      await inBatches(readings, (batch, d) => batch.delete(d.ref));
    }
  }
  const mine = await F.getDocs(F.query(F.collection(db, "comments"), F.where("uid", "==", uid)));
  await inBatches(mine.docs, (batch, d) => batch.update(d.ref, { deleted: true, text: "", name: "", photoURL: null }));
  try {
    const topics = await F.getDocs(F.query(F.collection(db, "topics"), F.where("uid", "==", uid)));
    await inBatches(topics.docs.filter((d) => !d.data().deleted),
      (batch, d) => batch.update(d.ref, { deleted: true, title: "", text: "", name: "", photoURL: null }));
  } catch (e) { console.warn("[community] topics", e); }
  try {
    const liked = await F.getDocs(F.query(F.collection(db, "comments"), F.where("likedBy", "array-contains", uid)));
    await inBatches(liked.docs, (batch, d) => batch.update(d.ref, { likedBy: F.arrayRemove(uid) }));
  } catch (e) { console.warn("[community] likes", e); }
  // story likes go one at a time: the rules let each write change one story's count
  try {
    const list = await F.getDoc(F.doc(db, "likes", uid));
    for (const id of list.exists() ? list.data().stories || [] : []) await writeStoryLike(id, false);
    if (list.exists()) await F.deleteDoc(F.doc(db, "likes", uid));
  } catch (e) { console.warn("[community] story likes", e); }
  try { await F.deleteDoc(F.doc(db, "seen", uid)); } catch (e) { console.warn("[community] seen", e); }
  try { await F.deleteDoc(F.doc(db, "passport", uid)); } catch (e) { console.warn("[community] passport", e); }
  try {
    const list = await F.getDoc(F.doc(db, "supporters", "list"));
    if (list.exists() && (list.data().members || {})[uid]) await endSupport(uid);
  } catch (e) { console.warn("[community] supporters", e); }
  for (const coll of ["shelf", "follows"]) {
    try { await F.deleteDoc(F.doc(db, coll, uid)); } catch (e) { console.warn("[community] " + coll, e); }
  }
  for (const coll of ["reports", "taleReports", "photoReports", "aboutReports", "submissions", "taleVersions"]) {
    try {
      const own = await F.getDocs(F.query(F.collection(db, coll), F.where("uid", "==", uid)));
      await inBatches(own.docs, (batch, d) => batch.delete(d.ref));
    } catch (e) { console.warn("[community] " + coll, e); }
  }
  // Published stories go with their catalog entries, one story a batch.
  try {
    const own = await F.getDocs(F.query(F.collection(db, "tales"), F.where("uid", "==", uid)));
    const listed = own.docs.length ? await catalogState() : null;
    for (const d of own.docs) {
      const batch = F.writeBatch(db);
      batch.delete(d.ref);
      if (listed && listed.has(d.id)) catalogDrop(batch, d.id);
      await batch.commit();
    }
  } catch (e) { console.warn("[community] tales", e); }
  const name = profile.exists() ? profile.data().name || "" : "";
  const freeName = name && await nameOwner(name).catch(() => null) === uid; // the name is free again
  const lastBatch = (withMessages) => {
    const batch = F.writeBatch(db);
    batch.delete(F.doc(db, "users", uid));
    if (freeName) batch.delete(nameRef(name));
    batch.delete(F.doc(db, "dmBlocks", uid));
    if (photo.exists()) batch.delete(F.doc(db, "photos", uid));
    if (withMessages) {
      dm.blank.slice(0, DM_DELETE_MAX).forEach((ref) => batch.update(ref, { last: "" }));
      dm.mine.slice(0, DM_DELETE_MAX - Math.min(dm.blank.length, DM_DELETE_MAX)).forEach((ref) => batch.delete(ref));
    }
    return batch;
  };
  try {
    await lastBatch(true).commit();
  } catch (e) {
    // the account must go even if the messages cannot: they still go after 30 days
    console.warn("[community] messages", e);
    await lastBatch(false).commit();
  }
  await A.deleteUser(user);
}
const DM_DELETE_MAX = 490; // a batch holds 500 writes; the profile, name, blocks and photo take four

async function inBatches(docs, add) {
  for (let i = 0; i < docs.length; i += 400) {
    const batch = F.writeBatch(db);
    docs.slice(i, i + 400).forEach((d) => add(batch, d));
    await batch.commit();
  }
}

/* ---------- Story likes ---------- */

/* stories/{key} holds a story's like count; likes/{uid} lists the stories this reader
   liked, and only they can read it. A like changes both in one transaction, and the
   database rules check that the count moves by exactly one with the list. */
let storyLikes = null; // { "story-1": 12, ... } once loaded
let myLiked = null;    // the signed-in reader's liked stories: Set, null until read
let likesSent = "";
const liking = {};

/* Counts are read only where stories are shown: every story's on the home page and
   the catalog, the open story's alone on the reading page. */
function watchStoryLikes() {
  if (document.querySelector("[data-reader]")) {
    watchReadingLikes();
    window.addEventListener("hashchange", watchReadingLikes);
    return;
  }
  if (!document.querySelector("[data-latest], [data-catalog], [data-contest-entries]")) return;
  watch(F.collection(db, "stories"), (snap) => {
    storyLikes = {};
    snap.forEach((d) => { storyLikes[d.id] = likeCount(d.data()); });
    pushStoryLikes();
  }, (e) => console.warn("[community] story likes", e));
}

/* Documents from before the count (likedBy[]) count as 0, as the rules do. */
function likeCount(data) {
  return typeof data.likes === "number" && data.likes > 0 ? data.likes : 0;
}

// The story open on the reading page: story.html#story-101, story.html?id=101,
// or a story's own page (story-<slug>.html, tale-<id>.html), which names it in <body data-story>.
function readingKey() {
  const m = location.hash.match(/^#((?:story|tale)-[A-Za-z0-9]+)$/);
  if (m) return m[1];
  const id = new URLSearchParams(location.search).get("id");
  if (id) return "story-" + id;
  const own = document.body.getAttribute("data-story") || "";
  return /^(story-[0-9]{1,4}|tale-[A-Za-z0-9]{20})$/.test(own) ? own : "";
}
const readingLikes = { key: null, stop: null };
function watchReadingLikes() {
  const key = readingKey();
  if (key === readingLikes.key) return;
  if (readingLikes.stop) readingLikes.stop();
  Object.assign(readingLikes, { key, stop: null });
  storyLikes = null;
  if (!/^(story-[0-9]{1,4}|tale-[A-Za-z0-9]{20})$/.test(key)) return;
  readingLikes.stop = watch(F.doc(db, "stories", key), (snap) => {
    storyLikes = {};
    storyLikes[key] = snap.exists() ? likeCount(snap.data()) : 0;
    pushStoryLikes();
  }, (e) => console.warn("[community] story likes", e));
}

/* The signed-in reader's own list, started from onUser. */
function watchMyLikes(uid) {
  myLiked = null;
  return watch(F.doc(db, "likes", uid), (snap) => {
    myLiked = new Set(snap.exists() ? snap.data().stories || [] : []);
    changed();
  }, (e) => console.warn("[community] my likes", e));
}

function pushStoryLikes() {
  if (!storyLikes) return;
  const counts = Object.assign({}, storyLikes), mine = {};
  if (me.user && myLiked) myLiked.forEach((id) => { mine[id] = true; });
  const sig = JSON.stringify([counts, mine]);
  if (sig === likesSent) return;
  likesSent = sig;
  site.setLikes(counts, mine);
}

/* Adds or removes the reader's like on a story: reads both documents and writes both
   back in one transaction, which Firestore retries if someone else liked meanwhile.
   add: true / false, or undefined to toggle what the database holds. Resolves to the
   new state (true = liked). */
function writeStoryLike(id, add) {
  const uid = me.user.uid;
  const storyRef = F.doc(db, "stories", id);
  const listRef = F.doc(db, "likes", uid);
  return F.runTransaction(db, async (tx) => {
    const story = await tx.get(storyRef);
    const list = await tx.get(listRef);
    const keys = list.exists() ? (list.data().stories || []).slice() : [];
    const has = keys.indexOf(id) >= 0;
    if (add === undefined) add = !has;
    if (has === add) return has; // already so (another tab)
    if (add && me.banned) throw Object.assign(new Error(t("c.bannedLike")), { local: true });
    const count = story.exists() ? likeCount(story.data()) : 0;
    tx.set(storyRef, { likes: add ? count + 1 : Math.max(0, count - 1) });
    tx.set(listRef, { stories: add ? keys.concat(id) : keys.filter((k) => k !== id), last: id });
    return add;
  });
}

async function toggleStoryLike(id) {
  if (!storyLikes || !canWrite() || liking[id]) return;
  // the reader's list may still be on its way: then the transaction decides from the database
  const add = myLiked ? !myLiked.has(id) : undefined;
  if (me.banned && add) {
    toast(t("c.bannedLike"));
    return;
  }
  liking[id] = true;
  site.setLikeBusy(id, true);
  try {
    const before = myLiked ? myLiked.has(id) : null;
    const liked = await writeStoryLike(id, add);
    // lite pages do not listen: show the new state at once
    if (!F.onSnapshot && myLiked && before !== liked) {
      if (liked) myLiked.add(id); else myLiked.delete(id);
      storyLikes[id] = Math.max(0, (storyLikes[id] || 0) + (liked ? 1 : -1));
      pushStoryLikes();
    }
  } catch (e) {
    toast(e && e.local ? e.message : errorText(e));
  } finally {
    liking[id] = false;
    site.setLikeBusy(id, false);
  }
}

/* ---------- Passport (map.html#passport) ---------- */

/* The stamps of places whose stories the reader finished live in the browser (main.js);
   a signed-in reader's copy is kept in passport/{uid}, so it follows them to other devices.
   Both sides only ever grow: the account's stamps join the browser's and the other way round. */
let passportLoaded = false;
async function loadPassport(uid, gen) {
  let remote = [];
  try {
    const snap = await F.getDoc(F.doc(db, "passport", uid));
    if (snap.exists() && Array.isArray(snap.data().places)) remote = snap.data().places;
  } catch (e) { console.warn("[community] passport", e); return; }
  if (gen !== generation) return;
  site.setStamps(remote);
  passportLoaded = true;
  const local = site.stamps();
  if (local.some((id) => remote.indexOf(id) < 0)) savePassport(local);
}
function savePassport(list) {
  if (!me.user) return;
  const known = site.placeIds();
  const places = list.filter((id) => known.indexOf(id) >= 0).slice(0, 100);
  F.setDoc(F.doc(db, "passport", me.user.uid), { places, at: F.serverTimestamp() })
    .catch((e) => console.warn("[community] passport", e));
}
document.addEventListener("jojo:stamps", (e) => { if (me.user && passportLoaded) savePassport(e.detail || []); });

/* ---------- The world map's places (map.html, write.html, story.html) ----------
   world/places holds the map once the team has edited it; until then js/world.js does. */
function watchWorld() {
  if (!window.JOJO_WORLD || !site.setWorld) return;
  watch(F.doc(db, "world", "places"), (snap) => {
    const d = snap.exists() ? snap.data() : null;
    site.setWorld(d && d.places && typeof d.places === "object" ? d.places : null);
  }, (e) => console.warn("[community] world", e));
}
/* The team saves one place (entry null removes it). Read and written in one transaction,
   so a change by someone else meanwhile is not lost; the first save copies in "base",
   the built-in places. */
async function saveWorldPlace(id, entry, base) {
  if (!me.admin) throw new Error(t("map.edFail"));
  const ref = F.doc(db, "world", "places");
  let places;
  await F.runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    places = Object.assign({}, snap.exists() && snap.data().places ? snap.data().places : base);
    if (entry) places[id] = entry; else delete places[id];
    tx.set(ref, { places, last: id, by: me.user.uid, at: F.serverTimestamp() });
  }).catch((e) => { throw Object.assign(new Error(errorText(e)), { cause: e }); });
  site.setWorld(places);
  refresh();
}

/* ---------- Readers' stories ---------- */

/* Published stories reach the pages through one document, catalog/tales: a short
   entry per story (no text), so the home page, the catalog and the reading page
   read 1 document instead of every story. The reading page also reads the open
   story itself, for its text. Every write of a story changes its entry in the
   same batch (firestore.rules checks it). Until a moderator's first visit builds
   the catalog, or if it cannot be read, pages read the stories themselves. */
const catalog = { exists: null, items: [], building: null };
let talesFallback = null; // { list, stop } while pages read the stories themselves
const reading = { id: null, data: undefined, stop: null }; // reading page: the open story

const catalogRef = () => F.doc(db, "catalog", "tales");
// the same count as the reading page: markup such as "##" or "* * *" is not a word
const taleWords = (body) => (site.storyWords ? site.storyWords(body) : String(body || "").split(/\s+/).filter(Boolean).length);
function catalogEntry(tale) {
  return {
    lang: tale.lang, genre: tale.genre, title: tale.title, summary: tale.summary, uid: tale.uid,
    authorName: tale.authorName, words: taleWords(tale.body), publishedAt: tale.publishedAt, updatedAt: tale.updatedAt,
    ai: tale.ai === true, place: tale.place || "",
    ...(tale.cover ? { cover: tale.cover } : {}), // only if its author picked one
    ...Object.fromEntries(["series", "part", "tags", "warns"].filter((k) => tale[k] !== undefined).map((k) => [k, tale[k]])),
    // a classic sent by a reader is signed by its author
    ...(tale.sourceType === "classic" && tale.origin ? { origin: tale.origin } : {})
  };
}
// Steps for a write batch; "last" names the story whose entry changes (the rules read it).
// "was" is the entry of a story that changes: its author's reading stays with it.
function catalogPut(batch, id, tale, was) { batch.update(catalogRef(), new F.FieldPath("items", id), { ...catalogEntry(tale), ...(was && was.voice ? { voice: true } : {}) }, "last", id); }
function catalogDrop(batch, id) { batch.update(catalogRef(), new F.FieldPath("items", id), F.deleteField(), "last", id); }
function catalogRename(batch, id, name) { batch.update(catalogRef(), new F.FieldPath("items", id, "authorName"), name, "last", id); }

/* Before a write: the entries listed in the catalog by id (a Map), or null while there is no catalog
   (then stories are written alone). A moderator builds a missing catalog here. */
async function catalogState() {
  let snap;
  try { snap = await F.getDoc(catalogRef()); } catch (e) { return null; } // rules without the catalog yet
  if (snap.exists()) return new Map(Object.entries(snap.data().items || {}));
  if (!me.admin) return null;
  try { return await buildCatalog(); } catch (e) { console.warn("[community] catalog", e); return null; }
}

/* The catalog from the stories themselves (one read of every story, once). */
function buildCatalog() {
  if (!catalog.building) {
    catalog.building = (async () => {
      const snap = await F.getDocs(F.collection(db, "tales"));
      const items = {};
      snap.docs.filter((d) => ID_RE.test(d.id)).forEach((d) => { items[d.id] = catalogEntry(d.data()); });
      if (VOICE) (await F.getDocs(F.collection(db, "voices"))).docs.forEach((d) => { if (items[d.id]) items[d.id].voice = true; });
      await F.setDoc(catalogRef(), { items, last: "" });
      return new Map(Object.entries(items));
    })().finally(() => { catalog.building = null; });
  }
  return catalog.building;
}

/* "voice: true" in an entry puts the headphones on the story's card. It changes in the batch
   that changes voices/{story}: await voiceMark(story, on) first, then give it the batch. */
async function voiceMark(story, on) {
  const listed = await catalogState();
  return (batch) => {
    if (!listed || !listed.has(story) || !!listed.get(story).voice === on) return;
    batch.update(catalogRef(), new F.FieldPath("items", story, "voice"), on ? true : F.deleteField(), "last", story);
  };
}
/* A moderator's visit to the queue puts right the marks that differ from the readings. */
let marksChecked = false;
async function checkVoiceMarks() {
  if (marksChecked || !me.admin) return;
  marksChecked = true;
  try {
    const [listed, there] = [await catalogState(), await F.getDocs(F.collection(db, "voices"))];
    if (!listed) return;
    const read = new Set(there.docs.map((d) => d.id));
    const wrong = [...listed.keys()].filter((id) => ID_RE.test(id) && !!listed.get(id).voice !== read.has(id));
    for (const id of wrong) {
      await F.updateDoc(catalogRef(), new F.FieldPath("items", id, "voice"), read.has(id) ? true : F.deleteField(), "last", id);
    }
  } catch (e) { console.warn("[community] marks of readings", e); }
}

function taleRow(id, x) {
  return Object.assign({}, x, { id, published: millis(x.publishedAt) });
}

/* Published stories for the home page, the catalog, the reading page and the club pages. */
const TALE_PAGES = "[data-latest], [data-catalog], [data-contest-entries], [data-reader], [data-club], [data-map], [data-profile]";
function watchTales() {
  if (!document.querySelector(TALE_PAGES)) return;
  watch(catalogRef(), (snap) => {
    catalog.exists = snap.exists();
    if (catalog.exists) {
      stopTalesFallback();
      const items = snap.data({ serverTimestamps: "estimate" }).items || {};
      catalog.items = Object.keys(items).filter((id) => ID_RE.test(id)).map((id) => taleRow(id, items[id]));
    } else {
      startTalesFallback();
    }
    pushTales();
  }, (e) => {
    console.warn("[community] catalog", e);
    catalog.exists = false;
    startTalesFallback();
  });
  if (document.querySelector("[data-reader]")) {
    watchReading();
    window.addEventListener("hashchange", watchReading);
  }
}

function startTalesFallback() {
  if (talesFallback) return;
  const fallback = talesFallback = { list: null, stop: null };
  fallback.stop = watch(F.query(F.collection(db, "tales"), F.orderBy("publishedAt", "desc"), F.limit(500)), (snap) => {
    fallback.list = snap.docs.filter((d) => ID_RE.test(d.id)).map((d) => taleRow(d.id, d.data({ serverTimestamps: "estimate" })));
    pushTales();
  }, (e) => { console.warn("[community] stories", e); site.setTales(null); });
}
function stopTalesFallback() {
  if (!talesFallback) return;
  talesFallback.stop();
  talesFallback = null;
}

/* Reading page: the open story's own document, for its text. */
function watchReading() {
  const m = readingKey().match(/^tale-([A-Za-z0-9]{20})$/);
  const id = m ? m[1] : null;
  if (id === reading.id) return;
  if (reading.stop) reading.stop();
  Object.assign(reading, { id, data: undefined, stop: null });
  readVoice(id);
  if (!id) { pushTales(); return; }
  reading.stop = watch(F.doc(db, "tales", id), (snap) => {
    reading.data = snap.exists() ? taleRow(id, snap.data({ serverTimestamps: "estimate" })) : null;
    pushTales();
  }, (e) => { console.warn("[community] story", e); reading.data = null; pushTales(); });
}

function pushTales() {
  let list;
  if (catalog.exists) list = catalog.items;
  else if (talesFallback && talesFallback.list) list = talesFallback.list;
  else return;
  if (reading.id) {
    if (reading.data === undefined) return; // its text is on the way
    list = list.filter((x) => x.id !== reading.id);
    if (reading.data) list = list.concat(reading.data);
  }
  setWriters(list);
  site.setTales(list);
  syncVoice();
}

/* The author takes their story off the site (reading page). */
async function removeTale(button) {
  if (!confirm(t("tale.removeAsk"))) return;
  button.disabled = true;
  try {
    const id = button.getAttribute("data-tale-remove");
    await dropVoices(id, me.user.uid);
    const listed = await catalogState();
    const batch = F.writeBatch(db);
    batch.delete(F.doc(db, "tales", id));
    if (listed && listed.has(id)) catalogDrop(batch, id);
    await batch.commit();
    await dropVersions(id);
    toast(t("tale.removed"));
    location.href = "stories.html";
  } catch (e) {
    button.disabled = false;
    toast(errorText(e));
  }
}

/* What an author writes: these fields go from a submission to the story, and to its versions. */
const CONTENT = ["lang", "genre", "title", "summary", "body", "sourceType", "sourceNote", "origin", "place", "cover", "series", "part", "tags", "warns"];
const pick = (x, fields) => Object.fromEntries(fields.filter((k) => x[k] !== undefined).map((k) => [k, x[k]]));

/* The team takes a story off the site: it goes back to its author with a reason, text and all, and
   waits in "My stories". Corrected and published again, it gets its old address. */
async function returnTale(id, reason) {
  const snap = await F.getDoc(F.doc(db, "tales", id));
  if (!snap.exists()) { const e = new Error(t("tale.gone")); e.local = true; throw e; }
  const x = snap.data();
  const listed = await catalogState();
  const batch = dismissTaleReports(id, F.writeBatch(db));
  batch.delete(snap.ref);
  batch.set(F.doc(db, "submissions", id), {
    ...pick(x, CONTENT.concat(["ai", "uid", "authorName"])),
    storyId: null, status: "rejected", reason, createdAt: x.publishedAt, updatedAt: F.serverTimestamp()
  });
  if (listed && listed.has(id)) catalogDrop(batch, id);
  logTale(batch, "return", id, { title: x.title, uid: x.uid, note: reason }, stampKey("return", id, x.updatedAt));
  await batch.commit();
  await dropVoices(id, x.uid); // (the rules let the team delete them once the story is gone)
}

/* The author brings back the version from before the team's latest correction. */
async function undoEdit(id) {
  const snap = await F.getDoc(F.doc(db, "tales", id)), x = snap.data();
  const v = (await F.getDoc(F.doc(db, "taleVersions", x.edit))).data();
  const tale = Object.assign({}, x, v.old);
  const change = Object.assign({}, v.old, { edit: v.prev || "" });
  CONTENT.forEach((k) => { if (k in x && !(k in v.old)) { change[k] = F.deleteField(); delete tale[k]; } });
  const listed = await catalogState();
  const batch = F.writeBatch(db);
  batch.update(snap.ref, change);
  logTale(batch, "undo", id, { title: tale.title, uid: x.uid }, "undo_" + x.edit);
  if (listed && listed.has(id)) {
    const was = listed.get(id); // its dates stay
    catalogPut(batch, id, Object.assign(tale, { publishedAt: was.publishedAt, updatedAt: was.updatedAt }), was);
  }
  await batch.commit();
}
/* The author's story is gone for good: so are the versions kept of it. */
async function dropVersions(story) {
  try {
    const own = await F.getDocs(F.query(F.collection(db, "taleVersions"), F.where("uid", "==", me.user.uid), F.where("story", "==", story)));
    await inBatches(own.docs, (batch, d) => batch.delete(d.ref));
  } catch (e) { console.warn("[community] versions", e); }
}

/* A moderator puts the AI mark on a story or takes it off (reading page), with its catalog entry. */
async function setTaleAi(button) {
  const id = button.getAttribute("data-tale-ai"), ai = button.getAttribute("data-ai-to") === "true";
  if (!confirm(t(ai ? "tale.aiMarkAsk" : "tale.aiUnmarkAsk"))) return;
  button.disabled = true;
  try {
    const [listed, snap] = [await catalogState(), await F.getDoc(F.doc(db, "tales", id))];
    const tale = Object.assign({}, snap.data(), { ai });
    const batch = F.writeBatch(db);
    batch.update(snap.ref, { ai, log: logTale(batch, ai ? "aimark" : "aiunmark", id, tale) });
    if (listed && listed.has(id)) catalogPut(batch, id, tale, listed.get(id));
    await batch.commit();
    toast(t(ai ? "tale.aiMarked" : "tale.aiUnmarked"));
  } catch (e) {
    toast(errorText(e));
  } finally {
    button.disabled = false;
  }
}

/* ---------- Comment thread ---------- */

const thread = {
  box: document.querySelector("#thread"),
  id: null,
  stop: null,
  comments: null, // null while loading
  failed: false,
  reply: null,    // id of the top-level comment being answered
  edit: null,     // id of the comment being edited
  confirm: null,  // { id, act } awaiting "yes"
  report: null,   // id of the comment being reported
  flash: null,    // id of the comment highlighted after "Open"
  drafts: {},
  notes: {},      // form key → message under the form
  busy: {},

  start() {
    if (!this.box) return;
    this.box.innerHTML = '<p class="c-count" aria-live="polite"></p><div class="c-new"></div><ol class="c-list"></ol>';
    this.box.addEventListener("click", (e) => this.click(e));
    this.box.addEventListener("submit", (e) => {
      e.preventDefault();
      if (e.target.hasAttribute("data-report")) this.sendReport(e.target);
      else if (e.target.hasAttribute("data-sanction")) this.sendSanction(e.target);
      else this.submit(e.target);
    });
    this.box.addEventListener("change", (e) => {
      const form = e.target.closest("[data-report]");
      if (form && e.target.name === "reason") this.drafts[this.id + ":report:" + form.getAttribute("data-report") + ":reason"] = e.target.value;
      const sanction = e.target.closest("[data-sanction]");
      if (sanction && e.target.name === "term") {
        this.drafts[this.id + ":" + sanction.getAttribute("data-kind") + ":" + sanction.getAttribute("data-sanction") + ":term"] = e.target.value;
      }
    });
    this.box.addEventListener("input", (e) => {
      const key = e.target.getAttribute("data-draft");
      if (!key) return;
      this.drafts[key] = e.target.value;
      const hint = e.target.form.querySelector(".c-hint");
      const left = MAX_LEN - e.target.value.length;
      if (hint && !this.notes[key]) hint.textContent = left < 200 ? t("c.left", { n: left }) : "";
    });
    this.box.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && e.target.matches("textarea")) {
        e.preventDefault();
        e.target.form.requestSubmit();
      }
    });
    document.addEventListener("jojo:thread", () => this.subscribe());
    setInterval(() => this.tick(), 60000);
    this.subscribe();
  },

  subscribe() {
    const id = this.box.getAttribute("data-thread");
    if (id === this.id || (!id && !this.id)) return;
    if (this.stop) this.stop();
    if (!id) { Object.assign(this, { id: null, stop: null, comments: null }); return; } // a club's own page
    Object.assign(this, { id, comments: null, failed: false, reply: null, edit: null, confirm: null, notes: {}, limit: PAGE, whole: false });
    this.renderComposer();
    this.renderList();
    this.listen();
  },

  /* The newest `limit` comments of the thread; "Show more" asks for more. Without the
     index (thread, createdAt) in the database (firestore.indexes.json) the whole thread is read. */
  listen() {
    if (this.stop) this.stop();
    const id = this.id;
    const all = F.query(F.collection(db, "comments"), F.where("thread", "==", id));
    const q = this.whole ? all : F.query(all, F.orderBy("createdAt", "desc"), F.limit(this.limit));
    // Metadata changes too, so a comment stops looking "sending" once the server has it.
    this.stop = F.onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
      if (id !== this.id) return;
      this.comments = snap.docs.filter((d) => ID_RE.test(d.id)).map((d) => Object.assign({ id: d.id, pending: d.metadata.hasPendingWrites }, d.data({ serverTimestamps: "estimate" })));
      this.more = !this.whole && snap.docs.length >= this.limit;
      this.failed = false;
      this.renderList();
    }, (e) => {
      if (!this.whole && e && e.code === "failed-precondition") { // no index yet
        console.warn("[community] comments: no index (thread, createdAt), reading the whole thread");
        this.whole = true;
        this.listen();
        return;
      }
      console.warn("[community] comments", e);
      this.failed = true;
      this.renderList();
    });
  },

  showMore() {
    this.limit += PAGE;
    this.listen();
  },

  find(id) { return (this.comments || []).find((c) => c.id === id); },

  /* Re-renders a part of the thread without losing what is typed or the cursor. */
  preserve(el, html) {
    const active = document.activeElement;
    const key = active && el.contains(active) && active.getAttribute("data-draft");
    const sel = key ? [active.selectionStart, active.selectionEnd] : null;
    el.innerHTML = html;
    el.querySelectorAll("textarea[data-draft]").forEach((ta) => { ta.value = this.drafts[ta.getAttribute("data-draft")] || ""; });
    if (key) {
      const ta = el.querySelector('textarea[data-draft="' + key + '"]');
      if (ta) { ta.focus(); ta.setSelectionRange(sel[0], sel[1]); }
    }
  },

  form(key, opts) {
    const note = this.notes[key] || "";
    return '<form class="c-form" data-key="' + esc(key) + '">' +
      '<textarea data-draft="' + esc(key) + '" rows="' + (opts.rows || 3) + '" maxlength="' + MAX_LEN + '" aria-label="' + esc(t(opts.label)) +
      '" placeholder="' + esc(t(opts.placeholder || opts.label)) + '"></textarea>' +
      '<div class="c-form-row"><span class="c-hint' + (note ? " c-error" : "") + '" role="status">' + esc(note) + "</span>" +
      (opts.cancel ? '<button class="btn btn-quiet btn-sm" type="button" data-c="cancel">' + esc(t("auth.cancel")) + "</button>" : "") +
      '<button class="btn btn-primary btn-sm" type="submit">' + esc(t(opts.submit)) + "</button></div></form>";
  },

  renderComposer() {
    if (!this.box || !this.id) return;
    const box = this.box.querySelector(".c-new");
    let html;
    if (!me.known) html = "";
    else if (!me.user) {
      html = '<div class="c-gate"><p>' + esc(t("c.signinToWrite")) + "</p>" +
        '<button class="btn btn-primary btn-sm" type="button" data-act="signin">' + esc(t("auth.signin")) + "</button>" +
        '<button class="btn btn-quiet btn-sm" type="button" data-act="signup">' + esc(t("auth.signupLink")) + "</button></div>";
    } else if (!me.verified) {
      html = '<div class="c-gate"><p>' + esc(t("c.verifyToWrite")) + "</p>" +
        '<button class="btn btn-primary btn-sm" type="button" data-act="verify">' + esc(t("auth.verifyOpen")) + "</button></div>";
    } else if (this.closed()) {
      html = '<div class="c-gate"><p>' + esc(t("topic.lockedNote")) + "</p></div>";
    } else if (me.banned || me.muted) {
      html = '<div class="c-gate c-gate-col">' + sanctionNote() + "</div>";
    } else {
      html = '<div class="c-composer">' + avatarHTML(Object.assign({ uid: me.user.uid }, me.profile)) +
        this.form(this.id + ":new", { label: "c.label", placeholder: "c.placeholder", submit: "c.send" }) + "</div>";
    }
    this.preserve(box, html);
  },

  /* A club topic closed by the team takes no new replies (js/topics.js says so). */
  closed() { return /^topic-/.test(this.id || "") && this.topicLocked === true; },

  renderList() {
    if (!this.box || !this.id) return;
    const list = this.box.querySelector(".c-list");
    const count = this.box.querySelector(".c-count");
    if (this.failed) {
      count.textContent = "";
      list.innerHTML = '<li class="c-empty">' + esc(t("c.loadFail")) + "</li>";
      return;
    }
    if (!this.comments) {
      count.textContent = "";
      list.innerHTML = '<li class="c-empty">' + esc(t("c.loading")) + "</li>";
      return;
    }
    const live = (c) => !c.deleted && !c.hidden;
    const byTime = (a, b) => millis(a.createdAt) - millis(b.createdAt);
    const replies = {};
    this.comments.filter((c) => c.parent).forEach((c) => { (replies[c.parent] = replies[c.parent] || []).push(c); });
    const shown = (c) => live(c) || (me.admin && c.hidden);
    const tops = this.comments.filter((c) => !c.parent)
      .filter((c) => shown(c) || (replies[c.id] || []).some(shown))
      .sort((a, b) => byTime(b, a)); // newest first; replies oldest first

    const total = this.comments.filter(live).length;
    count.textContent = total ? plural("c.count", total) + (this.more ? " · " + t("c.newestShown") : "") : "";
    if (!tops.length) {
      this.preserve(list, '<li class="c-empty">' + esc(t("c.empty")) + "</li>");
      return;
    }
    this.preserve(list, tops.map((c) => {
      const kids = (replies[c.id] || []).filter(shown).sort(byTime);
      return '<li class="c-item' + (this.flash === c.id ? " c-flash" : "") + '" data-id="' + esc(c.id) + '">' + this.commentHTML(c, true) +
        (kids.length ? '<ol class="c-replies">' + kids.map((r) => '<li class="c-item' + (this.flash === r.id ? " c-flash" : "") + '" data-id="' + esc(r.id) + '">' + this.commentHTML(r, false) + "</li>").join("") + "</ol>" : "") +
        (this.reply === c.id && me.verified && !me.banned && !this.closed()
          ? '<div class="c-reply-form">' + this.form(this.id + ":reply:" + c.id, { label: "c.replyLabel", submit: "c.send", cancel: true, rows: 2 }) + "</div>" : "") +
        "</li>";
    }).join("") + (this.more ? '<li class="c-more"><button class="btn btn-quiet btn-sm" type="button" data-c="more">' + esc(t("c.more")) + "</button></li>" : ""));
    this.focusPending();
  },

  commentHTML(c, top) {
    const uid = me.user && me.user.uid;
    const ms = millis(c.createdAt);
    if (c.deleted || c.hidden) {
      const restore = c.hidden && canModerate(c.uid)
        ? ' <button class="link-btn" type="button" data-c="unhide">' + esc(t("c.unhide")) + "</button>" : "";
      return '<div class="c-body c-gone">' + esc(t(c.hidden ? "c.hidden" : "c.deleted")) + restore + "</div>";
    }
    const mine = uid && c.uid === uid;
    const liked = uid && (c.likedBy || []).indexOf(uid) >= 0;
    const likes = (c.likedBy || []).length;
    let actions = '<button class="c-like" type="button" data-c="like" aria-pressed="' + !!liked +
      (this.busy[c.id] ? '" disabled aria-busy="true' : "") + '" aria-label="' +
      esc(t("c.likeN", { n: likes })) + '">' + site.icons.heart + (likes || "") + "</button>";
    if (!me.banned && !me.muted && !this.closed()) {
      actions += '<button class="c-act" type="button" data-c="reply"' + (top ? "" : ' data-to="' + esc(c.parent) + '"') + ">" + esc(t("c.reply")) + "</button>";
    }
    if (mine && !me.banned && !me.muted) actions += '<button class="c-act" type="button" data-c="edit">' + esc(t("c.edit")) + "</button>";
    if (mine) actions += '<button class="c-act" type="button" data-c="delete">' + esc(t("c.delete")) + "</button>";
    if (!mine && !me.banned) {
      actions += myReports.has(c.id)
        ? '<span class="c-act c-reported">' + esc(t("c.reported")) + "</span>"
        : '<button class="c-act" type="button" data-c="report">' + esc(t("c.report")) + "</button>";
    }
    const mod = canModerate(c.uid);
    const flags = mod ? reportsFor(c.id).length : 0;
    if (flags) actions += '<button class="c-act c-mod" type="button" data-c="dismiss">' + esc(t("c.dismiss")) + "</button>";
    if (mod && !mine) {
      const onTeam = rankOf(c.uid) > 0;
      actions += '<button class="c-act c-mod" type="button" data-c="hide">' + esc(t("c.hide")) + "</button>";
      // the team is not blocked or silenced (the rules refuse it); how long a block lasts depends
      // on the rank (termsOf); the owner can add a reader to the team
      if (!onTeam && c.uid) {
        const act = (what) => '<button class="c-act c-mod" type="button" data-c="' + what + '">' + esc(t("c." + what)) + "</button>";
        if (!isMuted(c.uid)) actions += act("mute"); else if (mayLift(mutes[c.uid])) actions += act("unmute");
        if (!isBanned(c.uid)) actions += act("ban"); else if (mayLift(bans[c.uid])) actions += act("unban");
      }
      if (me.owner && team && !onTeam && !isBanned(c.uid) && c.uid && !c.deleted) {
        actions += '<button class="c-act c-mod" type="button" data-c="makemod">' + esc(t("team.make")) + "</button>";
      }
    }
    let body;
    if (this.edit === c.id) {
      body = this.form(this.id + ":edit:" + c.id, { label: "c.editLabel", submit: "c.save", cancel: true, rows: 3 });
    } else {
      body = '<p class="c-text">' + site.linkHTML(c.text) + "</p>";
    }
    let confirm = "";
    if (this.confirm && this.confirm.id === c.id) {
      confirm = this.confirm.act === "delete"
        ? '<div class="c-confirm" role="alert"><span>' + esc(t("c.deleteAsk")) + "</span>" +
          '<button class="btn btn-danger btn-sm" type="button" data-c="yes">' + esc(t("c.delete")) + "</button>" +
          '<button class="btn btn-quiet btn-sm" type="button" data-c="no">' + esc(t("auth.cancel")) + "</button></div>"
        : this.sanctionForm(c, this.confirm.act);
    }
    if (this.report === c.id) confirm += this.reportForm(c.id);
    const note = this.notes[c.id] ? '<p class="c-hint c-error" role="alert">' + esc(this.notes[c.id]) + "</p>" : "";
    const why = flags ? REASONS.filter((r) => reportsFor(c.id).some((x) => x.reason === r)).map((r) => t("c.reason." + r)).join(", ") : "";
    return '<article class="c-body' + (c.pending ? " c-pending" : "") + '">' + avatarHTML(c) +
      '<div class="c-main"><header class="c-meta"><a class="c-name" href="' + profileHref(c.uid) + '">' + esc(c.name) + "</a>" + roleMark(c.uid) +
      (mine ? '<span class="c-you">' + esc(t("c.you")) + "</span>" : "") +
      (flags ? '<span class="c-flag" title="' + esc(why) + '">⚑ ' + esc(plural("c.flags", flags)) + "</span>" : "") +
      '<time datetime="' + new Date(ms).toISOString() + '" data-ts="' + ms + '" title="' + esc(fullTime(ms)) + '">' + esc(relTime(ms)) + "</time>" +
      (c.editedAt ? '<span class="c-edited">' + esc(t("c.edited")) + "</span>" : "") + "</header>" +
      body + (this.edit === c.id ? "" : '<div class="c-actions">' + actions + "</div>") + confirm + note + "</div></article>";
  },

  /* Silence or block: a term and a reason the reader will see. */
  sanctionForm(c, kind) {
    const key = this.id + ":" + kind + ":" + c.id;
    const term = +(this.drafts[key + ":term"] || usualTerm(kind));
    return '<form class="c-report" data-sanction="' + esc(c.id) + '" data-kind="' + kind + '"><fieldset><legend>' +
      esc(t(kind === "ban" ? "c.banAsk" : "c.muteAsk", { name: c.name })) + "</legend>" +
      '<p class="c-hint">' + esc(banWhat(kind)) + "</p>" +
      '<label class="check">' + esc(t("ban.term")) + ' <select name="term">' + termsOf(kind).map((h) =>
        '<option value="' + h + '"' + (h === term ? " selected" : "") + ">" + esc(termText(h)) + "</option>").join("") + "</select></label>" +
      "</fieldset>" +
      '<textarea data-draft="' + esc(key) + '" rows="2" maxlength="300" aria-label="' + esc(t("ban.reasonLabel")) + '" placeholder="' + esc(t("ban.reasonLabel")) + '"></textarea>' +
      '<div class="c-form-row"><span class="c-hint" role="status"></span>' +
      '<button class="btn btn-quiet btn-sm" type="button" data-c="no">' + esc(t("auth.cancel")) + "</button>" +
      '<button class="btn btn-danger btn-sm" type="submit">' + esc(t(kind === "ban" ? "c.ban" : "c.mute")) + "</button></div></form>";
  },

  async sendSanction(form) {
    const id = form.getAttribute("data-sanction");
    const kind = form.getAttribute("data-kind") === "ban" ? "ban" : "mute";
    const c = this.find(id);
    const key = this.id + ":" + kind + ":" + id;
    const hint = form.querySelector(".c-hint[role=status]");
    const button = form.querySelector('[type="submit"]');
    if (!c || !me.admin || this.busy[key]) return;
    const reason = (this.drafts[key] || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (reason.length < 3) { hint.textContent = t("ban.reasonNeeded"); hint.classList.add("c-error"); return; }
    const hours = +form.elements.term.value;
    if (termsOf(kind).indexOf(hours) < 0) return;
    this.busy[key] = true;
    button.disabled = true;
    try {
      await applySanction(kind, c.uid, c.name, reason, hours);
      delete this.drafts[key];
      delete this.drafts[key + ":term"];
      this.confirm = null;
      this.renderList();
      toast(t(kind === "ban" ? "c.banDone" : "c.muteDone"));
    } catch (e) {
      hint.textContent = errorText(e);
      hint.classList.add("c-error");
      button.disabled = false;
    } finally {
      delete this.busy[key];
    }
  },

  reportForm(id) {
    const key = this.id + ":report:" + id;
    return '<form class="c-report" data-report="' + esc(id) + '"><fieldset><legend>' + esc(t("c.reportTitle")) + "</legend>" +
      REASONS.map((r) => '<label class="check"><input type="radio" name="reason" value="' + r + '"' +
        (this.drafts[key + ":reason"] === r ? " checked" : "") + "> <span>" + esc(t("c.reason." + r)) + "</span></label>").join("") +
      "</fieldset>" +
      '<textarea data-draft="' + esc(key) + '" rows="2" maxlength="300" aria-label="' + esc(t("c.reportNote")) + '" placeholder="' + esc(t("c.reportNote")) + '"></textarea>' +
      '<div class="c-form-row"><span class="c-hint" role="status"></span>' +
      '<button class="btn btn-quiet btn-sm" type="button" data-c="noreport">' + esc(t("auth.cancel")) + "</button>" +
      '<button class="btn btn-danger btn-sm" type="submit">' + esc(t("c.reportSend")) + "</button></div></form>";
  },

  async sendReport(form) {
    const id = form.getAttribute("data-report");
    const c = this.find(id);
    const key = this.id + ":report:" + id;
    const hint = form.querySelector(".c-hint");
    const button = form.querySelector('[type="submit"]');
    const picked = form.querySelector('input[name="reason"]:checked');
    if (!c || !canWrite() || this.busy[key]) return;
    if (!picked) { hint.textContent = t("c.reportPick"); hint.classList.add("c-error"); return; }
    this.busy[key] = true;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      const uid = me.user.uid;
      await F.setDoc(F.doc(db, "reports", id + "_" + uid), {
        comment: id, thread: c.thread, uid, reason: picked.value,
        note: (this.drafts[key] || "").trim().slice(0, 300), at: F.serverTimestamp()
      });
      myReports.add(id);
      delete this.drafts[key];
      delete this.drafts[key + ":reason"];
      this.report = null;
      this.renderList();
      toast(t("c.reportThanks"));
    } catch (e) {
      hint.textContent = errorText(e);
      hint.classList.add("c-error");
    } finally {
      delete this.busy[key];
      if (form.isConnected) { button.disabled = false; button.removeAttribute("aria-busy"); }
    }
  },

  /* After "Open" in a moderator's report list: scroll to the comment once it is shown. */
  focusPending() {
    let id = null;
    try { id = sessionStorage.getItem(FOCUS_KEY); } catch (e) { /* storage off */ }
    if (!id || !this.box) return;
    const item = this.box.querySelector('.c-item[data-id="' + id + '"]');
    if (!item) return;
    try { sessionStorage.removeItem(FOCUS_KEY); } catch (e) { /* storage off */ }
    item.scrollIntoView({ behavior: "smooth", block: "center" });
    this.flash = id; // kept through re-renders for a moment
    item.classList.add("c-flash");
    setTimeout(() => { this.flash = null; this.renderList(); }, 2500);
  },

  tick() {
    if (!this.box) return;
    this.box.querySelectorAll("time[data-ts]").forEach((el) => { el.textContent = relTime(+el.getAttribute("data-ts")); });
  },

  focus(key) {
    const ta = this.box.querySelector('textarea[data-draft="' + key + '"]');
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  },

  async click(e) {
    const btn = e.target.closest("[data-c]");
    if (!btn) return;
    const act = btn.getAttribute("data-c");
    const item = btn.closest(".c-item");
    const id = item && item.getAttribute("data-id");
    const c = id && this.find(id);

    if (act === "cancel") {
      const key = btn.form.getAttribute("data-key");
      delete this.drafts[key];
      delete this.notes[key];
      this.reply = null;
      this.edit = null;
      this.renderList();
      return;
    }
    if (act === "no") { this.confirm = null; this.renderList(); return; }
    if (act === "more") { btn.disabled = true; this.showMore(); return; }
    if (act === "noreport") { this.report = null; this.renderList(); return; }
    if (!c) return;

    if (act === "like") {
      if (!canWrite() || this.busy[id]) return;
      const uid = me.user.uid;
      const liked = (c.likedBy || []).indexOf(uid) >= 0;
      if (!liked && me.banned) { toast(t("c.bannedLike")); return; }
      this.setLikeBusy(id, true);
      return this.write(id, () => F.updateDoc(F.doc(db, "comments", id), { likedBy: liked ? F.arrayRemove(uid) : F.arrayUnion(uid) }))
        .finally(() => this.setLikeBusy(id, false));
    }
    if (act === "reply") {
      if (!canWrite()) return;
      const top = btn.getAttribute("data-to") || id;
      const key = this.id + ":reply:" + top;
      if (btn.getAttribute("data-to") && !this.drafts[key]) this.drafts[key] = "@" + c.name + ", ";
      this.reply = top;
      this.edit = null;
      this.renderList();
      this.focus(key);
      return;
    }
    if (act === "edit") {
      const key = this.id + ":edit:" + id;
      this.drafts[key] = c.text;
      this.edit = id;
      this.reply = null;
      this.renderList();
      this.focus(key);
      return;
    }
    if (act === "delete" || act === "ban" || act === "mute") {
      this.confirm = { id, act };
      this.report = null;
      this.renderList();
      const ta = act !== "delete" && this.box.querySelector('[data-sanction="' + id + '"] select');
      if (ta) ta.focus();
      return;
    }
    if (act === "report") {
      if (!canWrite()) return;
      this.report = id;
      this.confirm = null;
      this.renderList();
      const first = this.box.querySelector('.c-report input[name="reason"]');
      if (first) first.focus();
      return;
    }
    if (act === "dismiss") return this.write(id, () => dismissReports(id), "c.dismissDone");
    if (act === "yes") {
      const what = this.confirm && this.confirm.act;
      this.confirm = null;
      if (what === "delete") return this.write(id, () => F.updateDoc(F.doc(db, "comments", id), { deleted: true, text: "" }));
      return this.renderList();
    }
    if (act === "unban") return this.write(id, () => liftSanction("ban", c.uid), "c.unbanDone");
    if (act === "unmute") return this.write(id, () => liftSanction("mute", c.uid), "c.unmuteDone");
    if (act === "makemod") {
      if (!confirm(t("team.makeAsk", { name: c.name }))) return;
      return this.write(id, () => addModerator(c.uid), "team.added");
    }
    if (act === "hide") {
      return this.write(id, () => {
        const batch = F.writeBatch(db);
        batch.set(F.doc(db, "modlog", id), { text: c.text, uid: c.uid, name: c.name, thread: c.thread, by: me.user.uid, at: F.serverTimestamp() });
        const log = logTeam(batch, "hide", id, { uid: c.uid, name: c.name, note: c.thread });
        batch.update(F.doc(db, "comments", id), { hidden: true, text: "", log });
        dismissReports(id, batch); // hidden means handled
        return batch.commit();
      });
    }
    if (act === "unhide") {
      return this.write(id, async () => {
        const kept = await F.getDoc(F.doc(db, "modlog", id));
        const batch = F.writeBatch(db);
        const log = logTeam(batch, "unhide", id, { uid: c.uid, name: c.name, note: c.thread });
        batch.update(F.doc(db, "comments", id), { hidden: false, text: kept.exists() ? kept.data().text : "", log });
        if (kept.exists()) batch.delete(kept.ref);
        return batch.commit();
      });
    }
  },

  /* Disables a comment's like button while its like is being saved (the list may be re-rendered meanwhile). */
  setLikeBusy(id, on) {
    const item = this.box && this.box.querySelector('.c-item[data-id="' + id + '"] > .c-body .c-like');
    if (!item) return;
    item.disabled = on;
    if (on) item.setAttribute("aria-busy", "true"); else item.removeAttribute("aria-busy");
  },

  async write(id, task, doneKey) {
    this.busy[id] = true;
    delete this.notes[id];
    try {
      await task();
      if (doneKey) toast(t(doneKey));
    } catch (e) {
      this.notes[id] = errorText(e);
      this.renderList();
    } finally {
      delete this.busy[id];
    }
  },

  async submit(form) {
    const key = form.getAttribute("data-key");
    if (!key || this.busy[key]) return;
    const text = (this.drafts[key] || "").replace(/\s+$/, "").replace(/^\s*\n/, "");
    const [, kind, target] = key.split(":");
    const hint = form.querySelector(".c-hint");
    const button = form.querySelector('[type="submit"]');
    const say = (msg) => {
      if (msg) this.notes[key] = msg; else delete this.notes[key];
      hint.textContent = msg || "";
      hint.classList.toggle("c-error", !!msg);
    };
    try {
      if (!canWrite()) return;
      if (!text.trim()) throw { code: "jojo/empty" };
      if (text.length > MAX_LEN) throw { code: "jojo/long" };
      if (site.countLinks(text) > site.maxLinks) throw { code: "jojo/links", n: site.maxLinks };
      this.busy[key] = true;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      say("");
      if (site.countLinks(text) && !me.profile) await profileSoon(); // it says when they signed up
      if (site.countLinks(text) && tooNewForLinks()) throw { code: "jojo/linksNew" };
      if (kind === "edit") {
        await F.updateDoc(F.doc(db, "comments", target), { text, editedAt: F.serverTimestamp() });
        this.edit = null;
      } else {
        await this.post(text, kind === "reply" ? target : null);
        if (kind === "reply") this.reply = null;
      }
      // Clear the box unless something new was typed while it was being sent.
      if ((this.drafts[key] || "").replace(/\s+$/, "").replace(/^\s*\n/, "") === text) delete this.drafts[key];
      delete this.notes[key];
      this.renderComposer();
      this.renderList();
    } catch (e) {
      say(errorText(e));
    } finally {
      delete this.busy[key];
      if (form.isConnected) { button.disabled = false; button.removeAttribute("aria-busy"); }
    }
  },

  async post(text, parent) {
    const p = await profileSoon();
    if (!p) throw { code: "jojo/no-profile" }; // "Something went wrong. Please try again."
    const wait = Math.ceil((millis(p.lastCommentAt) + WAIT_MS - Date.now()) / 1000);
    if (wait > 0) throw { code: "jojo/wait", n: wait };
    const uid = me.user.uid;
    const batch = F.writeBatch(db);
    const data = {
      thread: this.id, parent: parent || null, uid,
      name: p.name, avatar: p.avatar, photoURL: p.photoURL == null ? null : p.photoURL,
      text, createdAt: F.serverTimestamp(), likedBy: [], hidden: false, deleted: false
    };
    // whom it notifies (their bell): the author of the comment answered, of the topic or of the reader's story
    const topic = /^topic-([A-Za-z0-9]{20})$/.exec(this.id);
    let to = null;
    if (parent) to = (this.find(parent) || {}).uid;
    else if (topic) to = this.topicUid;
    else if (/^tale-/.test(this.id)) to = (site.findStory(this.id) || {}).uid;
    if (typeof to === "string" && /^[A-Za-z0-9]{1,128}$/.test(to) && to !== uid) data.to = to;
    batch.set(F.doc(F.collection(db, "comments")), data);
    batch.update(F.doc(db, "users", uid), { lastCommentAt: F.serverTimestamp() });
    // a topic moves up its club's list with every reply
    if (topic) batch.update(F.doc(db, "topics", topic[1]), { lastAt: F.serverTimestamp(), count: F.increment(1) });
    await batch.commit();
  }
};

/* ---------- Wiring ---------- */

document.addEventListener("click", (e) => {
  const focusLink = e.target.closest("a[data-focus]");
  if (focusLink) {
    try { sessionStorage.setItem(FOCUS_KEY, focusLink.getAttribute("data-focus")); } catch (err) { /* storage off */ }
    const target = new URL(focusLink.href, location.href);
    if (target.pathname === location.pathname && target.hash === location.hash) {
      e.preventDefault(); // already on that page
      dialog.close();
      thread.focusPending();
    } else {
      dialog.close();
    }
    return;
  }
  const newsLink = e.target.closest("a[data-news]");
  if (newsLink) {
    const item = news.filter((n) => newsKey(n) === newsLink.getAttribute("data-news"))[0];
    if (item) markNewsSeen(item);
    dialog.close();
    return;
  }
  const followBtn = e.target.closest("[data-follow]");
  if (followBtn) { toggleFollow(followBtn); return; }
  const takeDown = e.target.closest("[data-tale-remove]");
  if (takeDown) { removeTale(takeDown); return; }
  const giveBack = e.target.closest("[data-tale-return]");
  if (giveBack) {
    dialog.build();
    dialog.target = giveBack.getAttribute("data-tale-return");
    dialog.open("taleReturn");
    return;
  }
  const aiMark = e.target.closest("[data-tale-ai]");
  if (aiMark) { setTaleAi(aiMark); return; }
  const flagStory = e.target.closest("[data-tale-report]");
  if (flagStory) {
    if (!canWrite()) return;
    if (me.banned) { toast(t("c.banned")); return; }
    dialog.build();
    dialog.target = flagStory.getAttribute("data-tale-report");
    dialog.open("taleReport");
    return;
  }
  const like = e.target.closest("[data-like-story]");
  if (like) { e.preventDefault(); toggleStoryLike(like.getAttribute("data-like-story")); return; }
  const goBtn = e.target.closest("[data-go]");
  if (goBtn && dialog.el && dialog.el.contains(goBtn)) { dialog.setStatus("", ""); dialog.show(goBtn.getAttribute("data-go")); return; }
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const act = btn.getAttribute("data-act");
  if (act === "dmFine") {
    btn.disabled = true;
    dmDismiss(btn.getAttribute("data-chat"), btn.getAttribute("data-id"))
      .then(() => toast(t("dm.fineDone")), (err) => { btn.disabled = false; toast(errorText(err)); });
    return;
  }
  if (act === "bell") {
    bellSince = repliesSeen();
    dialog.open("bell");
    markRepliesSeen();
    renderAccount();
  } else if (act === "signin" || act === "signup" || act === "profile" || act === "verify") dialog.open(act);
  else dialog.act(act, btn);
});

/* The owner takes a reader on the team by their account id (add.html, the team list). */
document.addEventListener("submit", async (e) => {
  const form = e.target.closest && e.target.closest("form[data-form=addMod]");
  if (!form) return;
  e.preventDefault();
  const uid = String(form.elements.uid.value || "").trim();
  if (!/^[A-Za-z0-9]{10,128}$/.test(uid)) { toast(t("team.errUid")); return; }
  if (team && team[uid]) { toast(t("team.already")); return; }
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  try {
    const user = await F.getDoc(F.doc(db, "users", uid));
    if (!user.exists()) { toast(t("team.errUid")); return; }
    const role = form.elements.role.value === "deputy" ? "deputy" : "moderator";
    if (!confirm(t(role === "deputy" ? "team.makeDeputyAsk" : "team.makeAsk", { name: user.data().name || uid }))) return;
    await addModerator(uid, role);
    const field = document.querySelector("#team-uid"); // the form may have been drawn again meanwhile
    if (field) field.value = "";
    toast(t(role === "deputy" ? "team.addedDeputy" : "team.added"));
  } catch (err) {
    toast(errorText(err));
  } finally {
    btn.disabled = false;
  }
});

document.addEventListener("jojo:lang", () => {
  if (auth) auth.languageCode = site.lang();
  renderAccount();
  renderReportsPage();
  renderTaleLog();
  renderTeamLog();
  renderSanctions();
  thread.notes = {}; // messages were in the old language
  thread.renderComposer();
  thread.renderList();
  dialog.refresh();
});

// App Check proves to Firebase that requests come from this site, not from a
// script that copied the public apiKey. Off while js/config.js has no site key,
// and in the emulator tests.
const appCheckOn = !!(cfg.appCheck && cfg.appCheck.siteKey && !cfg.emulator);
// reCAPTCHA does not accept a local address: there the SDK prints a debug token
// to the console instead; add it in the console (App Check → Manage debug tokens).
const appCheckDebug = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

// Loads reCAPTCHA before App Check starts. Left to itself, the SDK would wait
// for it forever if a blocker or the network stops it, and every Firestore
// request with it: so the site goes on without App Check if reCAPTCHA is not
// ready within a few seconds (until enforcement is on, requests still work).
function loadRecaptcha() {
  const enterprise = cfg.appCheck.provider !== "v3";
  const api = () => self.grecaptcha && (enterprise ? self.grecaptcha.enterprise : self.grecaptcha);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 8000);
    const done = () => { clearTimeout(timer); resolve(true); };
    const s = document.createElement("script");
    s.src = "https://www.google.com/recaptcha/" + (enterprise ? "enterprise.js" : "api.js") + "?render=explicit";
    s.async = true;
    s.onload = () => { const g = api(); if (g && g.ready) g.ready(done); else { clearTimeout(timer); resolve(false); } };
    s.onerror = () => { clearTimeout(timer); resolve(false); };
    document.head.appendChild(s);
  });
}

function startAppCheck(mod, fb) {
  if (appCheckDebug) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  const Provider = cfg.appCheck.provider === "v3" ? mod.ReCaptchaV3Provider : mod.ReCaptchaEnterpriseProvider;
  return mod.initializeAppCheck(fb, { provider: new Provider(cfg.appCheck.siteKey), isTokenAutoRefreshEnabled: true });
}

// The newsletter form (main.js) sends the same proof to its Worker, which
// lets no one through without it. get: resolves to an App Check token.
function offerBotCheck(get) {
  site.botCheck = get;
  document.dispatchEvent(new CustomEvent("jojo:botcheck"));
}

async function main() {
  const [app, authMod, storeMod, checkMod, checkReady] = await Promise.all([
    import(SDK + "firebase-app.js"),
    import(SDK + "firebase-auth.js"),
    import(SDK + (FULL ? "firebase-firestore.js" : "firebase-firestore-lite.js")),
    // A failed load must not stop the site: requests then go without a token.
    appCheckOn ? import(SDK + "firebase-app-check.js").catch((e) => { console.warn("[community] App Check did not load", e); return null; }) : null,
    appCheckOn && !appCheckDebug ? loadRecaptcha() : appCheckOn
  ]);
  A = authMod;
  F = storeMod;
  const options = { apiKey: cfg.apiKey, authDomain: cfg.authDomain, projectId: cfg.projectId };
  if (cfg.appId) options.appId = cfg.appId;
  const fb = app.initializeApp(options);
  let check = null;
  if (checkMod && checkReady) {
    try { check = startAppCheck(checkMod, fb); } catch (e) { console.warn("[community] App Check did not start", e); }
  } else if (appCheckOn) console.warn("[community] reCAPTCHA did not load: going on without App Check");
  offerBotCheck(() => (check ? checkMod.getToken(check).then((r) => r.token) : Promise.reject(new Error("no App Check"))));
  auth = A.getAuth(fb);
  db = F.getFirestore(fb);
  if (cfg.emulator) { // local testing with the Firebase emulators
    A.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    F.connectFirestoreEmulator(db, "127.0.0.1", 8080);
  }
  auth.languageCode = site.lang();
  A.onAuthStateChanged(auth, onUser);
  site.roleMark = roleMark;
  site.toast = toast;
  // role marks only where names are shown; other pages read nothing for them
  if (document.querySelector(NAME_PAGES)) {
    watchRoles();
    watchSupporters();
    if (!document.querySelector(TALE_PAGES)) loadWriters();
  }
  watchStoryLikes();
  watchTales();
  watchWorld();
  thread.start();
  recent.start();
  if (document.querySelector("[data-submit-page]")) {
    const page = await import("./submit.js?v=dev");
    page.start({
      F, db, me, t, esc, toast, errorText, relTime, millis, fullTime, site, watch, refresh,
      pending: () => queueOf(pendingSubs),
      logTale, stampKey, canModerate, undoEdit, dropVersions, noteOf, editedBy: (d) => versions[d.edit] || null,
      onChange: (fn) => changeHooks.push(fn),
      setMine, markNewsSeen, news: () => news,
      voiceOn: !!VOICE, dropVoices,
      catalogState, catalogPut, catalogDrop
    });
  }
  if (document.querySelector("[data-photos]")) photos().catch((e) => console.warn("[community] photos", e));
  if (VOICE && document.querySelector("[data-voices]")) {
    voices().catch((e) => console.warn("[community] voices", e));
    changeHooks.push(checkVoiceMarks);
    checkVoiceMarks();
  }
  if (document.querySelector("[data-club]")) {
    const topics = await import("./topics.js?v=dev");
    topics.start({
      F, db, me, t, esc, toast, errorText, relTime, millis, site, watch, plural,
      avatarHTML, roleMark, profileHref, thread, canModerate, logTeam,
      onChange: (fn) => changeHooks.push(fn)
    });
  }
  if (document.querySelector("[data-dm]")) {
    const dm = await import("./messages.js?v=dev");
    dm.start({
      F, db, me, t, esc, toast, errorText, relTime, millis, fullTime, site, watch,
      avatarHTML, roleMark, profileHref,
      onChange: (fn) => changeHooks.push(fn),
      dmChats: () => dmChats, dmFlags: () => dmFlags, dmDismiss, dmCloseCase, dmJudge, logTeam,
      voices: VOICE ? voices : null
    });
  }
  if (document.querySelector("[data-profile], [data-users]")) {
    const people = await import("./people.js?v=dev");
    people.start({
      F, db, me, t, esc, toast, errorText, relTime, millis, fullTime, site, watch, refresh, plural,
      avatarHTML, roleMark, roleOf, profileHref, threadLink, inForce, nameKey,
      roles, onRoles: (fn) => document.addEventListener("jojo:roles", fn),
      onChange: (fn) => changeHooks.push(fn),
      team: () => team, bans: () => bans, mutes: () => mutes, isBanned, isMuted,
      canModerate, rankOf, mayLift, termsOf, usualTerm, banWhat, resetName, termText, untilText, applySanction, liftSanction, addModerator, removeModerator,
      supporters, isSupporter, giveSupport, endSupport,
      openProfile: () => dialog.open("profile"),
      hasPhoto: (u) => !!u && u.avatar === "photo" && (PHOTO_RE.test(u.photoURL || "") || isOwnPhoto(u.photoURL)),
      photoReported: (uid, u) => !!myPhotoReports[uid] && myPhotoReports[uid] === u.photoURL,
      aboutReported: (uid, u) => !!u.about && myAboutReports[uid] === u.about,
      catalogItems: () => (catalog.exists ? catalog.items : talesFallback && talesFallback.list) || null
    });
  }
}

if (site && cfg.apiKey && cfg.projectId) {
  main().catch((e) => {
    console.warn("[community] Firebase did not load", e);
    site.setTales(null);
    const gate = document.querySelector("[data-gate]");
    if (gate) gate.innerHTML = '<p class="discussion-placeholder">' + esc(t("add.loadFail")) + "</p>";
    const box = document.querySelector("#thread");
    if (box) box.innerHTML = '<p class="discussion-placeholder">' + esc(t("c.loadFail")) + "</p>";
  });
}
