/*
 * JoJo ING — people: a reader's profile page (profile.html#<uid>) and the team's
 * "Readers" panel (add.html#users). Loaded by community.js, which passes in the
 * Firebase modules, the signed-in reader and the moderation helpers (ctx).
 *
 * The profile shows what is public anyway: name, avatar, role, their "about me", the month the reader
 * joined, their published stories and their latest comments. The passport's stamps
 * show only when the reader turns that on (users/{uid}.showStamps, hidden by default).
 */

let C; // ctx from community.js
const ID_RE = /^[A-Za-z0-9]{20}$/;
const UID_RE = /^[A-Za-z0-9]{1,128}$/;
const COMMENTS_SHOWN = 20;

const t = (k, v) => C.t(k, v);
const esc = (s) => C.esc(s == null ? "" : String(s));

// a whole date reads right in every language ("с 10 декабря 2026 г.", "since December 10, 2026")
function longDate(ms) {
  try { return new Intl.DateTimeFormat(C.site.lang(), { dateStyle: "long" }).format(new Date(ms)); } catch (e) { return new Date(ms).toISOString().slice(0, 10); }
}
function sinceText(ts) {
  const ms = C.millis(ts);
  return ms ? t("profile.since", { when: longDate(ms) }) : "";
}

/* ---------- The profile page ---------- */

const profile = {
  uid: null,       // whose page is open
  user: undefined, // users/{uid}: undefined while loading, null if there is none
  comments: null,  // their latest visible comments, null while loading
  passport: undefined, // { places } when readable, null when hidden
  busy: false,
  gen: 0,

  start() {
    this.box = document.querySelector("[data-profile]");
    if (!this.box) return;
    this.head = document.querySelector("[data-profile-head]");
    window.addEventListener("hashchange", () => this.load());
    document.addEventListener("jojo:lang", () => this.render());
    document.addEventListener("jojo:data", () => this.render());
    document.addEventListener("jojo:stamps", () => this.render());
    // a photo went on or was taken down: read the profile again
    document.addEventListener("jojo:photo", (e) => { if (e.detail === this.uid) { this.user = undefined; this.load(); } });
    C.onRoles(() => this.render());
    C.onChange(() => { if (this.wanted() !== this.uid) this.load(); else this.render(); });
    this.box.addEventListener("click", (e) => this.click(e));
    this.head.addEventListener("click", (e) => this.click(e));
    this.load();
  },

  // the page's reader: #<uid>, or the signed-in reader's own page
  wanted() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (UID_RE.test(h)) return h;
    return C.me.user ? C.me.user.uid : null;
  },
  mine() { return !!(C.me.user && this.uid === C.me.user.uid); },

  async load() {
    const uid = this.wanted();
    if (uid === this.uid && this.user !== undefined) return;
    const gen = ++this.gen;
    Object.assign(this, { uid, user: undefined, comments: null, passport: undefined });
    this.render();
    if (!uid) return;
    const { F, db } = C;
    try {
      const snap = await F.getDoc(F.doc(db, "users", uid));
      if (gen !== this.gen) return;
      this.user = snap.exists() ? snap.data({ serverTimestamps: "estimate" }) : null;
    } catch (e) { if (gen !== this.gen) return; this.user = null; }
    this.render();
    if (!this.user) return;
    this.loadComments(uid, gen);
    this.loadPassport(uid, gen);
  },

  async loadComments(uid, gen) {
    const { F, db } = C;
    const by = F.collection(db, "comments");
    const keep = (snap) => snap.docs.filter((d) => ID_RE.test(d.id))
      .map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })))
      .filter((c) => !c.hidden && !c.deleted && typeof c.text === "string" && c.text.trim())
      .sort((a, b) => C.millis(b.createdAt) - C.millis(a.createdAt));
    let list;
    try {
      // needs the index comments (uid, createdAt desc) — see firestore.indexes.json
      list = keep(await F.getDocs(F.query(by, F.where("uid", "==", uid), F.orderBy("createdAt", "desc"), F.limit(COMMENTS_SHOWN + 10))));
    } catch (e) {
      // without the index yet: the reader's comments in any order, sorted here
      try { list = keep(await F.getDocs(F.query(by, F.where("uid", "==", uid), F.limit(300)))); } catch (e2) { list = []; }
    }
    if (gen !== this.gen) return;
    this.comments = list.slice(0, COMMENTS_SHOWN);
    this.render();
  },

  async loadPassport(uid, gen) {
    const { F, db } = C;
    let passport = null;
    // someone else's passport is read only when they show it (the rules refuse it otherwise)
    if (this.mine() || this.user.showStamps === true) {
      try {
        const snap = await F.getDoc(F.doc(db, "passport", uid));
        passport = { places: snap.exists() && Array.isArray(snap.data().places) ? snap.data().places : [] };
      } catch (e) { passport = null; }
    }
    if (gen !== this.gen) return;
    this.passport = passport;
    this.render();
  },

  async toggleShown(button) {
    if (!this.mine() || this.busy) return;
    const { F, db } = C;
    const shown = this.user.showStamps !== true;
    const known = C.site.placeIds();
    const places = [...new Set(((this.passport && this.passport.places) || []).concat(C.site.stamps()))].filter((id) => known.indexOf(id) >= 0).slice(0, 100);
    this.busy = true;
    button.disabled = true;
    try {
      // the choice lives in the profile; the stamps kept in this browser go to the account with it
      const batch = F.writeBatch(db);
      batch.update(F.doc(db, "users", this.uid), { showStamps: shown });
      if (shown) batch.set(F.doc(db, "passport", this.uid), { places, at: F.serverTimestamp() });
      await batch.commit();
      this.user = Object.assign({}, this.user, { showStamps: shown });
      this.passport = { places };
      C.toast(t(shown ? "profile.stampsShownNow" : "profile.stampsHiddenNow"));
    } catch (e) { C.toast(C.errorText(e)); }
    this.busy = false;
    this.render();
  },

  click(e) {
    const btn = e.target.closest("[data-p]");
    if (!btn) return;
    const act = btn.getAttribute("data-p");
    if (act === "edit") C.openProfile();
    else if (act === "stamps") this.toggleShown(btn);
  },

  // on someone's page: report their photo; the team takes it down
  photoActs(u) {
    if (!C.hasPhoto(u)) return "";
    const mod = C.canModerate(this.uid);
    if (C.photoReported(this.uid, u) && !mod) return '<span class="photo-reported">' + esc(t("c.reported")) + "</span>";
    const act = mod ? "photoDown" : "photoReport";
    return '<button class="link-btn photo-flag" type="button" data-act="' + act + '" data-id="' + esc(this.uid) + '" data-photo="' + esc(u.photoURL) + '">' +
      esc(t(mod ? "photo.takeDown" : "photo.report")) + "</button>";
  },

  // what the reader tells about themselves; others may report it, the team clears it
  aboutHTML(u) {
    if (!u.about) return "";
    const mine = this.mine(), mod = !mine && C.canModerate(this.uid);
    const act = mine ? "" : C.aboutReported(this.uid, u) && !mod ? '<span class="photo-reported">' + esc(t("c.reported")) + "</span>"
      : '<button class="link-btn photo-flag" type="button" data-act="' + (mod ? "aboutClear" : "aboutReport") + '" data-id="' + esc(this.uid) + '">' + esc(t(mod ? "bio.clear" : "bio.report")) + "</button>";
    return '<div class="profile-about"><p dir="auto">' + C.site.linkHTML(u.about) + "</p>" + act + "</div>";
  },

  stories() {
    if (!this.uid) return [];
    return C.site.storiesBy ? C.site.storiesBy(this.uid) : [];
  },

  render() {
    if (!this.box) return;
    if (!C.me.known && !this.uid) { this.box.innerHTML = '<p class="lede">…</p>'; return; }
    if (!this.uid) {
      document.title = t("profile.pageTitle");
      this.head.innerHTML = '<h1>' + esc(t("profile.title")) + "</h1>";
      this.box.innerHTML = '<div class="profile-empty"><p>' + esc(t("profile.signinLede")) + "</p>" +
        '<button class="btn btn-primary" type="button" data-act="signin">' + esc(t("auth.signin")) + "</button></div>";
      return;
    }
    if (this.user === undefined) { this.head.innerHTML = '<h1>…</h1>'; this.box.innerHTML = ""; return; }
    if (!this.user) {
      document.title = t("profile.pageTitle");
      this.head.innerHTML = '<h1>' + esc(t("profile.title")) + "</h1>";
      this.box.innerHTML = '<div class="profile-empty"><p>' + esc(t("profile.missing")) + '</p><a class="btn btn-quiet" href="index.html">' + esc(t("profile.home")) + "</a></div>";
      return;
    }
    const u = this.user, mine = this.mine();
    const stories = this.stories();
    document.title = t("profile.titleOf", { name: u.name || "" });

    // head: avatar, name, role, since when, counts
    const counts = [C.plural("profile.storiesN", stories.length)];
    if (this.comments) counts.push(C.plural("profile.commentsN", this.comments.length) + (this.comments.length >= COMMENTS_SHOWN ? "+" : ""));
    let tools = "";
    if (mine) {
      tools = '<p class="profile-tools"><button class="btn btn-quiet btn-sm" type="button" data-p="edit">' + esc(t("profile.edit")) + "</button>" +
        '<a class="btn btn-quiet btn-sm" href="write.html">' + esc(t("profile.addStory")) + "</a></p>";
    } else if (C.me.admin) {
      const notes = [];
      const ban = C.bans()[this.uid], mute = C.mutes()[this.uid];
      if (C.isBanned(this.uid)) notes.push(t("users.banned") + " · " + C.untilText(ban));
      if (C.isMuted(this.uid)) notes.push(t("users.muted") + " · " + C.untilText(mute));
      tools = '<p class="profile-tools">' + notes.map((n) => '<span class="user-flag">' + esc(n) + "</span>").join("") +
        '<a class="btn btn-quiet btn-sm" href="add.html?user=' + encodeURIComponent(this.uid) + '#users">' + esc(t("profile.manage")) + "</a></p>";
    }
    this.head.innerHTML = '<div class="profile-head' + (C.isSupporter(this.uid) ? " is-supporter" : "") + '">' + C.avatarHTML(Object.assign({ uid: this.uid }, u)).replace('class="avatar', 'class="avatar avatar-lg') +
      '<div><h1>' + esc(u.name || "—") + (mine ? ' <span class="c-you">' + esc(t("c.you")) + "</span>" : "") + "</h1>" +
      '<p class="profile-meta">' + C.roleMark(this.uid) + (u.createdAt ? "<span>" + esc(sinceText(u.createdAt)) + "</span>" : "") +
      "<span>" + esc(counts.join(" · ")) + "</span></p>" + this.aboutHTML(u) +
      (mine ? "" : '<p class="profile-follow"><span data-follow-slot="' + esc(this.uid) + '"></span>' +
        '<a class="btn btn-quiet btn-sm dm-write" href="messages.html#with-' + esc(this.uid) + '">' + esc(t("dm.writeTo")) + "</a>" + this.photoActs(u) + "</p>") + tools + "</div></div>";
    document.dispatchEvent(new CustomEvent("jojo:follow-slots"));

    // stories
    let html = '<section class="profile-part" aria-labelledby="pp-stories"><h2 id="pp-stories">' + esc(t("profile.storiesTitle")) + "</h2>";
    html += stories.length
      ? '<div class="cards">' + stories.map((st) => C.site.cardHTML(st)).join("") + "</div>"
      : '<p class="lede">' + esc(t(mine ? "profile.noStoriesMine" : "profile.noStories")) + "</p>";
    html += "</section>";

    // passport
    if (this.passport) {
      // on their own page the reader also sees the stamps kept in this browser
      const ids = mine ? [...new Set(this.passport.places.concat(C.site.stamps()))] : this.passport.places;
      const stamps = ids.map((id) => C.site.stampHTML(id)).filter(Boolean);
      html += '<section class="profile-part" aria-labelledby="pp-stamps"><h2 id="pp-stamps">' + esc(t("profile.stampsTitle")) + "</h2>";
      if (mine) {
        const shown = u.showStamps === true;
        html += '<p class="form-note">' + esc(t(shown ? "profile.stampsShown" : "profile.stampsHidden")) + " " +
          '<button class="link-btn" type="button" data-p="stamps">' + esc(t(shown ? "profile.stampsHide" : "profile.stampsShow")) + "</button></p>";
      }
      html += stamps.length ? '<div class="map-stamps profile-stamps">' + stamps.join("") + "</div>"
        : '<p class="lede">' + esc(t(mine ? "profile.noStampsMine" : "profile.noStamps")) + "</p>";
      html += "</section>";
    }

    // comments
    html += '<section class="profile-part" aria-labelledby="pp-comments"><h2 id="pp-comments">' + esc(t("profile.commentsTitle")) + "</h2>";
    if (!this.comments) html += '<p class="lede">…</p>';
    else if (!this.comments.length) html += '<p class="lede">' + esc(t("profile.noComments")) + "</p>";
    else {
      html += '<ul class="recent profile-comments">' + this.comments.map((c) => {
        const where = C.threadLink(c.thread);
        const text = c.text.trim().replace(/\s+/g, " ");
        const short = text.length > 200 ? text.slice(0, 197).trimEnd() + "…" : text;
        const ms = C.millis(c.createdAt);
        return '<li class="recent-item"><a href="' + esc(where.href) + '"><span class="recent-main"><span class="recent-top">' +
          '<span class="recent-place">' + esc(t("home.recentIn", { place: where.title })) + "</span>" +
          '<time datetime="' + esc(new Date(ms).toISOString()) + '" title="' + esc(C.fullTime(ms)) + '">' + esc(C.relTime(ms)) + "</time></span>" +
          '<span class="recent-text">' + esc(short) + "</span></span></a></li>";
      }).join("") + "</ul>";
    }
    html += "</section>";
    if (html !== this.last) { this.box.innerHTML = html; this.last = html; }
  }
};

/* ---------- The team's "Readers" panel (add.html#users) ---------- */

const PAGE = 50;
const FILTERS = ["all", "team", "writers", "supporters", "sanctioned", "dupes"];
const SUPPORT_TERMS = [1, 3, 12, 0]; // months of the supporter mark, 0 = for good

const panel = {
  filter: "all",
  q: "",
  rows: null,       // [{ uid, ...users/{uid} }] for the current filter or search; null while loading
  cursor: null,     // the last profile read, for "show more" in "all"
  more: false,
  total: null,      // how many readers there are
  open: null,       // { uid, act } — the form open under a reader
  drafts: {},
  gen: 0,

  start() {
    this.box = document.querySelector("[data-users]");
    if (!this.box) return;
    this.section = this.box.closest("section");
    const asked = new URLSearchParams(location.search).get("user");
    if (asked && UID_RE.test(asked)) this.q = asked;
    this.box.innerHTML =
      '<form class="users-search" role="search" data-users-search><label class="visually-hidden" for="users-q">' + esc(t("users.search")) + "</label>" +
      '<input id="users-q" type="search" autocomplete="off" spellcheck="false" maxlength="128" value="' + esc(this.q) + '">' +
      '<button class="btn btn-primary btn-sm" type="submit" data-users-go></button></form>' +
      '<div class="users-filters" role="group" data-users-filters></div>' +
      '<p class="form-note" data-users-total></p><div data-users-list></div>';
    this.input = this.box.querySelector("#users-q");
    this.box.querySelector("[data-users-search]").addEventListener("submit", (e) => { e.preventDefault(); this.search(this.input.value); });
    this.input.addEventListener("search", () => { if (!this.input.value) this.search(""); });
    this.box.addEventListener("click", (e) => this.click(e));
    this.box.addEventListener("submit", (e) => this.submit(e));
    this.box.addEventListener("input", (e) => {
      const k = e.target.getAttribute && e.target.getAttribute("data-draft");
      if (k) this.drafts[k] = e.target.value;
    });
    this.box.addEventListener("change", (e) => {
      const k = e.target.getAttribute && e.target.getAttribute("data-draft");
      if (k) this.drafts[k] = e.target.value;
    });
    document.addEventListener("jojo:lang", () => { this.lastList = ""; this.render(); });
    C.onRoles(() => this.render());
    C.onChange(() => this.ready());
    this.ready();
  },

  // the panel opens once the reader is known to be on the team
  ready() {
    if (!this.section) return;
    this.section.hidden = !C.me.admin;
    if (!C.me.admin) return;
    if (!this.started) {
      this.started = true;
      this.count();
      this.load();
      this.claimNames();
      if (this.q && location.hash === "#users") setTimeout(() => this.section.scrollIntoView(), 0);
    }
    this.render();
  },

  async count() {
    const { F, db } = C;
    const get = F.getCountFromServer || F.getCount;
    if (!get) return;
    try { this.total = (await get(F.collection(db, "users"))).data().count; } catch (e) { this.total = null; }
    this.render();
  },

  /* Names from before names/ (one name, one reader): every name gets its holder, the
     reader who registered first with it. Once a visit; one read per name. */
  async everyone() {
    const { F, db } = C;
    const snap = await F.getDocs(F.query(F.collection(db, "users"), F.orderBy("createdAt"), F.limit(2000)));
    return snap.docs.map((d) => Object.assign({ uid: d.id }, d.data({ serverTimestamps: "estimate" })));
  },
  async claimNames() {
    const { F, db } = C;
    this.claims = this.claims || {};
    try {
      if (sessionStorage.getItem("jojo-names-claimed") === C.me.user.uid) return;
    } catch (e) { /* storage off */ }
    try {
      const all = await this.everyone();
      const first = {};
      all.forEach((u) => { const k = C.nameKey(u.name || ""); if (u.name && !first[k]) first[k] = u.uid; });
      for (const k of Object.keys(first)) {
        const snap = await F.getDoc(F.doc(db, "names", k));
        if (snap.exists()) { this.claims[k] = snap.data().uid; continue; }
        try { await F.setDoc(F.doc(db, "names", k), { uid: first[k] }); this.claims[k] = first[k]; }
        catch (e) { console.warn("[people] name", k, e); }
      }
      try { sessionStorage.setItem("jojo-names-claimed", C.me.user.uid); } catch (e) { /* storage off */ }
    } catch (e) { console.warn("[people] names", e); }
    if (this.filter === "dupes") this.load(); else this.render();
  },

  async byIds(ids) {
    const { F, db } = C;
    ids = [...new Set(ids)].filter((x) => UID_RE.test(x)).slice(0, 300);
    const out = [];
    for (let i = 0; i < ids.length; i += 30) {
      const snap = await F.getDocs(F.query(F.collection(db, "users"), F.where(F.documentId(), "in", ids.slice(i, i + 30))));
      snap.docs.forEach((d) => out.push(Object.assign({ uid: d.id }, d.data({ serverTimestamps: "estimate" }))));
    }
    return out.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  },

  async load(more) {
    const { F, db } = C;
    const gen = ++this.gen;
    if (!more) { this.rows = null; this.cursor = null; this.more = false; this.render(); }
    let rows = [];
    try {
      if (this.q) {
        rows = await this.find(this.q);
      } else if (this.filter === "all") {
        const parts = [F.collection(db, "users"), F.orderBy("createdAt", "desc")];
        if (more && this.cursor) parts.push(F.startAfter(this.cursor));
        parts.push(F.limit(PAGE));
        const snap = await F.getDocs(F.query(...parts));
        rows = snap.docs.map((d) => Object.assign({ uid: d.id }, d.data({ serverTimestamps: "estimate" })));
        if (gen !== this.gen) return;
        this.cursor = snap.docs.length ? snap.docs[snap.docs.length - 1] : this.cursor;
        this.more = snap.docs.length === PAGE;
      } else if (this.filter === "team") {
        rows = await this.byIds(Object.keys(C.team() || C.roles.team || {}));
      } else if (this.filter === "writers") {
        rows = await this.byIds([...(C.roles.writers || [])]);
      } else if (this.filter === "supporters") {
        rows = await this.byIds(Object.keys(C.supporters));
      } else if (this.filter === "dupes") {
        // readers sharing a name (from before names/): the holder first, then the others
        const all = await this.everyone();
        const groups = {};
        all.forEach((u) => { const k = C.nameKey(u.name || ""); (groups[k] = groups[k] || []).push(u); });
        const keys = Object.keys(groups).filter((k) => groups[k].length > 1);
        for (const k of keys) {
          if (!(k in (this.claims || {}))) {
            try { const snap = await F.getDoc(F.doc(db, "names", k)); this.claims = this.claims || {}; this.claims[k] = snap.exists() ? snap.data().uid : null; } catch (e) { /* unknown */ }
          }
        }
        rows = keys.sort().flatMap((k) => groups[k]);
      } else if (this.filter === "sanctioned") {
        const ids = Object.keys(C.bans()).filter((uid) => C.isBanned(uid)).concat(Object.keys(C.mutes()).filter((uid) => C.isMuted(uid)));
        rows = await this.byIds(ids);
      }
    } catch (e) {
      console.warn("[people] readers", e);
      if (gen !== this.gen) return;
      this.rows = this.rows || [];
      this.error = C.errorText(e);
      this.render();
      return;
    }
    if (gen !== this.gen) return;
    this.error = "";
    this.rows = more ? (this.rows || []).concat(rows) : rows;
    this.render();
  },

  // by account id, or names that start with the words typed (as typed and capitalized)
  async find(q) {
    const { F, db } = C;
    const found = new Map();
    if (UID_RE.test(q) && q.length >= 10) {
      const snap = await F.getDoc(F.doc(db, "users", q));
      if (snap.exists()) found.set(q, Object.assign({ uid: q }, snap.data({ serverTimestamps: "estimate" })));
    }
    const variants = [...new Set([q, q.charAt(0).toUpperCase() + q.slice(1), q.toLowerCase()])];
    for (const v of variants) {
      const snap = await F.getDocs(F.query(F.collection(db, "users"), F.orderBy("name"), F.startAt(v), F.endAt(v + ""), F.limit(20)));
      snap.docs.forEach((d) => found.set(d.id, Object.assign({ uid: d.id }, d.data({ serverTimestamps: "estimate" }))));
    }
    return [...found.values()];
  },

  search(q) {
    this.q = String(q || "").trim().slice(0, 128);
    this.open = null;
    this.load();
  },

  async click(e) {
    const f = e.target.closest("[data-filter]");
    if (f) {
      this.filter = f.getAttribute("data-filter");
      this.q = "";
      this.input.value = "";
      this.open = null;
      this.load();
      return;
    }
    const btn = e.target.closest("[data-u]");
    if (!btn) return;
    const act = btn.getAttribute("data-u"), uid = btn.getAttribute("data-uid");
    const row = (this.rows || []).filter((r) => r.uid === uid)[0];
    if (act === "more") { this.load(true); return; }
    if (!row) return;
    if (act === "cancel") { this.open = null; this.render(); return; }
    if (["mute", "ban", "makemod", "makedeputy", "removemod", "resetname", "support", "unsupport"].indexOf(act) >= 0) {
      this.open = { uid, act };
      this.render();
      const first = this.box.querySelector(".user-form select, .user-form input, .user-form button");
      if (first) first.focus();
      return;
    }
    if (act === "unmute" || act === "unban") {
      await this.run(btn, () => C.liftSanction(act.slice(2), uid), act === "unban" ? "users.unbanned" : "users.unmuted");
    }
  },

  async submit(e) {
    const form = e.target.closest && e.target.closest("form[data-user-form]");
    if (!form) return;
    e.preventDefault();
    const uid = form.getAttribute("data-uid"), act = form.getAttribute("data-act-kind");
    const row = (this.rows || []).filter((r) => r.uid === uid)[0];
    if (!row) return;
    const btn = form.querySelector("[type=submit]");
    if (act === "makemod" || act === "makedeputy") {
      const on = C.rankOf(uid) > 0; // a member moved between the two roles
      await this.run(btn, () => C.addModerator(uid, act === "makedeputy" ? "deputy" : "moderator"), on ? "team.changed" : act === "makedeputy" ? "team.addedDeputy" : "team.added");
      return;
    }
    if (act === "resetname") {
      await this.run(btn, () => C.resetName(uid), "users.nameResetNow");
      setTimeout(() => this.load(), 300); // the row with the new name
      return;
    }
    if (act === "removemod") { await this.run(btn, () => C.removeModerator(uid), "team.removed"); return; }
    if (act === "support") { await this.run(btn, () => C.giveSupport(uid, +form.elements.term.value), "support.given"); return; }
    if (act === "unsupport") { await this.run(btn, () => C.endSupport(uid), "support.ended"); return; }
    const reason = String(form.elements.reason.value || "").trim();
    if (reason.length < 3) { C.toast(t("ban.reasonNeeded")); form.elements.reason.focus(); return; }
    const hours = +form.elements.term.value;
    await this.run(btn, () => C.applySanction(act, uid, row.name, reason, hours), act === "ban" ? "users.bannedNow" : "users.mutedNow");
    delete this.drafts[uid + ":" + act + ":reason"];
  },

  async run(btn, job, done) {
    btn.disabled = true;
    try {
      await job();
      this.open = null;
      C.toast(t(done));
      if (this.filter === "team" || this.filter === "sanctioned" || this.filter === "supporters") setTimeout(() => this.load(), 300);
    } catch (err) { C.toast(C.errorText(err)); }
    btn.disabled = false;
    this.render();
  },

  formHTML(r) {
    const act = this.open.act, key = r.uid + ":" + act;
    let inner;
    if (act === "mute" || act === "ban") {
      const terms = C.termsOf(act);
      const term = this.drafts[key + ":term"] || String(C.usualTerm(act));
      inner = '<legend>' + esc(t(act === "ban" ? "c.banAsk" : "c.muteAsk", { name: r.name || "" })) + "</legend>" +
        '<p class="c-hint">' + esc(C.banWhat(act)) + "</p>" +
        '<label class="check">' + esc(t("ban.term")) + ' <select name="term" data-draft="' + esc(key) + ':term">' +
        terms.map((h) => '<option value="' + h + '"' + (String(h) === term ? " selected" : "") + ">" + esc(C.termText(h)) + "</option>").join("") + "</select></label>" +
        '<label class="user-reason">' + esc(t("ban.reasonLabel")) + ' <input name="reason" maxlength="300" autocomplete="off" data-draft="' + esc(key) + ':reason" value="' + esc(this.drafts[key + ":reason"] || "") + '"></label>';
    } else if (act === "support") {
      const term = this.drafts[key + ":term"] || String(SUPPORT_TERMS[0]);
      inner = '<legend>' + esc(t(C.isSupporter(r.uid) ? "support.prolongAsk" : "support.giveAsk", { name: r.name || "" })) + "</legend>" +
        '<p class="c-hint">' + esc(t("support.giveWhat")) + "</p>" +
        '<label class="check">' + esc(t("ban.term")) + ' <select name="term" data-draft="' + esc(key) + ':term">' +
        SUPPORT_TERMS.map((m) => '<option value="' + m + '"' + (String(m) === term ? " selected" : "") + ">" + esc(m ? C.plural("support.months", m) : t("support.forever")) + "</option>").join("") + "</select></label>";
    } else if (act === "unsupport") {
      inner = '<legend>' + esc(t("support.endAsk", { name: r.name || "" })) + "</legend>";
    } else if (act === "resetname") {
      inner = '<legend>' + esc(t("users.nameResetAsk", { name: r.name || "" })) + "</legend>" +
        '<p class="c-hint">' + esc(t("users.nameResetWhat")) + "</p>";
    } else {
      const ask = act === "makedeputy" ? "team.makeDeputyAsk" : act === "removemod" ? "team.removeAsk" : C.rankOf(r.uid) ? "team.toModeratorAsk" : "team.makeAsk";
      inner = '<legend>' + esc(t(ask, { name: r.name || "" })) + "</legend>";
    }
    return '<form class="user-form c-report" data-user-form data-uid="' + esc(r.uid) + '" data-act-kind="' + act + '"><fieldset>' + inner + "</fieldset>" +
      '<div class="c-form-row"><button class="btn ' + (act === "ban" || act === "resetname" ? "btn-danger" : "btn-primary") + ' btn-sm" type="submit">' + esc(t(act === "support" && C.isSupporter(r.uid) ? "support.prolong" : "users.do." + act)) + "</button>" +
      '<button class="btn btn-quiet btn-sm" type="button" data-u="cancel" data-uid="' + esc(r.uid) + '">' + esc(t("auth.cancel")) + "</button></div></form>";
  },

  rowHTML(r) {
    const self = C.me.user && r.uid === C.me.user.uid;
    const rank = C.rankOf(r.uid); // 0 for a reader
    const stories = (C.roles.stories || {})[r.uid] || 0;
    const sub = [];
    if (r.createdAt) sub.push(sinceText(r.createdAt));
    sub.push(C.plural("profile.storiesN", stories));
    const gift = C.supporters[r.uid];
    if (gift) sub.push(gift.until == null ? t("support.markForever") : t(C.isSupporter(r.uid) ? "support.markUntil" : "support.markOver", { date: longDate(C.millis(gift.until)) }));
    const flags = [];
    const holder = this.filter === "dupes" && this.claims ? this.claims[C.nameKey(r.name || "")] : undefined;
    if (holder && holder !== r.uid) flags.push(t("users.nameElse"));
    if (holder && holder === r.uid) sub.push(t("users.nameHolder"));
    if (r.nameOff) flags.push(t("users.nameReset"));
    if (C.isBanned(r.uid)) flags.push(t("users.banned") + " · " + C.untilText(C.bans()[r.uid]));
    if (C.isMuted(r.uid)) flags.push(t("users.muted") + " · " + C.untilText(C.mutes()[r.uid]));
    const b = (act, key) => '<button class="c-act c-mod" type="button" data-u="' + act + '" data-uid="' + esc(r.uid) + '">' + esc(t(key)) + "</button>";
    let acts = "";
    if (!self) {
      if (!rank) {
        if (!C.isMuted(r.uid)) acts += b("mute", "c.mute"); else if (C.mayLift(C.mutes()[r.uid])) acts += b("unmute", "c.unmute");
        if (!C.isBanned(r.uid)) acts += b("ban", "c.ban"); else if (C.mayLift(C.bans()[r.uid])) acts += b("unban", "c.unban");
      }
      if (C.canModerate(r.uid) && rank < 3 && !r.nameOff) acts += b("resetname", "users.nameResetAct");
      if (C.me.owner && rank < 3 && !C.isBanned(r.uid)) {
        if (rank !== 1) acts += b("makemod", rank ? "team.toModerator" : "team.make");
        if (rank !== 2) acts += b("makedeputy", "team.makeDeputy");
        if (rank) acts += b("removemod", "team.remove");
      }
      // the supporter mark is the owner's to give, also to the team
      if (C.me.owner) {
        const on = C.isSupporter(r.uid);
        if (!on || gift.until != null) acts += b("support", on ? "support.prolong" : "support.give");
        if (gift) acts += b("unsupport", "support.end");
      }
    }
    return '<li class="user-row">' + C.avatarHTML(r) +
      '<div class="user-main"><p class="user-top"><a class="user-name" href="' + C.profileHref(r.uid) + '">' + esc(r.name || "—") + "</a>" + C.roleMark(r.uid) +
      (self ? '<span class="c-you">' + esc(t("c.you")) + "</span>" : "") + "</p>" +
      '<p class="user-sub">' + esc(sub.join(" · ")) + "</p>" +
      (flags.length ? '<p class="user-flags">' + flags.map((f) => '<span class="user-flag">' + esc(f) + "</span>").join("") + "</p>" : "") +
      (acts ? '<div class="c-actions">' + acts + "</div>" : "") +
      (this.open && this.open.uid === r.uid ? this.formHTML(r) : "") + "</div></li>";
  },

  render() {
    if (!this.box || !C.me.admin) return;
    this.box.querySelector("[data-users-go]").textContent = t("users.find");
    this.input.placeholder = t("users.searchHint");
    this.box.querySelector("[data-users-filters]").setAttribute("aria-label", t("users.filters"));
    this.box.querySelector("[data-users-filters]").innerHTML = FILTERS.map((f) =>
      '<button class="chip" type="button" data-filter="' + f + '" aria-pressed="' + (!this.q && this.filter === f) + '">' + esc(t("users.f." + f)) + "</button>").join("");
    this.box.querySelector("[data-users-total]").textContent = this.total != null ? t("users.total", { n: this.total }) : "";
    let list;
    if (!this.rows) list = '<p class="lede">…</p>';
    else if (this.error) list = '<p class="form-error">' + esc(this.error) + "</p>";
    else if (!this.rows.length) list = '<p class="lede">' + esc(t(this.q ? "users.notFound" : this.filter === "dupes" ? "users.emptyDupes" : "users.empty")) + "</p>";
    else {
      list = (this.q ? '<p class="form-note">' + esc(t("users.found", { q: this.q })) + "</p>" : "") +
        '<ul class="user-list">' + this.rows.map((r) => this.rowHTML(r)).join("") + "</ul>" +
        (this.more && !this.q && this.filter === "all" ? '<button class="btn btn-quiet btn-sm" type="button" data-u="more">' + esc(t("users.more")) + "</button>" : "");
    }
    if (list !== this.lastList) {
      const focused = document.activeElement && this.box.contains(document.activeElement) ? document.activeElement.getAttribute("data-draft") : null;
      this.box.querySelector("[data-users-list]").innerHTML = list;
      this.lastList = list;
      if (focused) { const el = this.box.querySelector('[data-draft="' + focused + '"]'); if (el) el.focus(); }
    }
  }
};

export function start(ctx) {
  C = ctx;
  profile.start();
  panel.start();
}
