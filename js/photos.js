/*
 * JoJo ING — readers' own profile photos. Loaded by community.js when a reader
 * sends or removes a photo, and on add.html for the team's queue (#photos).
 *
 * The browser cuts a square from the picture and shrinks it to a small JPEG drawn
 * anew, so the place and time it was taken never leave the device. The file goes to the
 * Worker (cloudflare/photos-worker.js, address in config.js); photos/{uid} in
 * Firestore keeps what a moderator decided. An approved photo is the avatar
 * "photo" with the address /api/photos/<uid>/<id>.jpg (photoURL).
 */

const SIDE = 320;
const TYPES = /^image\/(jpeg|png|webp|gif|avif|bmp|heic|heif)$/;
const MAX_FILE = 25 * 1024 * 1024;
const PAUSE = 61e3; // the rules and the Worker take one photo a minute

/* What may be wrong with a photo: the same list in firestore.rules (photoReasons). */
export const REASONS = ["indecent", "person", "rights", "spam", "other"];

const fail = (code) => Object.assign(new Error(code), { code: "jojo/photo" + code });
const ERRORS = { email: "Email", blocked: "Blocked", pause: "Pause", size: "File", picture: "File" };

const dataURL = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

async function picture(file) {
  if (self.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (e) { /* an older browser: try <img> */ }
  }
  const img = new Image();
  img.src = await dataURL(file);
  await img.decode();
  return img;
}

/* { blob, url }: the square that will be sent, and the same as a data: address to show it. */
export async function shrink(file) {
  if (!file || (file.type && !TYPES.test(file.type)) || file.size > MAX_FILE) throw fail("File");
  let img;
  try { img = await picture(file); } catch (e) { throw fail("File"); }
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const side = Math.min(w, h);
  if (side < 100) throw fail("Small");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff"; // under a transparent picture
  g.fillRect(0, 0, SIDE, SIDE);
  g.imageSmoothingQuality = "high";
  // the middle; on a tall photo a little higher, where the face usually is
  g.drawImage(img, (w - side) / 2, (h - side) * 0.35, side, side, 0, 0, SIDE, SIDE);
  const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.86));
  if (!blob || blob.type !== "image/jpeg") throw fail("File");
  return { blob, url: await dataURL(blob) };
}

export function start(C) {
  const { F, db, me, t, esc, site } = C;
  const ref = (uid) => F.doc(db, "photos", uid);

  /* A request to the Worker, with proof of the site (App Check) and of the reader. */
  async function ask(path, options) {
    const [check, token] = await Promise.all([
      site.botCheck ? site.botCheck().catch(() => "") : "",
      me.user.getIdToken()
    ]);
    const o = options || {};
    let r;
    try {
      r = await fetch(C.api + path, {
        method: o.method || "POST",
        headers: Object.assign({ Authorization: "Bearer " + token, "X-Firebase-AppCheck": check }, o.type ? { "Content-Type": o.type } : {}),
        body: o.body, cache: "no-store"
      });
    } catch (e) { throw fail("Down"); }
    if (r.ok) return r;
    const said = await r.json().catch(() => ({}));
    console.warn("[photos]", r.status, said.error);
    const e = fail(ERRORS[said.error] || "Down");
    e.status = r.status;
    throw e;
  }
  const tell = (path, data) => ask(path, { type: "application/json", body: JSON.stringify(data) });

  /* ---------- The reader ---------- */

  /* Sends the photo to the moderators; the one shown now stays until they decide. */
  async function send(blob) {
    const uid = me.user.uid;
    const now = me.photo;
    if (now && Date.now() - C.millis(now.at) < PAUSE) throw fail("Pause");
    const { id } = await (await ask("", { type: "image/jpeg", body: blob })).json();
    const sent = { id, status: "wait", reason: "", by: "", at: F.serverTimestamp() };
    try {
      if (now) await F.updateDoc(ref(uid), sent);
      else await F.setDoc(ref(uid), Object.assign(sent, { shown: "", googleOff: false }));
    } catch (e) {
      tell("/drop", { uid, id }).catch(() => {});
      throw e;
    }
    return Object.assign({ shown: "", googleOff: false }, now, sent, { at: new Date() });
  }

  /* Takes back the waiting photo. */
  async function withdraw() {
    const now = me.photo;
    await tell("/drop", { uid: me.user.uid, id: now.id });
    const next = { id: "", status: "none", reason: "", by: "" };
    await F.updateDoc(ref(me.user.uid), next);
    return Object.assign({}, now, next);
  }

  /* Deletes every photo the reader sent, also from the profile. */
  async function remove() {
    const uid = me.user.uid;
    const now = me.photo;
    await tell("/drop", { uid });
    const next = { id: "", status: "none", reason: "", by: "", shown: "" };
    const batch = F.writeBatch(db);
    batch.update(ref(uid), next);
    const worn = me.profile && C.isOwnPhoto(me.profile.photoURL);
    const plain = { avatar: C.drawnFor(uid), photoURL: null };
    if (worn) batch.update(F.doc(db, "users", uid), plain);
    await batch.commit();
    if (worn) await C.copyPerson(uid, plain);
    return Object.assign({}, now, next);
  }

  /* ---------- The team ---------- */

  // every decision goes with its entry in the log: the time of the photo's document names it
  async function decided(uid) {
    const [user, known] = await Promise.all([F.getDoc(F.doc(db, "users", uid)), F.getDoc(ref(uid))]);
    return { user, known, log: (batch, action, note) => C.logTeam(batch, action, uid,
      { uid, name: user.exists() ? user.data().name : "", note }, known.exists() ? C.stampKey("photo", uid, known.data().at) : "photo_" + uid + "_0") };
  }

  async function approve(uid, id) {
    const { log } = await decided(uid);
    await tell("/approve", { uid, id });
    const worn = { avatar: "photo", photoURL: C.ownPhoto(uid, id) };
    const batch = F.writeBatch(db);
    log(batch, "photook");
    batch.update(ref(uid), { status: "ok", reason: "", shown: id, by: me.user.uid, at: F.serverTimestamp() });
    batch.update(F.doc(db, "users", uid), worn);
    await batch.commit();
    await C.copyPerson(uid, worn);
  }

  async function refuse(uid, id, reason) {
    const { log } = await decided(uid);
    await tell("/drop", { uid, id });
    const batch = F.writeBatch(db);
    log(batch, "photono", reason);
    batch.update(ref(uid), { status: "no", reason, by: me.user.uid, at: F.serverTimestamp() });
    await batch.commit();
  }

  /* Takes down the photo a reader has now, their own or the one from Google, and closes the reports on it. */
  async function takeDown(uid, reason) {
    const { user, known, log } = await decided(uid);
    const fromGoogle = user.exists() && user.data().avatar === "photo" && !C.isOwnPhoto(user.data().photoURL);
    const before = known.exists() ? known.data() : null;
    if (before) await tell("/drop", { uid });
    const plain = { avatar: C.drawnFor(uid), photoURL: null };
    const batch = F.writeBatch(db);
    log(batch, "photooff", reason);
    batch.set(ref(uid), {
      id: "", status: "off", reason, shown: "", by: me.user.uid, at: F.serverTimestamp(),
      googleOff: fromGoogle || !!(before && before.googleOff)
    });
    batch.update(F.doc(db, "users", uid), plain);
    C.reportsOn(uid).forEach((r) => batch.delete(F.doc(db, "photoReports", r.id)));
    await batch.commit();
    await C.copyPerson(uid, plain);
  }

  /* ---------- add.html#photos: photos waiting for a moderator ---------- */

  const box = document.querySelector("[data-photos]");
  const names = {};    // uid → users/{uid}, null if there is none
  const pictures = {}; // id → data: address, null if it is gone
  let asking = "";     // the uid whose photo is being refused
  let shown = "";

  function load(p) {
    if (!(p.uid in names)) {
      names[p.uid] = undefined;
      F.getDoc(F.doc(db, "users", p.uid)).then((s) => { names[p.uid] = s.exists() ? s.data() : null; render(); }, () => {});
    }
    if (!(p.id in pictures)) {
      pictures[p.id] = undefined;
      ask("/wait/" + p.uid + "/" + p.id + ".jpg", { method: "GET" }).then((r) => r.blob()).then(dataURL)
        .then((url) => { pictures[p.id] = url; render(); }, () => { pictures[p.id] = null; render(); });
    }
  }

  function rowHTML(p) {
    const u = names[p.uid], pic = pictures[p.id];
    const b = (act, key, cls) => '<button class="btn ' + cls + ' btn-sm" type="button" data-photo-act="' + act + '" data-uid="' + esc(p.uid) + '">' + esc(t(key)) + "</button>";
    return '<li class="report-item photo-item">' +
      (pic ? '<img class="photo-big" src="' + esc(pic) + '" alt="' + esc(t("photo.alt", { name: (u && u.name) || "" })) + '">'
        : '<span class="photo-big photo-none">' + esc(pic === null ? t("photo.gone") : "…") + "</span>") +
      '<div class="photo-side"><p><a class="user-name" href="' + C.profileHref(p.uid) + '">' + esc((u && u.name) || "…") + "</a></p>" +
      '<p class="report-where">' + esc(t("photo.sentAt", { when: C.relTime(C.millis(p.at)) })) + "</p>" +
      (asking === p.uid
        ? '<form data-photo-refuse="' + esc(p.uid) + '"><label>' + esc(t("photo.whyAsk")) + ' <select name="reason">' +
          REASONS.map((r) => '<option value="' + r + '">' + esc(t("photo.why." + r)) + "</option>").join("") + "</select></label>" +
          '<p class="report-actions"><button class="btn btn-danger btn-sm" type="submit">' + esc(t("photo.refuse")) + "</button>" + b("cancel", "auth.cancel", "btn-quiet") + "</p></form>"
        : '<p class="report-actions">' + (pic ? b("approve", "photo.approve", "btn-primary") : "") + b("ask", "photo.refuse", "btn-quiet") + "</p>") +
      "</div></li>";
  }

  function render() {
    if (!box) return;
    box.closest("section").hidden = !me.admin;
    if (!me.admin) { box.innerHTML = shown = ""; return; }
    const list = C.waiting();
    let html;
    if (!list) html = '<p class="lede">…</p>';
    else if (!list.length) html = '<p class="lede">' + esc(t("photo.queueEmpty")) + "</p>";
    else {
      list.forEach(load);
      html = '<ul class="report-list">' + list.slice().sort((a, b) => C.millis(a.at) - C.millis(b.at)).map(rowHTML).join("") + "</ul>";
    }
    if (html !== shown) { box.innerHTML = html; shown = html; }
  }

  async function decide(button, job, done) {
    button.disabled = true;
    try {
      await job();
      asking = "";
      C.toast(t(done));
      C.refresh();
    } catch (e) { C.toast(C.errorText(e)); }
    button.disabled = false;
    render();
  }

  if (box) {
    const of = (uid) => (C.waiting() || []).filter((p) => p.uid === uid)[0];
    box.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-photo-act]");
      if (!btn) return;
      const act = btn.getAttribute("data-photo-act"), p = of(btn.getAttribute("data-uid"));
      if (act === "approve" && p) { decide(btn, () => approve(p.uid, p.id), "photo.approved"); return; }
      asking = act === "ask" && p ? p.uid : "";
      render();
      const pick = box.querySelector("select");
      if (pick) pick.focus();
    });
    box.addEventListener("submit", (e) => {
      const form = e.target.closest("[data-photo-refuse]");
      if (!form) return;
      e.preventDefault();
      const p = of(form.getAttribute("data-photo-refuse"));
      if (p) decide(form.querySelector("[type=submit]"), () => refuse(p.uid, p.id, form.elements.reason.value), "photo.refused");
    });
    document.addEventListener("jojo:lang", render);
    C.onChange(render);
    render();
  }

  return { send, withdraw, remove, takeDown, dropAll: () => tell("/drop", { uid: me.user.uid }) };
}
