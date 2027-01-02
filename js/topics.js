/*
 * Club topics on club.html, loaded by community.js once Firebase is up.
 *
 * - club.html#club-<id>: the club's topics (pinned first, then the most recently answered)
 *   and the form for a new one: a title and the first post.
 * - club.html#topic-<id>: the topic itself. Its replies are the comments of the thread
 *   "topic-<id>" (community.js shows them); every reply moves the topic up the list
 *   (lastAt, count), in the same batch as the comment.
 * - The author edits or deletes their topic; the team pins it, hides it or closes it for new
 *   replies (not a topic of someone of their rank or above), and the administrator removes it.
 * firestore.rules (match /topics) enforces all of it; this script only offers what they allow.
 */

const TITLE = [3, 120];
const POST = 4000;
const PACE_MS = 61000; // the rules allow one new topic a minute
const ID_RE = /^[A-Za-z0-9]{20}$/;

export function start(ctx) {
  const { F, db, me, t, esc, toast, errorText, relTime, millis, site, watch, avatarHTML, roleMark, profileHref, thread, plural, canModerate, logTeam } = ctx;
  const box = document.querySelector("[data-club]");
  if (!box) return;
  const listBox = box.querySelector("[data-topics]");
  const newBox = box.querySelector("[data-topic-new]");
  const openBtn = box.querySelector("[data-topic-open]");
  const topicBox = box.querySelector("[data-topic-body]");

  let clubId = "", topics = null, stopList = null;
  let topicId = "", topic, stopTopic = null; // topic: undefined while loading, null if missing
  let writing = false, editing = false, confirming = "", busy = false;
  const drafts = { title: "", text: "", editTitle: "", editText: "" };

  const paragraphs = (text) => String(text || "").split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const canWrite = () => me.user && me.verified && !me.banned && !me.muted && me.profile;

  /* ---------- Which club or topic the address asks for ---------- */

  function route() {
    const club = /^#club-([a-z]+)$/.exec(location.hash);
    const tp = /^#topic-([A-Za-z0-9]{20})$/.exec(location.hash);
    const nextClub = club && site.clubIds().indexOf(club[1]) >= 0 ? club[1] : "";
    if (nextClub !== clubId) {
      clubId = nextClub;
      topics = null;
      writing = false;
      if (stopList) { stopList(); stopList = null; }
      if (clubId) {
        stopList = watch(F.query(F.collection(db, "topics"), F.where("club", "==", clubId)), (snap) => {
          topics = snap.docs.filter((d) => ID_RE.test(d.id)).map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })));
          renderList();
        }, (e) => { console.warn("[topics] list", e); topics = false; renderList(); });
      }
    }
    const nextTopic = tp ? tp[1] : "";
    if (nextTopic !== topicId) {
      topicId = nextTopic;
      topic = undefined;
      editing = false;
      confirming = "";
      thread.topicUid = null;
      thread.topicLocked = false;
      if (stopTopic) { stopTopic(); stopTopic = null; }
      if (topicId) {
        stopTopic = watch(F.doc(db, "topics", topicId), (snap) => {
          topic = snap.exists() ? Object.assign({ id: snap.id }, snap.data({ serverTimestamps: "estimate" })) : null;
          if (topic) {
            thread.topicUid = topic.uid;
            if (thread.topicLocked !== (topic.locked === true)) {
              thread.topicLocked = topic.locked === true;
              thread.renderComposer();
              thread.renderList();
            }
            if (site.clubIds().indexOf(topic.club) >= 0) site.setTopicClub(topicId, topic.club);
          }
          renderTopic();
        }, (e) => { console.warn("[topics] topic", e); topic = null; renderTopic(); });
      }
    }
    render();
  }

  /* ---------- The club's list ---------- */

  function render() {
    renderList();
    renderForm();
    renderTopic();
  }

  function shown(x) { return !x.deleted && (!x.hidden || me.admin); }

  function renderList() {
    if (!clubId || !listBox) return;
    if (topics === null) { listBox.innerHTML = '<li class="c-empty">' + esc(t("topic.listLoading")) + "</li>"; return; }
    if (topics === false) { listBox.innerHTML = '<li class="c-empty">' + esc(t("topic.listFail")) + "</li>"; return; }
    const list = topics.filter(shown).sort((a, b) => (b.pinned === true) - (a.pinned === true) || millis(b.lastAt) - millis(a.lastAt));
    if (!list.length) { listBox.innerHTML = '<li class="c-empty">' + esc(t("topic.listEmpty")) + "</li>"; return; }
    listBox.innerHTML = list.map((x) => {
      const replies = Number(x.count) || 0;
      return '<li class="topic-item' + (x.pinned ? " is-pinned" : "") + (x.hidden ? " is-hidden" : "") + '">' +
        '<a class="topic-link" href="club.html#topic-' + esc(x.id) + '">' + esc(x.title) + "</a>" +
        (x.pinned ? ' <span class="topic-flag">' + esc(t("topic.pinned")) + "</span>" : "") +
        (x.locked ? ' <span class="topic-flag">' + esc(t("topic.lockedFlag")) + "</span>" : "") +
        (x.hidden ? ' <span class="topic-flag topic-flag-hidden">' + esc(t("topic.hiddenFlag")) + "</span>" : "") +
        '<span class="topic-meta"><span>' + esc(x.name || t("topic.someone")) + "</span><span>" +
        esc(replies ? plural("topic.replies", replies) : t("topic.noReplies")) + "</span><span>" + esc(relTime(millis(x.lastAt))) + "</span></span></li>";
    }).join("");
  }

  function renderForm() {
    if (!newBox || !openBtn) return;
    openBtn.hidden = !clubId || writing;
    if (!clubId || !writing) { newBox.innerHTML = ""; return; }
    if (me.user && me.verified && !me.profile) { newBox.innerHTML = '<p class="c-empty">' + esc(t("c.loading")) + "</p>"; return; } // the profile is on its way
    if (!canWrite()) { writing = false; newBox.innerHTML = ""; openBtn.hidden = false; return; }
    if (newBox.querySelector("form")) return; // keep what is typed
    newBox.innerHTML = formHTML("new", drafts.title, drafts.text);
    newBox.querySelector("input").focus();
  }

  function formHTML(kind, title, text) {
    return '<form class="topic-form" data-topic-form="' + kind + '" novalidate>' +
      '<div class="field"><label for="tp-title-' + kind + '">' + esc(t("topic.titleLabel")) + "</label>" +
      '<input id="tp-title-' + kind + '" name="title" type="text" maxlength="' + TITLE[1] + '" autocomplete="off" value="' + esc(title) + '"></div>' +
      '<div class="field"><label for="tp-text-' + kind + '">' + esc(t("topic.textLabel")) + "</label>" +
      '<textarea id="tp-text-' + kind + '" name="text" rows="6" maxlength="' + POST + '">' + esc(text) + "</textarea></div>" +
      '<p class="form-error" role="alert" data-topic-error></p>' +
      '<div class="c-form-row"><button class="btn btn-quiet btn-sm" type="button" data-topic-cancel>' + esc(t("auth.cancel")) + "</button>" +
      '<button class="btn btn-primary btn-sm" type="submit">' + esc(t(kind === "new" ? "topic.create" : "c.save")) + "</button></div></form>";
  }

  /* ---------- One topic ---------- */

  function renderTopic() {
    if (!topicId || !topicBox) return;
    box.classList.toggle("topic-closed", !!topic && (topic.deleted || topic.hidden));
    if (topic === undefined) { topicBox.innerHTML = '<p class="discussion-placeholder">' + esc(t("topic.loading")) + "</p>"; return; }
    if (topic === null) {
      document.title = t("topic.notFound") + " — JoJo ING";
      topicBox.innerHTML = '<h1>' + esc(t("topic.notFound")) + '</h1><p class="club-lead">' + esc(t("topic.notFoundText")) + "</p>";
      return;
    }
    if (topic.hidden && !me.admin) {
      document.title = t("topic.hiddenTitle") + " — JoJo ING";
      topicBox.innerHTML = '<h1>' + esc(t("topic.hiddenTitle")) + '</h1><p class="club-lead">' + esc(t("topic.hiddenText")) + "</p>";
      return;
    }
    if (topic.deleted) {
      document.title = t("topic.deletedTitle") + " — JoJo ING";
      topicBox.innerHTML = '<h1>' + esc(t("topic.deletedTitle")) + '</h1><p class="club-lead">' + esc(t("topic.deletedText")) + "</p>" + confirmHTML() + modHTML();
      return;
    }
    document.title = topic.title + " — JoJo ING";
    if (editing) {
      if (topicBox.querySelector("form[data-topic-form=edit]")) return;
      topicBox.innerHTML = formHTML("edit", drafts.editTitle, drafts.editText);
      topicBox.querySelector("input").focus();
      return;
    }
    const mine = me.user && topic.uid === me.user.uid;
    const author = /^[A-Za-z0-9]{1,128}$/.test(topic.uid || "")
      ? '<a href="' + esc(profileHref(topic.uid)) + '">' + esc(topic.name) + "</a>" + roleMark(topic.uid) : esc(topic.name);
    let actions = "";
    if (mine && canWrite()) actions += '<button class="c-act" type="button" data-topic-act="edit">' + esc(t("c.edit")) + "</button>";
    if (mine) actions += '<button class="c-act" type="button" data-topic-act="delete">' + esc(t("c.delete")) + "</button>";
    topicBox.innerHTML =
      (topic.hidden ? '<p class="topic-note">' + esc(t("topic.hiddenForTeam")) + "</p>" : "") +
      "<h1>" + esc(topic.title) + (topic.pinned ? ' <span class="topic-flag">' + esc(t("topic.pinned")) + "</span>" : "") + (topic.locked ? ' <span class="topic-flag">' + esc(t("topic.lockedFlag")) + "</span>" : "") + "</h1>" +
      '<div class="topic-author">' + avatarHTML(topic) + '<div><span class="author">' + author + "</span>" +
      '<span class="topic-when">' + esc(relTime(millis(topic.createdAt))) + (topic.editedAt ? " · " + esc(t("c.edited")) : "") + "</span></div></div>" +
      '<div class="topic-text">' + paragraphs(topic.text).map((p) => "<p>" + site.linkHTML(p) + "</p>").join("") + "</div>" +
      confirmHTML() +
      (actions ? '<div class="c-actions topic-actions">' + actions + "</div>" : "") + modHTML();
  }

  function confirmHTML() {
    if (!confirming) return "";
    const ask = confirming === "delete" ? "topic.deleteAsk" : "topic.removeAsk";
    return '<div class="c-confirm" role="alert"><span>' + esc(t(ask)) + "</span>" +
      '<button class="btn btn-sm btn-danger" type="button" data-topic-act="yes">' + esc(t(confirming === "delete" ? "c.delete" : "topic.remove")) + "</button>" +
      '<button class="btn btn-sm btn-quiet" type="button" data-topic-act="no">' + esc(t("auth.cancel")) + "</button></div>";
  }

  function modHTML() {
    if (!me.admin || !topic) return "";
    const b = (act, key) => '<button class="c-act c-mod" type="button" data-topic-act="' + act + '">' + esc(t(key)) + "</button>";
    const acts = (topic.deleted ? "" : b("pin", topic.pinned ? "topic.unpin" : "topic.pin") +
      (canModerate(topic.uid) ? b("lock", topic.locked ? "topic.unlock" : "topic.lock") + b("hide", topic.hidden ? "c.unhide" : "c.hide") : "")) +
      (me.owner ? b("remove", "topic.remove") : "");
    return acts ? '<div class="c-actions topic-actions topic-mod">' + acts + "</div>" : "";
  }

  /* ---------- Writing ---------- */

  function check(title, text) {
    if (title.length < TITLE[0] || title.length > TITLE[1]) return t("topic.errTitle");
    if (!text.trim()) return t("topic.errText");
    if (text.length > POST) return t("topic.errLong", { n: POST });
    if (site.countLinks(text) > site.maxLinks) return t("c.tooManyLinks", { n: site.maxLinks });
    if (site.countLinks(text) && !me.admin && me.profile && me.profile.createdAt
      && Date.now() - millis(me.profile.createdAt) < site.linksAfter) return t("c.linksNew");
    return "";
  }

  async function createTopic(form) {
    const title = form.elements.title.value.replace(/\s+/g, " ").trim();
    const text = form.elements.text.value.replace(/\r\n?/g, "\n").trim();
    const err = form.querySelector("[data-topic-error]");
    const problem = check(title, text);
    if (problem) { err.textContent = problem; return; }
    const p = me.profile;
    const last = millis(p.lastTopicAt);
    if (last && Date.now() - last < PACE_MS) { err.textContent = t("topic.errPace", { n: Math.ceil((last + PACE_MS - Date.now()) / 1000) }); return; }
    const uid = me.user.uid;
    const ref = F.doc(F.collection(db, "topics"));
    const now = F.serverTimestamp();
    const batch = F.writeBatch(db);
    batch.set(ref, {
      club: clubId, title, text, uid, name: p.name, avatar: p.avatar, photoURL: p.photoURL == null ? null : p.photoURL,
      createdAt: now, lastAt: now, count: 0, pinned: false, hidden: false, deleted: false
    });
    batch.update(F.doc(db, "users", uid), { lastTopicAt: now });
    await batch.commit();
    drafts.title = drafts.text = "";
    writing = false;
    toast(t("topic.created"));
    location.hash = "#topic-" + ref.id;
  }

  async function saveTopic(form) {
    const title = form.elements.title.value.replace(/\s+/g, " ").trim();
    const text = form.elements.text.value.replace(/\r\n?/g, "\n").trim();
    const err = form.querySelector("[data-topic-error]");
    const problem = check(title, text);
    if (problem) { err.textContent = problem; return; }
    await F.updateDoc(F.doc(db, "topics", topicId), { title, text, editedAt: F.serverTimestamp() });
    editing = false;
    renderTopic();
  }

  box.addEventListener("submit", async (e) => {
    const form = e.target.closest("[data-topic-form]");
    if (!form) return;
    e.preventDefault();
    if (busy) return;
    busy = true;
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      if (form.getAttribute("data-topic-form") === "new") await createTopic(form);
      else await saveTopic(form);
    } catch (err) {
      const line = form.querySelector("[data-topic-error]");
      if (line) line.textContent = errorText(err);
    } finally {
      busy = false;
      btn.disabled = false;
    }
  });

  box.addEventListener("input", (e) => {
    const form = e.target.closest("[data-topic-form]");
    if (!form) return;
    const edit = form.getAttribute("data-topic-form") === "edit";
    drafts[edit ? (e.target.name === "title" ? "editTitle" : "editText") : e.target.name] = e.target.value;
  });

  box.addEventListener("click", async (e) => {
    if (e.target.closest("[data-topic-open]")) {
      if (!me.known) return;
      if (!me.user) { clickAct("signin"); return; }
      if (!me.verified) { clickAct("verify"); return; }
      if (me.banned || me.muted) { toast(t(me.banned ? "c.banned" : "topic.muted")); return; }
      writing = true;
      renderForm();
      return;
    }
    if (e.target.closest("[data-topic-cancel]")) {
      const form = e.target.closest("[data-topic-form]");
      if (form && form.getAttribute("data-topic-form") === "edit") { editing = false; renderTopic(); }
      else { writing = false; drafts.title = drafts.text = ""; renderForm(); }
      return;
    }
    const btn = e.target.closest("[data-topic-act]");
    if (!btn || !topic) return;
    const act = btn.getAttribute("data-topic-act");
    if (act === "edit") { editing = true; drafts.editTitle = topic.title; drafts.editText = topic.text; renderTopic(); return; }
    if (act === "delete" || act === "remove") { confirming = act; renderTopic(); return; }
    if (act === "no") { confirming = ""; renderTopic(); return; }
    btn.disabled = true;
    try {
      const ref = F.doc(db, "topics", topicId);
      if (act === "yes" && confirming === "delete") await F.updateDoc(ref, { deleted: true, title: "", text: "" });
      else if (act === "yes" && confirming === "remove") {
        const club = topic.club;
        const batch = F.writeBatch(db);
        batch.delete(ref);
        logTeam(batch, "topicdel", topicId, { uid: topic.uid, name: topic.title }, "topicdel_" + topicId);
        await batch.commit();
        toast(t("topic.removed"));
        location.hash = "#club-" + club;
      } else if (act === "pin") await F.updateDoc(ref, { pinned: !topic.pinned });
      else if (act === "hide" || act === "lock") {
        const on = act === "hide" ? !topic.hidden : !topic.locked;
        const batch = F.writeBatch(db);
        const log = logTeam(batch, act === "hide" ? (on ? "topichide" : "topicshow") : on ? "lock" : "unlock", topicId, { uid: topic.uid, name: topic.title });
        batch.update(ref, { [act === "hide" ? "hidden" : "locked"]: on, log });
        await batch.commit();
      }
      confirming = "";
    } catch (err) {
      toast(errorText(err));
    } finally {
      btn.disabled = false;
      renderTopic();
    }
  });

  // the same sign-in buttons as everywhere else (community.js listens to [data-act])
  function clickAct(act) {
    const b = document.createElement("button");
    b.type = "button";
    b.hidden = true;
    b.setAttribute("data-act", act);
    document.body.appendChild(b);
    b.click();
    b.remove();
  }

  window.addEventListener("hashchange", route);
  document.addEventListener("jojo:lang", render);
  ctx.onChange(render);
  route();
}
