/*
 * Private messages on messages.html, loaded by community.js once Firebase is up.
 *
 * - messages.html: the reader's conversations (dms where members has them), newest first.
 * - messages.html#with-<uid>: the conversation with that reader (opened from their profile);
 *   it is created with the first message.
 * - messages.html#case-<a_b>: for the team, a conversation with an open flag (dmCases).
 *
 * Every message is checked by js/filter.js twice: in the sender's browser before sending (a
 * warning, and a flag for the team when they send it anyway) and in the receiver's browser when
 * it arrives (a flag if the sender's check said nothing, and rude messages start hidden).
 * firestore.rules (match /dms, /dmFlags, /dmCases, /dmBlocks) enforces who may do what.
 */
import { check, WARN, BLUR } from "./filter.js?v=dev";

const MAX = 1000;
const PACE_MS = 2100;          // the rules allow a message every 2 s
const NEW_CHAT_MS = 61000;     // and a new conversation a minute
const NEW_AFTER = 24 * 3600e3; // readers start conversations a day after signing up
const SHOWN = 200;             // messages of a conversation read at a time
const UID_RE = /^[A-Za-z0-9]{1,128}$/;
const ID_RE = /^[A-Za-z0-9]{20}$/;
const KEEP_DAYS = 30;          // messages are deleted 30 days after sending (firestore.rules, firebase/ttl.md)
const KEEP_MS = KEEP_DAYS * 86400e3;
const REPORT_REASONS = ["abuse", "threat", "sexual", "spam", "other"];

export function start(ctx) {
  const { F, db, me, t, esc, toast, errorText, relTime, millis, fullTime, site, watch, avatarHTML, roleMark, profileHref } = ctx;
  const box = document.querySelector("[data-dm]");
  if (!box) return;

  let chatId = "", other = "", asTeam = false;
  let msgs = null, stopMsgs = null;   // null while loading, false when it failed
  let chat;                           // the open conversation's document: undefined loading, null none yet
  let stopChat = null;
  let blocks = null;                  // uids this reader blocked
  let warned = null;                  // { text, cats } when the sender was warned and may send anyway
  let reporting = "";                 // the message whose report form is open
  let busy = false, draft = "", sendError = ""; // sendError survives redraws
  const shownAnyway = new Set();      // hidden messages the reader chose to see
  const people = {};                  // uid → profile, null if gone
  const flaggedHere = new Set();      // messages this browser already flagged

  const pairId = (a, b) => (a < b ? a + "_" + b : b + "_" + a);
  const otherOf = (c) => (c.members || []).find((u) => u !== me.user.uid) || "";
  const canWrite = () => me.user && me.verified && !me.banned && !me.muted && me.profile;

  function person(uid) {
    if (!UID_RE.test(uid || "")) return null;
    if (!(uid in people)) {
      people[uid] = undefined;
      F.getDoc(F.doc(db, "users", uid)).then((s) => { people[uid] = s.exists() ? s.data() : null; render(); },
        () => { people[uid] = null; render(); });
    }
    return people[uid];
  }
  const nameOf = (uid) => { const p = person(uid); return p ? p.name : p === null ? t("dm.gone") : "…"; };

  /* ---------- Which conversation the address asks for ---------- */

  function route() {
    if (!me.known) return;
    const w = /^#with-([A-Za-z0-9]{1,128})$/.exec(location.hash);
    const c = /^#case-([A-Za-z0-9]{1,128}_[A-Za-z0-9]{1,128})$/.exec(location.hash);
    let next = "", nextOther = "", team = false;
    if (me.user && w && w[1] !== me.user.uid) { next = pairId(me.user.uid, w[1]); nextOther = w[1]; }
    else if (me.user && c) {
      next = c[1];
      const [a, b] = next.split("_");
      team = me.admin && a !== me.user.uid && b !== me.user.uid;
      nextOther = a === me.user.uid ? b : b === me.user.uid ? a : "";
    }
    if (next === chatId && team === asTeam) { render(); return; }
    chatId = next; other = nextOther; asTeam = team;
    msgs = null; chat = undefined; warned = null; reporting = ""; draft = ""; sendError = "";
    if (stopMsgs) { stopMsgs(); stopMsgs = null; }
    if (stopChat) { stopChat(); stopChat = null; }
    if (chatId) {
      stopChat = watch(F.doc(db, "dms", chatId), (snap) => {
        chat = snap.exists() ? Object.assign({ id: chatId }, snap.data({ serverTimestamps: "estimate" })) : null;
        if (chat && !msgs) openMsgs();
        if (!chat) { msgs = []; }
        markRead();
        render();
      }, (e) => {
        // a conversation that does not exist yet is not readable either (no members to check)
        if (e && e.code === "permission-denied" && !asTeam) { chat = null; msgs = []; render(); return; }
        console.warn("[dm] conversation", e); chat = null; msgs = false; render();
      });
    }
    render();
  }

  function openMsgs() {
    const q = F.query(F.collection(db, "dms", chatId, "msgs"), F.orderBy("createdAt", "asc"), F.limitToLast(SHOWN));
    stopMsgs = watch(q, (snap) => {
      msgs = snap.docs.filter((d) => ID_RE.test(d.id)).map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })));
      checkIncoming();
      markRead();
      render();
    }, (e) => { console.warn("[dm] messages", e); msgs = false; render(); });
  }

  /* ---------- The receiver's own check ---------- */

  function found(m) { return m._cats || (m._cats = check(m.text)); }
  function incoming(m) { return me.user && m.uid !== me.user.uid; }

  // A message the sender's check said nothing about, but this one finds something in, goes to the
  // team: from an old or changed browser, or with words added to the list since.
  function checkIncoming() {
    if (asTeam || !msgs || !chat) return;
    msgs.filter((m) => incoming(m) && !m.cleared && !(m.flags || []).length && !flaggedHere.has(m.id) && found(m).length)
      .forEach((m) => {
        flaggedHere.add(m.id);
        writeFlag(m, found(m), "auto", "").catch((e) => {
          if (e && e.code !== "permission-denied") flaggedHere.delete(m.id); // already flagged by this reader: fine
        });
      });
  }

  function writeFlag(m, cats, source, reason, batch) {
    const own = !batch;
    batch = batch || F.writeBatch(db);
    batch.set(F.doc(db, "dmFlags", m.id + "_" + me.user.uid), {
      chat: chatId, msg: m.id, uid: m.uid, to: m.uid === me.user.uid ? other : me.user.uid,
      text: m.text, cats, source, reason, by: me.user.uid, at: F.serverTimestamp()
    });
    batch.set(F.doc(db, "dmCases", chatId), { at: F.serverTimestamp() });
    return own ? batch.commit() : batch;
  }

  function markRead() {
    if (asTeam || !chat || !me.user || document.visibilityState !== "visible") return;
    const mine = millis((chat.read || {})[me.user.uid]);
    if (chat.lastFrom !== me.user.uid && millis(chat.lastAt) > mine) {
      F.updateDoc(F.doc(db, "dms", chatId), { ["read." + me.user.uid]: F.serverTimestamp() }).catch(() => {});
    }
  }

  /* ---------- Drawing ---------- */

  function render() {
    if (!me.known) { box.innerHTML = '<p class="discussion-placeholder">' + esc(t("c.loading")) + "</p>"; return; }
    if (!me.user) {
      box.innerHTML = '<div class="dm-empty"><p>' + esc(t("dm.signin")) + '</p><button class="btn btn-primary" type="button" data-act="signin">' + esc(t("auth.signin")) + "</button></div>";
      return;
    }
    if (!me.verified) {
      box.innerHTML = '<div class="dm-empty"><p>' + esc(t("dm.verify")) + '</p><button class="btn btn-primary" type="button" data-act="verify">' + esc(t("auth.verifyOpen")) + "</button></div>";
      return;
    }
    box.classList.toggle("is-open", !!chatId);
    box.classList.toggle("is-team", asTeam);
    const keep = box.querySelector("[data-dm-text]");
    const focus = keep && document.activeElement === keep;
    box.innerHTML = '<aside class="dm-list" aria-labelledby="dm-list-title"><h2 id="dm-list-title">' + esc(t("dm.listTitle")) + "</h2>" + listHTML() + "</aside>" +
      '<section class="dm-chat" aria-live="polite">' + chatHTML() + "</section>";
    const area = box.querySelector("[data-dm-text]");
    if (area) { area.value = draft; if (focus) { area.focus(); area.setSelectionRange(draft.length, draft.length); } }
    const scroller = box.querySelector(".dm-msgs");
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }

  const fresh = (ts) => Date.now() - millis(ts) < KEEP_MS; // older ones wait for deletion: not shown

  function listHTML() {
    const list = (ctx.dmChats() || []).filter((c) => fresh(c.lastAt)).slice().sort((a, b) => millis(b.lastAt) - millis(a.lastAt));
    if (ctx.dmChats() === null) return '<p class="dm-none">' + esc(t("c.loading")) + "</p>";
    const only = !!(me.profile && me.profile.dmFollowsOnly === true);
    const keep = '<p class="dm-keep">' + esc(t("dm.keep", { n: KEEP_DAYS })) + "</p>" +
      '<label class="dm-only"><input type="checkbox" data-dm-only' + (only ? " checked" : "") + "> " + esc(t("dm.followsOnly")) + "</label>";
    if (!list.length) return '<p class="dm-none">' + esc(t("dm.none")) + "</p>" + keep;
    return keep + '<ul class="dm-chats">' + list.map((c) => {
      const uid = otherOf(c);
      const p = person(uid);
      const unread = c.lastFrom !== me.user.uid && millis(c.lastAt) > millis((c.read || {})[me.user.uid]);
      const preview = BLUR.some((k) => check(c.last).indexOf(k) >= 0) ? t("dm.hiddenShort") : c.last || "";
      return '<li><a class="dm-chat-link' + (c.id === chatId ? " is-current" : "") + (unread ? " is-unread" : "") + '" href="#with-' + esc(uid) + '"' +
        (c.id === chatId ? ' aria-current="true"' : "") + ">" + avatarHTML(Object.assign({ uid }, p || {})) +
        '<span class="dm-chat-main"><span class="dm-chat-name">' + esc(nameOf(uid)) + "</span>" +
        '<span class="dm-chat-last">' + (c.lastFrom === me.user.uid ? esc(t("dm.you")) + " " : "") + esc(preview) + "</span></span>" +
        '<span class="dm-chat-when">' + esc(relTime(millis(c.lastAt))) + (unread ? '<span class="dm-dot" aria-label="' + esc(t("dm.unread")) + '"></span>' : "") + "</span></a></li>";
    }).join("") + "</ul>";
  }

  function chatHTML() {
    if (!chatId) return '<div class="dm-pick"><p>' + esc(t("dm.pick")) + "</p></div>";
    if (asTeam) return teamHTML();
    const p = person(other);
    const blocked = blocks && blocks[other];
    const head = '<header class="dm-head"><a class="dm-back" href="messages.html" aria-label="' + esc(t("dm.back")) + '">‹</a>' +
      avatarHTML(Object.assign({ uid: other }, p || {})) +
      '<div class="dm-head-name"><a href="' + esc(profileHref(other)) + '">' + esc(nameOf(other)) + "</a>" + roleMark(other) + "</div>" +
      '<button class="btn btn-quiet btn-sm" type="button" data-dm-act="block">' + esc(t(blocked ? "dm.unblock" : "dm.block")) + "</button></header>" +
      (p && p.dmFollowsOnly === true && !me.admin ? '<p class="dm-team-note">' + esc(t("dm.theyFollowOnly")) + "</p>" : "");
    if (p === null) return head + '<p class="dm-none">' + esc(t("dm.goneText")) + "</p>";
    let body;
    if (chat === undefined || msgs === null) body = '<p class="dm-none">' + esc(t("c.loading")) + "</p>";
    else if (msgs === false) body = '<p class="dm-none">' + esc(t("dm.loadFail")) + "</p>";
    else if (!msgs.length) body = '<p class="dm-none dm-start">' + esc(t("dm.startHint", { name: nameOf(other) })) + "</p>";
    else body = msgs.filter((m) => fresh(m.createdAt)).map(msgHTML).join("");
    return head + '<div class="dm-msgs">' + body + "</div>" + composerHTML(blocked);
  }

  function msgHTML(m) {
    const mine = !incoming(m);
    const cats = Array.from(new Set((m.flags || []).concat(found(m))));
    const rude = !m.cleared && cats.some((k) => BLUR.indexOf(k) >= 0);
    let inner;
    if (rude && !mine && !shownAnyway.has(m.id)) {
      inner = '<p class="dm-hidden">' + esc(t("dm.hidden")) + ' <button class="link-btn" type="button" data-dm-act="show" data-id="' + esc(m.id) + '">' + esc(t("dm.show")) + "</button></p>";
    } else {
      inner = String(m.text).split(/\n+/).map((line) => "<p>" + site.linkHTML(line) + "</p>").join("");
    }
    const when = millis(m.createdAt);
    let tools = "";
    if (!mine) tools = '<button class="c-act" type="button" data-dm-act="report" data-id="' + esc(m.id) + '">' + esc(t("c.report")) + "</button>";
    if (mine && cats.length && !m.cleared) tools = '<span class="dm-flagnote" title="' + esc(t("dm.flaggedMineTip")) + '">' + esc(t("dm.flaggedMine")) + "</span>";
    return '<div class="dm-msg' + (mine ? " is-mine" : "") + (rude ? " is-rude" : "") + '" data-msg="' + esc(m.id) + '"><div class="dm-bubble">' + inner + "</div>" +
      '<div class="dm-meta"><time datetime="' + esc(new Date(when).toISOString()) + '" title="' + esc(fullTime(when)) + '">' + esc(relTime(when)) + "</time>" + tools + "</div>" +
      (reporting === m.id ? reportHTML(m) : "") + "</div>";
  }

  function reportHTML(m) {
    return '<form class="dm-report" data-dm-report="' + esc(m.id) + '"><p class="dm-report-title">' + esc(t("dm.reportTitle")) + "</p>" +
      REPORT_REASONS.map((r, i) => '<label class="dm-reason"><input type="radio" name="reason" value="' + r + '"' + (i ? "" : " checked") + "> " + esc(t("dm.reason." + r)) + "</label>").join("") +
      '<div class="field"><label for="dm-note">' + esc(t("dm.reportNote")) + '</label><input id="dm-note" name="note" maxlength="200" autocomplete="off"></div>' +
      '<div class="c-form-row"><button class="btn btn-quiet btn-sm" type="button" data-dm-act="noreport">' + esc(t("auth.cancel")) + "</button>" +
      '<button class="btn btn-primary btn-sm" type="submit">' + esc(t("dm.reportSend")) + "</button></div></form>";
  }

  function composerHTML(blocked) {
    if (blocked) return '<p class="dm-note">' + esc(t("dm.youBlocked")) + "</p>";
    if (me.banned) return '<p class="dm-note">' + esc(t("c.banned")) + "</p>";
    if (me.muted) return '<p class="dm-note">' + esc(t("dm.muted")) + "</p>";
    if (!chat && me.profile && !me.admin && Date.now() - millis(me.profile.createdAt) < NEW_AFTER) return '<p class="dm-note">' + esc(t("dm.tooNew")) + "</p>";
    const warn = warned ? '<div class="dm-warn" role="alert"><p><b>' + esc(t("dm.warnTitle")) + "</b> " +
      esc(t("dm.warnText", { what: warned.cats.filter((k) => WARN.indexOf(k) >= 0).map((k) => t("dm.cat." + k)).join(", ") })) + "</p>" +
      '<p class="dm-warn-note">' + esc(t(warned.cats.indexOf("personal") >= 0 && warned.cats.length === 1 ? "dm.warnPersonal" : "dm.warnTeam")) + "</p>" +
      '<div class="c-form-row"><button class="btn btn-quiet btn-sm" type="button" data-dm-act="edit">' + esc(t("dm.warnEdit")) + "</button>" +
      '<button class="btn btn-sm btn-danger" type="button" data-dm-act="anyway">' + esc(t("dm.warnSend")) + "</button></div></div>" : "";
    return warn + '<form class="dm-compose" data-dm-form novalidate><label class="visually-hidden" for="dm-text">' + esc(t("dm.write")) + "</label>" +
      '<textarea id="dm-text" data-dm-text rows="2" maxlength="' + MAX + '" placeholder="' + esc(t("dm.placeholder")) + '"></textarea>' +
      '<button class="btn btn-primary" type="submit">' + esc(t("dm.send")) + "</button></form>" +
      '<p class="form-error" role="alert" data-dm-error>' + esc(sendError) + "</p>";
  }

  /* ---------- The team's view of a flagged conversation ---------- */

  function teamHTML() {
    const [a, b] = chatId.split("_");
    const flags = (ctx.dmFlags() || []).filter((f) => f.chat === chatId);
    const flagged = new Set(flags.map((f) => f.msg));
    let body;
    if (msgs === null || chat === undefined) body = '<p class="dm-none">' + esc(t("c.loading")) + "</p>";
    else if (msgs === false || !chat) body = '<p class="dm-none">' + esc(t("dm.caseClosed")) + "</p>";
    else body = msgs.map((m) => {
      const cats = Array.from(new Set((m.flags || []).concat(found(m))));
      const isFlag = flagged.has(m.id);
      return '<div class="dm-msg' + (m.uid === a ? "" : " is-mine") + (isFlag ? " is-flagged" : "") + '" data-msg="' + esc(m.id) + '">' +
        '<p class="dm-who">' + esc(nameOf(m.uid)) + "</p>" +
        '<div class="dm-bubble">' + String(m.text).split(/\n+/).map((line) => "<p>" + esc(line) + "</p>").join("") + "</div>" +
        '<div class="dm-meta"><span>' + esc(fullTime(millis(m.createdAt))) + "</span>" +
        cats.map((k) => '<span class="dm-cat dm-cat-' + esc(k) + '">' + esc(t("dm.cat." + k)) + "</span>").join("") +
        (m.cleared ? '<span class="dm-cat">' + esc(t("dm.cleared")) + "</span>" : "") +
        (isFlag ? '<button class="c-act c-mod" type="button" data-dm-act="fine" data-id="' + esc(m.id) + '">' + esc(t("dm.fine")) + "</button>" +
          '<button class="c-act c-mod" type="button" data-dm-act="remove" data-id="' + esc(m.id) + '">' + esc(t("dm.remove")) + "</button>" : "") +
        "</div></div>";
    }).join("");
    return '<header class="dm-head dm-head-team"><a class="dm-back" href="add.html#reports" aria-label="' + esc(t("dm.back")) + '">‹</a>' +
      '<div class="dm-head-name"><a href="' + esc(profileHref(a)) + '">' + esc(nameOf(a)) + "</a> ↔ " +
      '<a href="' + esc(profileHref(b)) + '">' + esc(nameOf(b)) + "</a></div>" +
      '<button class="btn btn-quiet btn-sm" type="button" data-dm-act="close">' + esc(t("dm.closeCase")) + "</button></header>" +
      '<p class="dm-team-note">' + esc(t("dm.teamNote")) + "</p>" +
      '<div class="dm-msgs">' + body + "</div>" +
      '<p class="dm-team-tools"><a class="btn btn-quiet btn-sm" href="add.html?user=' + encodeURIComponent(a) + '#users">' + esc(t("dm.manage", { name: nameOf(a) })) + "</a>" +
      '<a class="btn btn-quiet btn-sm" href="add.html?user=' + encodeURIComponent(b) + '#users">' + esc(t("dm.manage", { name: nameOf(b) })) + "</a></p>";
  }

  /* ---------- Sending ---------- */

  async function send(text, cats) {
    const uid = me.user.uid;
    const p = me.profile;
    const now = F.serverTimestamp();
    const last = millis(p.lastDmAt);
    if (last && Date.now() - last < PACE_MS) throw { code: "dm/pace" };
    const batch = F.writeBatch(db);
    const ref = F.doc(F.collection(db, "dms", chatId, "msgs"));
    const expireAt = F.Timestamp.fromMillis(Date.now() + KEEP_MS); // the TTL policy deletes it then
    const preview = text.replace(/\s+/g, " ").slice(0, 120);
    const userStamp = { lastDmAt: now };
    if (!chat) {
      const lastChat = millis(p.lastChatAt);
      if (lastChat && Date.now() - lastChat < NEW_CHAT_MS) throw { code: "dm/newPace", n: Math.ceil((lastChat + NEW_CHAT_MS - Date.now()) / 1000) };
      batch.set(F.doc(db, "dms", chatId), { members: [uid, other].sort(), lastAt: now, lastFrom: uid, last: preview, read: { [uid]: now }, expireAt });
      userStamp.lastChatAt = now;
    } else {
      batch.update(F.doc(db, "dms", chatId), { lastAt: now, lastFrom: uid, last: preview, ["read." + uid]: now, expireAt });
    }
    batch.set(ref, { uid, text, createdAt: now, flags: cats, expireAt });
    batch.update(F.doc(db, "users", uid), userStamp);
    if (cats.length) writeFlag({ id: ref.id, uid, text }, cats, "auto", "", batch);
    await batch.commit();
  }

  function fail(text) { sendError = text; render(); }
  async function submit() {
    const text = draft.replace(/\r\n?/g, "\n").trim();
    if (!text) return;
    if (text.length > MAX) { fail(t("dm.tooLong", { n: MAX })); return; }
    if (site.countLinks(text) > site.maxLinks) { fail(t("c.tooManyLinks", { n: site.maxLinks })); return; }
    if (site.countLinks(text) && !me.admin && Date.now() - millis(me.profile.createdAt) < site.linksAfter) { fail(t("c.linksNew")); return; }
    const cats = check(text);
    if (!(warned && warned.text === text) && cats.some((k) => WARN.indexOf(k) >= 0)) { warned = { text, cats }; render(); return; }
    busy = true;
    try {
      const wasNew = !chat;
      await send(text, cats);
      draft = ""; warned = null;
      // the conversation could not be watched before it existed: start again now that it does
      if (wasNew) { chatId = ""; route(); }
      render();
    } catch (e) {
      if (e && e.code === "dm/pace") fail(t("dm.pace"));
      else if (e && e.code === "dm/newPace") fail(t("dm.newPace", { n: e.n }));
      else if (e && e.code === "permission-denied") fail(t(person(other) && person(other).dmFollowsOnly === true ? "dm.refusedFollow" : "dm.refused"));
      else fail(errorText(e));
    } finally {
      busy = false;
    }
  }

  /* ---------- Messages older than 30 days ---------- */

  // The TTL policy (firebase/ttl.md) deletes them on Google's side. Until it is set up, or if it
  // lags, the reader's browser deletes what is older in their conversations, once a day.
  let cleaned = false;
  async function cleanUp() {
    if (cleaned || !me.user || ctx.dmChats() === null) return;
    cleaned = true;
    const key = "jojo-dm-clean-" + me.user.uid;
    try { if (Date.now() - Number(localStorage.getItem(key) || 0) < 86400e3) return; } catch (e) { /* private mode */ }
    const cutoff = F.Timestamp.fromMillis(Date.now() - KEEP_MS - 3600e3);
    try {
      for (const c of ctx.dmChats()) {
        const old = await F.getDocs(F.query(F.collection(db, "dms", c.id, "msgs"), F.where("createdAt", "<", cutoff), F.limit(200)));
        await Promise.all(old.docs.map((d) => F.deleteDoc(d.ref)));
        if (millis(c.lastAt) < cutoff.toMillis() && old.size < 200) await F.deleteDoc(F.doc(db, "dms", c.id));
      }
      try { localStorage.setItem(key, String(Date.now())); } catch (e) { /* private mode */ }
    } catch (e) {
      console.warn("[dm] clean-up", e);
    }
  }

  /* ---------- The team's decisions ---------- */

  async function teamFine(msgId) {
    await ctx.dmDismiss(chatId, msgId);
    toast(t("dm.fineDone"));
  }
  async function teamRemove(msgId) {
    // the message goes first: the rules let the team delete it only while the case is open
    await F.deleteDoc(F.doc(db, "dms", chatId, "msgs", msgId));
    await ctx.dmDismiss(chatId, msgId, null, true);
    toast(t("dm.removeDone"));
  }

  /* ---------- Events ---------- */

  box.addEventListener("input", (e) => {
    if (e.target.matches("[data-dm-text]")) {
      draft = e.target.value;
      if (warned && warned.text !== draft.trim()) { warned = null; render(); }
      if (sendError) { sendError = ""; const line = box.querySelector("[data-dm-error]"); if (line) line.textContent = ""; }
    }
  });
  box.addEventListener("change", async (e) => {
    const box2 = e.target.closest("[data-dm-only]");
    if (!box2 || !me.user) return;
    box2.disabled = true;
    try {
      await F.updateDoc(F.doc(db, "users", me.user.uid), { dmFollowsOnly: box2.checked });
      toast(t(box2.checked ? "dm.followsOnlyOn" : "dm.followsOnlyOff"));
    } catch (err) {
      box2.checked = !box2.checked;
      toast(errorText(err));
    } finally {
      box2.disabled = false;
    }
  });
  box.addEventListener("keydown", (e) => {
    if (e.target.matches("[data-dm-text]") && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!busy) submit();
    }
  });
  box.addEventListener("submit", async (e) => {
    e.preventDefault();
    const report = e.target.closest("[data-dm-report]");
    if (report) {
      const m = (msgs || []).find((x) => x.id === report.getAttribute("data-dm-report"));
      if (!m) return;
      const reason = report.elements.reason.value;
      const note = report.elements.note.value.replace(/\s+/g, " ").trim().slice(0, 200);
      const btn = report.querySelector("[type=submit]");
      btn.disabled = true;
      try {
        await writeFlag(m, found(m), "report", reason + (note ? ": " + note : ""));
        flaggedHere.add(m.id);
        reporting = "";
        toast(t("dm.reportDone"));
      } catch (err) {
        toast(err && err.code === "permission-denied" ? t("dm.reportTwice") : errorText(err));
      } finally {
        btn.disabled = false;
        render();
      }
      return;
    }
    if (e.target.closest("[data-dm-form]") && !busy) submit();
  });
  box.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-dm-act]");
    if (!btn) return;
    const act = btn.getAttribute("data-dm-act");
    const id = btn.getAttribute("data-id");
    if (act === "show") { shownAnyway.add(id); render(); return; }
    if (act === "report") { reporting = id; render(); return; }
    if (act === "noreport") { reporting = ""; render(); return; }
    if (act === "edit") { warned = null; render(); const a = box.querySelector("[data-dm-text]"); if (a) a.focus(); return; }
    if (act === "anyway") { if (!busy) submit(); return; }
    btn.disabled = true;
    try {
      if (act === "block") {
        const next = Object.assign({}, blocks || {});
        const on = !next[other];
        if (on) next[other] = true; else delete next[other];
        await F.setDoc(F.doc(db, "dmBlocks", me.user.uid), { uids: next });
        blocks = next;
        toast(t(on ? "dm.blocked" : "dm.unblocked"));
      } else if (act === "fine") await teamFine(id);
      else if (act === "remove") await teamRemove(id);
      else if (act === "close") {
        await ctx.dmCloseCase(chatId);
        toast(t("dm.closeDone"));
        location.href = "add.html#reports";
      }
    } catch (err) {
      toast(errorText(err));
    } finally {
      btn.disabled = false;
      render();
    }
  });

  let watchedBlocks = "";
  function onChange() {
    if (me.user && watchedBlocks !== me.user.uid) {
      watchedBlocks = me.user.uid;
      watch(F.doc(db, "dmBlocks", me.user.uid), (snap) => {
        blocks = snap.exists() && snap.data().uids && typeof snap.data().uids === "object" ? snap.data().uids : {};
        render();
      }, () => { blocks = {}; });
    }
    if (!me.user) { watchedBlocks = ""; cleaned = false; }
    route();
    cleanUp();
  }
  window.addEventListener("hashchange", route);
  document.addEventListener("visibilitychange", markRead);
  document.addEventListener("jojo:lang", render);
  ctx.onChange(onChange);
  onChange();
}
