/*
 * JoJo ING — recorded voices. Loaded by community.js when they are needed:
 *   - messages.html: voice messages of up to a minute (js/messages.js draws them);
 *   - a reader's story page: its author reads it aloud, a moderator takes a recording down;
 *   - add.html#voices: the team listens to recordings before everyone can.
 *
 * The sound goes to the Worker (cloudflare/voice-worker.js, address in config.js). Firestore
 * keeps voiceSends/{story} (what was sent and decided) and voices/{story} (the approved
 * recording, which js/listen.js plays); a voice message is a message with "voice" seconds.
 */

export const DM_SECS = 60;            // the same in firestore.rules (dmContent)
const STORY_SECS = 45 * 60;           // and in voiceSent
const MIN_STORY = 5;
const MAX_FILE = 30 * 1024 * 1024;    // STORY_BYTES in the Worker
/* Why a recording is not accepted: the same list in firestore.rules (voiceReasons). */
export const REASONS = ["quality", "text", "abuse", "rights", "spam", "other"];

const fail = (code) => Object.assign(new Error(code), { code: "jojo/voice" + code });
const SAYS = { email: "Email", blocked: "Blocked", mutual: "Mutual", pause: "Pause", size: "File", sound: "File" };

export const clock = (s) => Math.floor(Math.max(0, s) / 60) + ":" + String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0");

/* ---------- Recording ---------- */

// AAC in MP4 first: every browser plays it, while iPhones do not always play WebM.
const KINDS = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"];
export const canRecord = () => !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

/* Starts the microphone. → { secs(), paused, pause(), resume(), stop() → { blob, secs }, cancel() };
   tick() is called a few times a second, full() when the time is up or the microphone is gone. */
export async function record({ most, bits, tick, full }) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch (e) { throw fail(e && (e.name === "NotFoundError" || e.name === "NotReadableError") ? "NoMic" : "Mic"); }
  const off = () => stream.getTracks().forEach((x) => x.stop());
  let rec;
  try {
    const mimeType = KINDS.find((k) => MediaRecorder.isTypeSupported(k));
    rec = new MediaRecorder(stream, Object.assign({ audioBitsPerSecond: bits }, mimeType ? { mimeType } : {}));
  } catch (e) { off(); throw fail("Mic"); }
  const parts = [];
  let done = 0, since = Date.now(), ended = false, lock = null, asked = false;
  const secs = () => Math.min(most, (done + (since ? Date.now() - since : 0)) / 1000);
  const stopped = new Promise((resolve) => { rec.onstop = resolve; });
  rec.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
  const hold = () => { if (since) { done += Date.now() - since; since = 0; } };
  const over = () => { if (!ended && !asked) { asked = true; full(); } };
  // a call or another app can take the microphone away: keep what was recorded
  stream.getTracks().forEach((x) => { x.onended = over; });
  rec.onerror = over;
  // the phone must not fall asleep in the middle of a story
  const wake = () => { if (navigator.wakeLock && !document.hidden && !ended) navigator.wakeLock.request("screen").then((l) => { lock = l; if (ended) l.release(); }, () => {}); };
  document.addEventListener("visibilitychange", wake);
  wake();
  const timer = setInterval(() => { tick(); if (secs() >= most) over(); }, 250);
  const end = async () => {
    if (!ended) {
      ended = true;
      hold();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
      if (lock) lock.release().catch(() => {});
      if (rec.state !== "inactive") rec.stop(); else if (!parts.length) { off(); return; }
      await Promise.race([stopped, new Promise((r) => setTimeout(r, 3000))]);
      off();
    }
  };
  rec.start(1000);
  return {
    secs,
    get paused() { return rec.state === "paused"; },
    pause() { if (rec.state === "recording") { rec.pause(); hold(); } },
    resume() { if (rec.state === "paused") { rec.resume(); since = Date.now(); } },
    async stop() {
      await end();
      const type = String((parts[0] && parts[0].type) || rec.mimeType || "").split(";")[0];
      const blob = new Blob(parts, { type: type.replace("video/", "audio/") });
      if (!blob.size) throw fail("NoMic");
      return { blob, secs: Math.max(1, Math.min(most, Math.round(done / 1000))) };
    },
    cancel() { end().catch(() => {}); }
  };
}

/* ---------- A file from the author's device ---------- */

const word = (b, i, s) => [...s].every((c, n) => b[i + n] === c.charCodeAt(0));
function soundType(b) {
  if (word(b, 4, "ftyp")) return "audio/mp4";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "audio/webm";
  if (word(b, 0, "OggS")) return "audio/ogg";
  if (b[0] === 0xff && (b[1] & 0xe6) === 0xe2) return "audio/mpeg";
  return "";
}
/* Leaves out what phones and programs write next to the sound: names, notes, the place. */
export function withoutTags(b) {
  while (word(b, 0, "ID3") && b.length > 10) {
    b = b.subarray(Math.min(b.length, 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127)) + (b[5] & 16 ? 10 : 0)));
  }
  if (b.length > 128 && word(b, b.length - 128, "TAG")) b = b.subarray(0, b.length - 128);
  if (!word(b, 4, "ftyp")) return b;
  b = b.slice();
  const view = new DataView(b.buffer);
  (function boxes(from, to) {
    for (let i = from; i + 8 <= to;) {
      let size = view.getUint32(i), head = 8;
      if (size === 1 && i + 16 <= to) { size = view.getUint32(i + 8) * 2 ** 32 + view.getUint32(i + 12); head = 16; }
      if (size === 0) size = to - i;
      if (size < head || i + size > to) return;
      if (word(b, i + 4, "moov") || word(b, i + 4, "trak")) boxes(i + head, i + size);
      else if (["udta", "meta", "uuid"].some((n) => word(b, i + 4, n))) {
        "free".split("").forEach((c, n) => { b[i + 4 + n] = c.charCodeAt(0); }); // the same size, so the sound stays where it was
        b.fill(0, i + head, i + size);
      }
      i += size;
    }
  })(0, b.length);
  return b;
}
function lengthOf(url) {
  return new Promise((resolve, reject) => {
    const a = new Audio();
    a.preload = "metadata";
    // recordings made by a browser do not say how long they are until their end is asked for
    a.onloadedmetadata = () => { if (Number.isFinite(a.duration)) resolve(a.duration); else a.currentTime = 1e7; };
    a.ondurationchange = () => { if (a.readyState && Number.isFinite(a.duration)) resolve(a.duration); };
    a.onerror = () => reject(fail("File"));
    setTimeout(() => reject(fail("File")), 15000);
    a.src = url;
  });
}
async function fromFile(file) {
  if (!file || file.size > MAX_FILE) throw fail("File");
  const bytes = withoutTags(new Uint8Array(await file.arrayBuffer()));
  const type = soundType(bytes);
  if (!type) throw fail("File");
  const blob = new Blob([bytes], { type }), url = URL.createObjectURL(blob);
  const secs = Math.round(await lengthOf(url).catch((e) => { URL.revokeObjectURL(url); throw e; }));
  if (secs < MIN_STORY || secs > STORY_SECS) { URL.revokeObjectURL(url); throw fail(secs < MIN_STORY ? "Short" : "Long"); }
  return { blob, secs, url };
}

export function start(C) {
  const { F, db, me, t, esc, site, toast, errorText } = C;

  /* A request to the Worker, with proof of the site (App Check) and of the reader. */
  async function ask(path, options) {
    const o = options || {};
    const [check, token] = await Promise.all([site.botCheck ? site.botCheck().catch(() => "") : "", me.user.getIdToken()]);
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
    console.warn("[voice]", r.status, said.error);
    throw fail(SAYS[said.error] || (r.status === 404 ? "Gone" : "Down"));
  }
  const tell = (path, data) => ask(path, { type: "application/json", body: JSON.stringify(data) });
  const drop = (data) => tell("/drop", data);
  const sound = async (path) => URL.createObjectURL(await (await ask(path, { method: "GET" })).blob());

  /* ---------- Voice messages (js/messages.js) ---------- */

  const dm = {
    /* May a voice message go to this conversation? The rules answer without saying more. */
    async allowed(chat) {
      try { await F.getDoc(F.doc(db, "dmVoice", chat)); } catch (e) { throw e && e.code === "permission-denied" ? fail("Mutual") : e; }
    },
    send: (chat, id, blob) => ask("/dm/" + chat + "/" + id, { type: blob.type, body: blob }),
    load: (chat, id) => sound("/dm/" + chat + "/" + id)
  };

  /* ---------- The story page: its author's panel ---------- */

  const panel = document.querySelector("[data-voice-panel]");
  let tale = null;       // the open reader's story: { id, uid }
  let voiced = null;     // voices/{story}: its approved recording
  let rec = null, draft = null, busy = false, downing = false, drawn = "", bar = null;
  const mine = () => C.mySends()[tale.id] || null;
  const free = () => { if (draft) URL.revokeObjectURL(draft.url); draft = null; };
  const reasons = () => '<label>' + esc(t("voice.whyAsk")) + ' <select name="reason">' +
    REASONS.map((r) => '<option value="' + r + '">' + esc(t("voice.why." + r)) + "</option>").join("") + "</select></label>";

  /* community.js says which story is open and what its recording is. */
  function open(nextTale, nextVoiced) {
    if ((tale && tale.id) !== (nextTale && nextTale.id)) { if (rec) { rec.cancel(); rec = null; } free(); downing = false; }
    tale = nextTale;
    voiced = nextVoiced;
    render();
  }

  function panelHTML() {
    const b = (act, key, cls) => '<button class="btn ' + (cls || "btn-quiet") + ' btn-sm" type="button" data-voice-act="' + act + '"' + (busy ? " disabled" : "") + ">" + esc(t(key)) + "</button>";
    if (me.user.uid !== tale.uid) {
      if (!C.canModerate(tale.uid) || !voiced) return "";
      return downing ? '<form data-voice-down>' + reasons() + '<p class="photo-acts"><button class="btn btn-danger btn-sm" type="submit">' + esc(t("voice.takeDown")) + "</button>" + b("keep", "auth.cancel") + "</p></form>"
        : '<p class="photo-acts">' + b("down", "voice.takeDown") + "</p>";
    }
    if (!C.api) return "";
    const s = mine();
    let html = "<h2>" + esc(t("voice.title")) + "</h2>";
    if (!me.verified) return html + '<p class="field-hint">' + esc(t("voice.err.email")) + "</p>";
    if (me.banned) return "";
    if (draft) {
      return html + '<p class="field-hint">' + esc(t("voice.previewHint", { time: clock(draft.secs) })) + "</p>" +
        '<audio controls preload="metadata" src="' + esc(draft.url) + '"></audio>' +
        '<p class="photo-acts">' + b("send", busy ? "voice.sending" : "voice.sendCheck", "btn-primary") + b("discard", "voice.discard") + "</p>";
    }
    if (rec) return html + '<p class="field-hint">' + esc(t("voice.recordingHint")) + "</p>";
    const says = s ? C.says(s) : "";
    const has = voiced || (s && s.status === "wait");
    html += (says ? '<p class="photo-says" data-voice-says="' + esc(s.status) + '">' + esc(says) + "</p>" : "") +
      '<p class="field-hint">' + esc(t("voice.lead")) + "</p>" +
      '<p class="photo-acts">' + (canRecord() ? b("record", has ? "voice.again" : "voice.record", has ? "" : "btn-primary") : "") +
      '<label class="btn btn-quiet btn-sm photo-pick">' + esc(t("voice.pick")) +
      '<input class="visually-hidden" type="file" data-voice-file accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/ogg,audio/webm,.mp3,.m4a,.ogg"' + (busy ? " disabled" : "") + "></label>" +
      (s && s.status === "wait" ? b("withdraw", "photo.withdraw") : "") + (voiced ? b("remove", "voice.remove") : "") + "</p>";
    return html;
  }

  function render() {
    renderQueue();
    if (!panel) return;
    if (rec && (!me.user || !tale || me.user.uid !== tale.uid)) { rec.cancel(); rec = null; }
    const html = me.user && tale ? panelHTML() : "";
    panel.hidden = !html;
    if (html !== drawn) { panel.innerHTML = html; drawn = html; }
    drawBar();
  }

  // the bar stays on the screen while the author scrolls through the text and reads
  function drawBar() {
    if (!rec) { if (bar) { bar.remove(); bar = null; } return; }
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "player rec-bar";
      bar.setAttribute("role", "region");
      bar.innerHTML = '<span class="rec-dot" aria-hidden="true"></span><span class="player-at" dir="ltr"></span>' +
        '<button class="btn btn-quiet btn-sm" type="button" data-voice-act="pause"></button>' +
        '<button class="btn btn-primary btn-sm" type="button" data-voice-act="done"></button>' +
        '<button class="btn btn-quiet btn-sm" type="button" data-voice-act="cancel"></button>';
      bar.addEventListener("click", act);
      document.body.appendChild(bar);
    }
    bar.setAttribute("aria-label", t("voice.recording"));
    bar.classList.toggle("is-paused", rec.paused);
    bar.querySelector(".player-at").textContent = clock(rec.secs());
    bar.querySelector('[data-voice-act="pause"]').textContent = t(rec.paused ? "voice.goOn" : "listen.pause");
    bar.querySelector('[data-voice-act="done"]').textContent = t("voice.done");
    bar.querySelector('[data-voice-act="cancel"]').textContent = t("auth.cancel");
  }

  async function finish() {
    const r = rec;
    if (!r) return;
    rec = null;
    try {
      const got = await r.stop();
      if (got.secs < MIN_STORY) throw fail("Short");
      free();
      draft = Object.assign(got, { url: URL.createObjectURL(got.blob) });
    } catch (e) { toast(errorText(e)); }
    render();
    panel.scrollIntoView({ block: "center" });
  }

  /* One step that waits for the network; the buttons are off meanwhile. */
  async function step(job, done) {
    if (busy) return;
    busy = true;
    render();
    try {
      await job();
      if (done) toast(t(done));
    } catch (e) { toast(errorText(e)); }
    busy = false;
    render();
  }

  async function sendDraft() {
    const { id: story, uid } = tale, { blob, secs } = draft;
    if (blob.size > MAX_FILE) throw fail("Long");
    const { id } = await (await ask("/story/" + story, { type: blob.type, body: blob })).json();
    try {
      await F.setDoc(F.doc(db, "voiceSends", story), { uid, id, secs, status: "wait", reason: "", by: "", at: F.serverTimestamp() });
    } catch (e) { drop({ uid, story, id }).catch(() => {}); throw e; }
    free();
    C.refresh();
  }

  /* Deletes every recording of a story and what was decided about them. */
  async function removeAll(story, uid) {
    const refs = ["voices", "voiceSends"].map((c) => F.doc(db, c, story));
    const there = (await Promise.all(refs.map((r) => F.getDoc(r).catch(() => null)))).map((s) => !!s && s.exists());
    if (!there[0] && !there[1]) return;
    const mark = await C.voiceMark(story, false);
    await drop({ uid, story });
    const batch = F.writeBatch(db);
    refs.forEach((r, i) => { if (there[i]) batch.delete(r); });
    mark(batch);
    await batch.commit();
    C.voicesChanged(story);
  }

  // the team's decisions go with an entry in the log, named by the time the recording's document had
  async function decided(batch, action, coll, story, uid, note) {
    const [now, tale] = await Promise.all([F.getDoc(F.doc(db, coll, story)), F.getDoc(F.doc(db, "tales", story))]);
    C.logTeam(batch, action, story, { uid, name: tale.exists() ? tale.data().title : "", note }, C.stampKey("voice", story, now.exists() ? now.data().at : 0));
  }
  async function takeDown(story, uid, reason) {
    await drop({ uid, story });
    const sent = F.doc(db, "voiceSends", story);
    const known = (await F.getDoc(sent)).exists(); // the author may have taken back a newer one
    const mark = await C.voiceMark(story, false);
    const batch = F.writeBatch(db);
    await decided(batch, "voiceoff", "voices", story, uid, reason);
    batch.delete(F.doc(db, "voices", story));
    mark(batch);
    if (known) batch.update(sent, { status: "off", reason, by: me.user.uid, at: F.serverTimestamp() });
    await batch.commit();
    downing = false;
    C.voicesChanged(story);
  }

  function act(e) {
    const btn = e.target.closest("[data-voice-act]");
    if (!btn || !tale) return;
    const what = btn.getAttribute("data-voice-act");
    if (what === "record") step(async () => {
      document.dispatchEvent(new CustomEvent("jojo:hush")); // js/listen.js stops: it would be recorded too
      const on = tale.id;
      const r = await record({ most: STORY_SECS, bits: 64000, tick: drawBar, full: finish });
      if (!tale || tale.id !== on || !me.user) { r.cancel(); return; }
      rec = r;
    });
    else if (what === "pause" && rec) { if (rec.paused) rec.resume(); else rec.pause(); drawBar(); }
    else if (what === "done") finish();
    else if (what === "cancel" && rec) { if (rec.secs() < 10 || confirm(t("voice.discardAsk"))) { if (rec) rec.cancel(); rec = null; render(); } }
    else if (what === "discard") { if (confirm(t("voice.discardAsk"))) { free(); render(); } }
    else if (what === "send") step(sendDraft, "voice.sent");
    else if (what === "withdraw") step(async () => {
      const s = mine(), story = tale.id;
      await drop({ uid: s.uid, story, id: s.id });
      await F.deleteDoc(F.doc(db, "voiceSends", story));
      C.refresh();
    }, "voice.withdrawn");
    else if (what === "remove") { if (confirm(t("voice.removeAsk"))) step(() => removeAll(tale.id, tale.uid), "voice.removed"); }
    else if (what === "down" || what === "keep") { downing = what === "down"; render(); }
  }
  if (panel) {
    panel.addEventListener("click", act);
    panel.addEventListener("change", (e) => {
      if (!e.target.matches("[data-voice-file]")) return;
      const file = e.target.files[0];
      e.target.value = "";
      if (file) step(async () => { const got = await fromFile(file); free(); draft = got; });
    });
    panel.addEventListener("submit", (e) => {
      e.preventDefault();
      const reason = e.target.elements.reason.value;
      step(() => takeDown(tale.id, tale.uid, reason), "voice.downDone");
    });
    window.addEventListener("beforeunload", (e) => { if (rec || draft) e.preventDefault(); });
  }

  /* ---------- add.html#voices: recordings waiting for a moderator ---------- */

  const box = document.querySelector("[data-voices]");
  const tales = {};  // story id → tales/{id}, null if it is gone
  const sounds = {}; // recording id → blob: address, null if it is gone
  let asking = "", shown = "";

  function rowHTML(s) {
    const x = tales[s.story], url = sounds[s.id];
    if (!(s.story in tales)) {
      tales[s.story] = undefined;
      F.getDoc(F.doc(db, "tales", s.story)).then((d) => { tales[s.story] = d.exists() ? d.data() : null; render(); }, () => {});
    }
    const b = (what, key, cls) => '<button class="btn ' + cls + ' btn-sm" type="button" data-vq="' + what + '" data-id="' + esc(s.story) + '">' + esc(t(key)) + "</button>";
    return '<li class="report-item voice-item" data-story="' + esc(s.story) + '"><p><a href="story.html#tale-' + esc(s.story) + '" target="_blank" rel="noopener">' + esc(x ? x.title : x === null ? t("voice.storyGone") : "…") + "</a></p>" +
      '<p class="report-where">' + esc((x ? x.authorName + " · " + t("lang." + x.lang) + " · " : "") + clock(s.secs) + " · " + C.fullTime(C.millis(s.at))) + "</p>" + // (a time that does not tick: drawing again would stop the sound)
      (url ? '<audio controls src="' + esc(url) + '"></audio>' : url === null ? '<p class="report-text">' + esc(t("voice.err.play")) + "</p>" : "") +
      (asking === s.story
        ? '<form data-vq-refuse="' + esc(s.story) + '">' + reasons() + '<p class="report-actions"><button class="btn btn-danger btn-sm" type="submit">' + esc(t("photo.refuse")) + "</button>" + b("cancel", "auth.cancel", "btn-quiet") + "</p></form>"
        : '<p class="report-actions">' + (url ? b("approve", "photo.approve", "btn-primary") : b("load", "voice.load", "btn-primary")) + b("ask", "photo.refuse", "btn-quiet") + "</p>") + "</li>";
  }
  function renderQueue() {
    if (!box) return;
    box.closest("section").hidden = !me.admin;
    const list = me.admin ? C.waiting() : [];
    const html = !me.admin ? "" : !list ? '<p class="lede">…</p>' : !list.length ? '<p class="lede">' + esc(t("voice.queueEmpty")) + "</p>"
      : '<ul class="report-list">' + list.slice().sort((a, b) => C.millis(a.at) - C.millis(b.at)).map(rowHTML).join("") + "</ul>";
    if (html !== shown) { box.innerHTML = html; shown = html; }
  }
  async function decide(button, job, done) {
    button.disabled = true;
    try {
      await job();
      asking = "";
      if (done) { toast(t(done)); C.refresh(); }
    } catch (e) { toast(errorText(e)); }
    button.disabled = false;
    render();
  }
  if (box) {
    const of = (story) => (C.waiting() || []).find((s) => s.story === story);
    box.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-vq]");
      if (!btn) return;
      const what = btn.getAttribute("data-vq"), s = of(btn.getAttribute("data-id"));
      if (what === "load" && s) decide(btn, async () => {
        try { sounds[s.id] = await sound("/wait/" + s.uid + "/" + s.story + "/" + s.id); } catch (err) { if (err.code !== "jojo/voiceGone") throw err; sounds[s.id] = null; }
      });
      else if (what === "approve" && s) decide(btn, async () => {
        await tell("/approve", { uid: s.uid, story: s.story, id: s.id });
        const mark = await C.voiceMark(s.story, true); // the headphones on the story's card
        const batch = F.writeBatch(db);
        await decided(batch, "voiceok", "voiceSends", s.story, s.uid);
        mark(batch);
        batch.set(F.doc(db, "voices", s.story), { uid: s.uid, id: s.id, secs: s.secs, at: F.serverTimestamp() });
        batch.update(F.doc(db, "voiceSends", s.story), { status: "ok", reason: "", by: me.user.uid, at: F.serverTimestamp() });
        await batch.commit();
      }, "voice.approved");
      else { asking = what === "ask" && s ? s.story : ""; render(); const pick = box.querySelector("select"); if (pick) pick.focus(); }
    });
    box.addEventListener("submit", (e) => {
      e.preventDefault();
      const s = of(e.target.getAttribute("data-vq-refuse")), reason = e.target.elements.reason.value;
      if (s) decide(e.target.querySelector("[type=submit]"), async () => {
        await drop({ uid: s.uid, story: s.story, id: s.id });
        const batch = F.writeBatch(db);
        await decided(batch, "voiceno", "voiceSends", s.story, s.uid, reason);
        batch.update(F.doc(db, "voiceSends", s.story), { status: "no", reason, by: me.user.uid, at: F.serverTimestamp() });
        await batch.commit();
      }, "voice.refused");
    });
  }

  document.addEventListener("jojo:lang", render);
  C.onChange(render);
  render();
  return { dm, drop, open, removeAll, dropMine: () => drop({ uid: me.user.uid }) };
}
