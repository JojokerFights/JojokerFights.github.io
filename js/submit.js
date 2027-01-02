/*
 * Two pages, loaded by community.js once Firebase is up:
 * write.html has the form (a new story or an edit), add.html has "My stories"
 * and the moderators' queue. The parts missing on a page are skipped.
 *
 * - The form sends a submission (collection "submissions", status "pending")
 *   with a required source: own / folk / retelling / translation and a note,
 *   and a required answer whether AI helped write it ("ai": such stories go
 *   to their own section of the catalog, stories.html#ai).
 *   The author may pick a cover among the site's scenes ("cover", see js/art.js).
 *   A story may be a part of its author's series ("series" and "part") and carry tags and content
 *   warnings ("tags", "warns": ids from js/main.js).
 *   Drafts of new stories are kept in localStorage, one item each, until they are sent.
 * - #edit-<submission id> edits a submission that is waiting or was rejected;
 *   #tale-<story id> proposes an edit of a published story (it goes through
 *   moderation again, readers keep seeing the published text meanwhile).
 * - #fix-<story id> is the team's correction of someone's published story: the administrator
 *   may change everything, a deputy or a moderator only what the card says about the story
 *   (language, genre, place, source, tags and warnings). It goes live at once with a note for the author, and
 *   the version before it is kept in taleVersions: the author may bring it back.
 * - "My stories" lists the reader's submissions and published stories.
 * - Moderators get the queue: publish (copies the text to "tales") or reject
 *   with a reason the author sees.
 * firestore.rules enforces all of it; this script only offers what they allow.
 */

const DRAFT_KEY = "jojo-draft-"; // + the draft's id: { at, d: the form }
const OLD_DRAFT_KEY = "jojo-tale-draft"; // the only draft there could be before January 2027
const DRAFT_RE = /^jojo-draft-([a-z0-9]{6,20})$/;
const MAX_DRAFTS = 20;
const LANG_LABEL = { ru: "RU", en: "EN", he: "עב", uk: "UA" };
const LIMITS = { title: [3, 120], summary: [20, 400], body: [300, 100000], note: [3, 300], origin: [2, 100] };
const PACE_MS = 60000; // the rules allow one submission a minute
const DAY_SENDS = 5, DAY_MS = 864e5; // and at most 5 sends (new or again) in 24 hours
const ID_RE = /^[A-Za-z0-9]{20}$/; // automatic document ids; anything else is not shown
const COVER_RE = /^(epic|fairy|dark|myth)-[0-4][0-2]$/; // the same in firestore.rules
const GENRES = ["epic", "fairy", "dark", "myth"];
const COVER_SCENES = GENRES.flatMap((g) => [0, 1, 2, 3, 4].map((i) => g + "-" + i));
const FIELDS = ["lang", "genre", "title", "summary", "body", "sourceType", "sourceNote"];
const CONTENT = FIELDS.concat(["origin", "place", "cover", "series", "part", "tags", "warns"]);
const OPTIONAL = ["origin", "cover", "series", "part", "tags", "warns"]; // left out of the story when empty
const MAX_TAGS = 5; // the same in firestore.rules (validLabels)
const CARD = ["lang", "genre", "sourceType", "sourceNote", "origin", "place", "tags", "warns"]; // what the team below the administrator corrects
const WORDS = ["title", "summary", "body"];

export function start(ctx) {
  const { F, db, me, t, esc, toast, errorText, relTime } = ctx;
  const page = document.querySelector("[data-submit-page]");
  const form = document.querySelector("#tale-form");
  const gate = document.querySelector("[data-gate]");
  const mineBox = document.querySelector("[data-mine]");
  const queueBox = document.querySelector("[data-queue]");
  const preview = document.querySelector("[data-preview]");
  const previewBtn = form && form.querySelector("[data-preview-open]");
  if (!page) return;
  // (old links to the form on add.html are sent on to write.html by main.js)

  let mySubs = null, myTales = null, stops = [], watchedUid = null;
  let mode = { kind: "new" }, modeKey = "", gateKey = "", busy = false;
  let cover = ""; // the picked cover, or ""
  const rejecting = new Set(); // queue items with the reason form open
  const reasons = {};          // typed rejection reasons, kept across re-renders

  const el = (name) => form.elements.namedItem(name);
  let fixing = null; // the published story the team corrects: { id, data }, data null if it cannot be
  const say = (error, note) => {
    form.querySelector("[data-error]").textContent = error || "";
    form.querySelector("[data-note]").textContent = note || "";
  };
  const fail = (key, vars) => { const e = new Error(t(key, vars)); e.local = true; throw e; };
  const trimmed = (name) => String(el(name).value || "").replace(/\r\n?/g, "\n").trim();
  const sourceType = () => { const c = form.querySelector('input[name="sourceType"]:checked'); return c ? c.value : ""; };
  // "yes" / "no", or "" while the author has not answered
  const aiAnswer = () => { const c = form.querySelector('input[name="ai"]:checked'); return c ? c.value : ""; };
  const paragraphs = (text) => String(text).split(/\r?\n/).map((p) => p.trim());
  const dirOf = (lang) => (lang === "he" ? "rtl" : "ltr");

  /* ---------- The form ---------- */

  function values() {
    return {
      lang: el("lang").value, genre: el("genre").value, title: trimmed("title").replace(/\s+/g, " "),
      summary: trimmed("summary").replace(/\s+/g, " "), body: trimmed("body"),
      sourceType: sourceType(), sourceNote: trimmed("sourceNote").replace(/\s+/g, " "), ai: aiAnswer() === "yes",
      // the author of someone else's classic; its name goes under the title
      ...(sourceType() === "classic" ? { origin: trimmed("origin").replace(/\s+/g, " ") } : {}),
      place: el("place").value, // a place on the world map (map.html), or "" for none
      ...(cover ? { cover } : {}), // a picked cover; without one the site chooses by the story's id
      ...(seriesName() ? { series: seriesName() } : {}),
      ...(Number(el("part").value) ? { part: Number(el("part").value) } : {}),
      ...(picked("tags").length ? { tags: picked("tags") } : {}),
      ...(picked("warns").length ? { warns: picked("warns") } : {})
    };
  }

  function fill(d) {
    el("lang").value = d.lang || ctx.site.lang();
    el("genre").value = d.genre || "myth";
    // "Write a story here" on the map opens write.html?place=<id>
    const asked = mode.kind === "new" && !d.place ? new URLSearchParams(location.search).get("place") : "";
    el("place").value = d.place || asked || "";
    if (el("place").selectedIndex < 0) el("place").value = "";
    cover = COVER_RE.test(d.cover || "") ? d.cover : "";
    openCovers(false);
    el("series").value = d.series || "";
    el("part").value = d.part || "";
    offered = "";
    renderPicks(d);
    ["title", "summary", "body", "sourceNote", "origin"].forEach((n) => { el(n).value = d[n] || ""; });
    form.querySelectorAll('input[name="sourceType"]').forEach((r) => { r.checked = r.value === d.sourceType; });
    // drafts keep the answer as "yes"/"no"; stories as true/false (older ones have none: ask again)
    const ai = "aiAnswer" in d ? d.aiAnswer : typeof d.ai === "boolean" ? (d.ai ? "yes" : "no") : "";
    form.querySelectorAll('input[name="ai"]').forEach((r) => { r.checked = r.value === ai; });
    el("rights").checked = !!d.rights;
    syncForm();
    renderDrafts();
  }

  /* ---------- The series, tags and warnings ---------- */

  const seriesName = () => trimmed("series").replace(/\s+/g, " ");
  // no boxes yet: an edit is waiting for its story when the page's language arrives
  const picked = (kind) => ctx.site[kind].filter((x) => form.querySelector('[data-pick="' + kind + '"] input[value="' + x + '"]:checked'));
  const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1); // the warnings are words of a sentence elsewhere
  function renderPicks(data) {
    ["tags", "warns"].forEach((kind) => {
      const box = form.querySelector('[data-pick="' + kind + '"]');
      const on = data ? (Array.isArray(data[kind]) ? data[kind] : []) : picked(kind);
      box.innerHTML = ctx.site[kind].map((x) => '<label class="tf-pick"><input type="checkbox" value="' + x + '"' + (on.indexOf(x) >= 0 ? " checked" : "") + "><span>" +
        esc(capital(t((kind === "tags" ? "tag." : "warn.") + x))) + "</span></label>").join("");
    });
  }
  // The author's other stories of a series; an edit and the story it is about count as one.
  function seriesParts(name) {
    const own = mode.kind === "new" ? [] : [mode.id, mode.data.storyId];
    return (myTales || []).concat(mySubs || []).filter((x) => x.series && ctx.site.sameName(x.series, name) && own.indexOf(x.id) < 0 && !(x.storyId && own.indexOf(x.storyId) >= 0));
  }
  let offered = ""; // the part number the form filled in by itself
  function offerPart() {
    const name = seriesName(), now = el("part").value;
    if (now && now !== offered) return;
    offered = name ? String(Math.min(99, Math.max(0, ...seriesParts(name).map((x) => x.part || 0)) + 1)) : "";
    el("part").value = offered;
  }
  function renderSeriesList() {
    const names = [];
    (myTales || []).concat(mySubs || []).forEach((x) => { if (x.series && !names.some((n) => ctx.site.sameName(n, x.series))) names.push(x.series); });
    form.querySelector("[data-series-list]").innerHTML = names.map((n) => '<option value="' + esc(n) + '"></option>').join("");
  }

  /* ---------- Drafts of new stories ----------
     This tab writes the draft draftId; a new visit opens the one changed last. */
  let draftId = "";
  const newDraftId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function pickDraft(id) {
    draftId = id;
    try { sessionStorage.setItem("jojo-draft", id); } catch (e) { /* storage off */ }
  }
  function getDraft(id) {
    try {
      const x = JSON.parse(localStorage.getItem(DRAFT_KEY + id) || "null");
      return x && x.d && typeof x.d === "object" ? { id, at: Number(x.at) || 0, d: x.d } : null;
    } catch (e) { return null; }
  }
  function putDraft(id, d) {
    try { localStorage.setItem(DRAFT_KEY + id, JSON.stringify({ at: Date.now(), d })); return true; } catch (e) { return false; }
  }
  const hasWords = (d) => ["title", "summary", "body", "sourceNote", "origin"].some((n) => String(d[n] || "").trim());
  function draftList() {
    let keys = [];
    try { keys = Object.keys(localStorage); } catch (e) { /* storage off */ }
    return keys.map((k) => DRAFT_RE.exec(k)).filter(Boolean).map((m) => getDraft(m[1])).filter((x) => x && hasWords(x.d)).sort((a, b) => b.at - a.at);
  }
  function adoptOldDraft() {
    try {
      const d = JSON.parse(localStorage.getItem(OLD_DRAFT_KEY) || "null");
      if (!d || typeof d !== "object" || !hasWords(d) || putDraft(newDraftId(), d)) localStorage.removeItem(OLD_DRAFT_KEY);
    } catch (e) { /* storage off */ }
  }

  function saveDraft() {
    if (mode.kind !== "new") return;
    const d = Object.assign(values(), { body: el("body").value, rights: el("rights").checked, aiAnswer: aiAnswer() });
    if (!draftId) readDraft();
    if (!putDraft(draftId, d) && hasWords(d)) say(t("add.draftFull"), "");
    // typing changes one row; the list is drawn anew only when a draft appears in it or leaves it
    const row = form.querySelector('[data-draft="' + draftId + '"]');
    if (!row !== !hasWords(d)) renderDrafts();
    else if (row) writeDraft(row, { id: draftId, d });
  }
  function readDraft() {
    if (!draftId) {
      adoptOldDraft();
      let id = "";
      try { id = sessionStorage.getItem("jojo-draft") || ""; } catch (e) { /* storage off */ }
      const last = draftList()[0];
      pickDraft(DRAFT_RE.test(DRAFT_KEY + id) ? id : last ? last.id : newDraftId());
    }
    const x = getDraft(draftId);
    return x ? x.d : {};
  }
  function dropDraft(id) { try { localStorage.removeItem(DRAFT_KEY + id); } catch (e) { /* storage off */ } }

  // The title and the line under it, as text: the title is what the author has just typed.
  function writeDraft(row, x) {
    const title = String(x.d.title || "").trim(), name = document.createElement("b"), info = document.createElement("span");
    name.textContent = title || t("add.draftUntitled");
    if (title) { name.lang = LANG_LABEL[x.d.lang] ? x.d.lang : "ru"; name.dir = "auto"; }
    info.className = "draft-info";
    info.textContent = t("add.words", { n: ctx.site.storyWords(x.d.body) }) + " · " + (x.id === draftId ? t("add.draftNow") : relTime(x.at));
    row.querySelector("[data-draft-text]").replaceChildren(name, info);
  }
  function renderDrafts() {
    const box = form.querySelector("[data-drafts]"), list = mode.kind === "new" ? draftList() : [];
    box.hidden = !list.length;
    box.querySelector("[data-draft-list]").innerHTML = list.map((x) =>
      '<li data-draft="' + x.id + '"' + (x.id === draftId ? ' class="is-now" aria-current="true"' : "") + '><span data-draft-text></span>' +
      (x.id === draftId ? "" : '<button class="btn btn-quiet btn-sm" type="button" data-draft-open>' + esc(t("add.draftOpen")) + "</button>") +
      '<button class="btn btn-quiet btn-sm" type="button" data-draft-drop>' + esc(t("add.draftDelete")) + "</button></li>").join("");
    list.forEach((x) => writeDraft(box.querySelector('[data-draft="' + x.id + '"]'), x));
  }
  // Another draft in the form: what is there now is saved already (an empty one is not kept).
  function openDraft(id) {
    const now = getDraft(draftId);
    if (now && !hasWords(now.d)) dropDraft(draftId);
    pickDraft(id);
    say("", "");
    fill(readDraft());
  }
  function draftClick(e) {
    if (busy || mode.kind !== "new") return;
    const row = e.target.closest("[data-draft]"), id = row && row.getAttribute("data-draft");
    if (e.target.closest("[data-draft-new]")) {
      if (draftList().length >= MAX_DRAFTS) { toast(t("add.draftLimit", { n: MAX_DRAFTS })); return; }
      openDraft(newDraftId());
      el("title").focus();
    } else if (row && e.target.closest("[data-draft-open]")) {
      openDraft(id);
      el("title").focus();
    } else if (row && e.target.closest("[data-draft-drop]")) {
      const x = getDraft(id);
      if (x && !confirm(t("add.draftDeleteAsk", { title: String(x.d.title || "").trim() || t("add.draftUntitled") }))) return;
      dropDraft(id);
      if (id === draftId) openDraft(newDraftId()); else renderDrafts();
      (form.querySelector("[data-draft-list] button") || el("title")).focus();
    }
  }

  /* An edit of a story with the AI mark keeps the mark (firestore.rules checks it too). */
  function aiLocked() {
    const storyId = mode.kind === "tale" ? mode.id : mode.kind === "sub" ? mode.data.storyId : null;
    const tale = storyId && (myTales || []).find((x) => x.id === storyId);
    return !!(tale && tale.ai === true);
  }

  /* Labels that depend on the chosen source and on the edit mode. */
  function syncForm() {
    const locked = aiLocked();
    form.querySelector('input[name="ai"][value="no"]').disabled = locked;
    form.querySelector("[data-ai-locked]").hidden = !locked;
    if (locked && aiAnswer() !== "yes") form.querySelector('input[name="ai"][value="yes"]').checked = true;
    const type = sourceType() || "none";
    form.querySelector("[data-tf-origin]").hidden = type !== "classic";
    form.querySelector("[data-tf-note-label]").textContent = t(type === "own" ? "add.noteOptional" : "add.note");
    form.querySelector("[data-tf-note-hint]").textContent = t("add.noteHint." + type);
    const lang = el("lang").value;
    ["title", "summary", "body", "sourceNote", "origin", "series"].forEach((n) => { el(n).setAttribute("lang", lang); el(n).setAttribute("dir", dirOf(lang)); });
    const n = el("body").value.trim().length;
    form.querySelector("[data-count]").textContent = t("add.count", { n }) + " · " + t("add.words", { n: ctx.site.storyWords(el("body").value) }) + (n < LIMITS.body[0] ? " · " + t("add.countLeft", { n: LIMITS.body[0] - n }) : "");
    form.querySelector("[data-send]").textContent = t(mode.kind === "new" ? "add.send" : mode.kind === "fix" ? "add.fixSend" : mode.kind === "tale" ? "add.sendEdit" : "add.resend");
    form.querySelector("[data-clear]").textContent = t(mode.kind === "new" ? "add.clear" : "add.cancelEdit");
    const banner = form.querySelector("[data-editing]");
    banner.hidden = mode.kind === "new";
    const fix = mode.kind === "fix";
    form.querySelector("[data-fix-note]").hidden = !fix;
    form.querySelectorAll("[data-not-fix]").forEach((x) => { x.hidden = fix; });
    WORDS.concat(["series", "part"]).forEach((n) => { el(n).readOnly = fix && !me.owner; });
    const full = picked("tags").length >= MAX_TAGS;
    form.querySelectorAll('[data-pick="tags"] input').forEach((i) => { i.disabled = full && !i.checked; });
    form.querySelectorAll(".fmt-btn, [data-cover-open]").forEach((b) => { b.disabled = fix && !me.owner; });
    if (fix) {
      banner.innerHTML = esc(t(me.owner ? "add.fixingOwner" : "add.fixing", { name: mode.data.authorName })) + ' <a href="story.html#tale-' + esc(mode.id) + '">' + esc(t("add.openStory")) + "</a>";
    } else if (mode.kind === "tale") {
      banner.innerHTML = esc(t("add.editingTale")) + ' <a href="story.html#tale-' + esc(mode.id) + '">' + esc(t("add.openStory")) + "</a>";
    } else if (mode.kind === "sub") {
      const s = mode.data;
      banner.innerHTML = esc(t(s.status === "rejected" ? "add.editingRejected" : "add.editingPending")) +
        (s.status === "rejected" && s.reason ? '<span class="tale-reason">' + esc(t("add.reason", { reason: s.reason })) + "</span>" : "");
    }
    renderCovers();
    if (preview && !preview.hidden) renderPreview();
  }

  /* ---------- The cover: one of the site's scenes under one of three skies ----------
     Kept as "<genre>-<scene><sky>", the name of its link-preview picture (images/covers). */

  const coverBox = form && form.querySelector("[data-cover-choice]");
  const drawn = {}; // what each part shows now, so that typing in the form redraws nothing

  // The seed the published story will have; a new story gets its id only when it is sent.
  function coverSeed() {
    const id = mode.kind === "tale" || mode.kind === "fix" ? mode.id : mode.kind === "sub" ? mode.data.storyId || mode.id : "";
    return id ? ctx.site.taleSeed(id) : 7;
  }
  function coverOption(group, value, checked, pic, name) {
    return '<label class="tf-scene"><input class="visually-hidden" type="radio" name="' + group + '" value="' + value + '"' + (checked ? " checked" : "") + ">" +
      '<span class="tf-scene-pic" aria-hidden="true">' + pic + "</span><span>" + esc(name) + "</span></label>";
  }
  function redraw(part, key, box, html) {
    if (drawn[part] === key) return;
    drawn[part] = key;
    box.innerHTML = html();
  }
  function renderCovers() {
    const art = window.JOJO_ART, lang = ctx.site.lang(), genre = GENRES.find((g) => g === el("genre").value) || "epic";
    form.querySelector("[data-cover-field]").hidden = !art;
    if (!art) return;
    const scene = cover.slice(0, -1), sky = cover.slice(-1) || "0", known = mode.kind !== "new";
    form.querySelector("[data-cover-name]").textContent = cover ? t("cover." + scene) : t("add.coverAuto");
    const now = form.querySelector("[data-cover-now]");
    now.hidden = !cover && !known;
    redraw("now", [cover, genre, coverSeed()].join(), now, () => art.cover(genre, coverSeed(), 400, 220, cover));
    form.querySelector("[data-cover-open]").textContent = t(coverBox.hidden ? "add.coverChange" : "add.coverHide");
    if (coverBox.hidden) return;
    // the scenes of the story's genre come first
    const genres = [genre].concat(GENRES.filter((g) => g !== genre));
    redraw("scenes", [genre, sky, lang].join(), coverBox.querySelector("[data-cover-scenes]"), () =>
      coverOption("coverScene", "", !cover, "✻", t("add.coverAuto")) +
      genres.map((g) => [0, 1, 2, 3, 4].map((i) =>
        coverOption("coverScene", g + "-" + i, scene === g + "-" + i, art.cover(g, 7, 400, 220, g + "-" + i + sky), t("cover." + g + "-" + i))).join("")).join(""));
    coverBox.querySelector("[data-cover-sky]").hidden = !cover;
    if (cover) {
      redraw("skies", [scene, lang].join(), coverBox.querySelector("[data-cover-skies]"), () =>
        [0, 1, 2].map((i) => coverOption("coverSky", i, sky === String(i), art.cover(genre, 8, 400, 220, scene + i), t("add.coverSkyN", { n: i + 1 }))).join(""));
    }
    coverBox.querySelectorAll("input").forEach((r) => { r.checked = r.value === (r.name === "coverSky" ? sky : scene); });
  }
  function openCovers(open) {
    if (!coverBox) return;
    coverBox.hidden = !open;
    form.querySelector("[data-cover-open]").setAttribute("aria-expanded", String(open));
  }
  if (form) {
    form.querySelector("[data-cover-open]").addEventListener("click", () => { openCovers(coverBox.hidden); renderCovers(); });
    // before the form's own listeners, which save the draft and redraw
    coverBox.addEventListener("input", (e) => {
      // taken from our own lists, never from the page: the value goes on into HTML
      const scene = COVER_SCENES.find((x) => x === e.target.value), sky = ["0", "1", "2"].find((x) => x === e.target.value);
      if (e.target.name === "coverScene") cover = scene ? scene + (cover.slice(-1) || "0") : "";
      else if (e.target.name === "coverSky" && sky) cover = cover.slice(0, -1) + sky;
    });
  }

  /* ---------- Preview: the story as the reading page will show it ---------- */

  let previewCover = "";

  function renderPreview() {
    const v = values();
    const lang = v.lang, attrs = ' lang="' + esc(lang) + '" dir="' + dirOf(lang) + '"';
    const words = ctx.site.storyWords(v.body);
    const body = ctx.site.storyHTML(paragraphs(v.body)).html;
    const art = window.JOJO_ART;
    const coverKey = [v.genre, cover, coverSeed()].join();
    if (art && coverKey !== previewCover) {
      previewCover = coverKey;
      preview.querySelector("[data-preview-cover]").innerHTML = art.cover(v.genre, coverSeed(), 720, 160, cover);
    }
    const series = v.series && v.part ? '<p class="card-series"><bdi' + attrs + ">" + esc(v.series) + "</bdi> · " + esc(t("series.part", { n: v.part })) + "</p>" : "";
    const tags = v.tags ? '<p class="story-tags">' + v.tags.map((x) => '<span class="tag">' + esc(t("tag." + x)) + "</span>").join("") + "</p>" : "";
    const author = v.origin || (me.profile && me.profile.name) || t("add.previewYou");
    const source = v.sourceType
      ? '<div class="source"><p class="source-line"><span' + attrs + ">" +
        esc(t("src.label") + " " + t("src." + v.sourceType) + (v.sourceNote ? ". " + v.sourceNote : "")) + "</span></p></div>"
      : "";
    preview.querySelector("[data-preview-body]").innerHTML =
      '<div class="reader-head"><span class="card-tags"><span class="genre g-' + esc(v.genre) + '">' + esc(t("genre." + v.genre)) + "</span>" +
      '<span class="lang-badge"' + attrs + ">" + esc(LANG_LABEL[lang] || lang) + "</span>" +
      (v.ai ? '<span class="ai-badge" title="' + esc(t("ai.title")) + '">' + esc(t("ai.badge")) + "</span>" : "") + "</span>" + series +
      '<h3 class="tale-preview-title' + (v.title ? "" : " is-empty") + '"' + attrs + ">" + esc(v.title || t("add.previewNoTitle")) + "</h3>" +
      '<div class="meta"><span class="author">' + esc(author) + "</span><span>" + esc(t("meta.min", { n: Math.max(1, Math.round(words / 180)) })) + "</span></div></div>" +
      (v.summary ? '<p class="tale-preview-summary"><b>' + esc(t("add.previewSummary")) + ":</b> <span" + attrs + ">" + esc(v.summary) + "</span></p>" : "") +
      (v.warns ? '<p class="story-warns">' + ctx.site.warnsHTML(v.warns) + "</p>" : "") +
      '<div class="story-text"' + attrs + ">" + (body ? body : '<p class="is-empty">' + esc(t("add.previewNoText")) + "</p>") + "</div>" +
      tags + source;
  }

  function setPreview(open) {
    if (!preview) return;
    preview.hidden = !open;
    if (previewBtn) previewBtn.setAttribute("aria-expanded", String(open));
    if (!open) return;
    renderPreview();
    preview.scrollIntoView({ behavior: "smooth", block: "start" });
    preview.querySelector("#tp-title").focus({ preventScroll: true });
  }
  if (previewBtn) previewBtn.addEventListener("click", () => setPreview(preview.hidden));
  if (form && preview) preview.querySelector("[data-preview-close]").addEventListener("click", () => { setPreview(false); previewBtn.focus(); });

  /* What the address asks for: a new story, an edit of a submission or of a published story. */
  function wanted() {
    const m = /^#(edit|tale|fix)-([A-Za-z0-9]{20})$/.exec(location.hash);
    if (!m) return { kind: "new", key: "new" };
    if (m[1] === "fix") {
      if (!fixing || fixing.id !== m[2]) { loadFix(m[2]); return null; }
      if (fixing.data === undefined) return null;
      if (!fixing.data || !me.admin) return { kind: "missing", key: "missing" };
      if (fixing.data.uid === me.user.uid) return { kind: "missing", key: "missing" }; // one's own goes through the usual edit
      return ctx.canModerate(fixing.data.uid) ? { kind: "fix", id: fixing.id, data: fixing.data, key: "fix-" + fixing.id } : null; // (the team's list may be on its way)
    }
    if (!mySubs || !myTales) return null; // wait for the lists
    if (m[1] === "edit") {
      const s = mySubs.find((x) => x.id === m[2]);
      return s ? { kind: "sub", id: s.id, data: s, key: "sub-" + s.id } : { kind: "missing", key: "missing" };
    }
    const pendingEdit = mySubs.find((x) => x.storyId === m[2]);
    if (pendingEdit) return { kind: "sub", id: pendingEdit.id, data: pendingEdit, key: "sub-" + pendingEdit.id };
    const tale = myTales.find((x) => x.id === m[2]);
    return tale ? { kind: "tale", id: tale.id, data: tale, key: "tale-" + tale.id } : { kind: "missing", key: "missing" };
  }

  function loadFix(id) {
    const now = fixing = { id, data: undefined };
    F.getDoc(F.doc(db, "tales", id)).then((s) => { now.data = s.exists() ? s.data() : null; applyMode(); }, () => { now.data = null; applyMode(); });
  }

  function applyMode() {
    const w = wanted();
    if (!w || w.key === modeKey) return;
    if (w.kind === "missing") {
      modeKey = "missing";
      mode = { kind: "new" };
      fill(readDraft());
      say(t("add.notFound"), "");
      return;
    }
    modeKey = w.key;
    mode = w;
    el("fixNote").value = "";
    say("", "");
    if (w.kind === "new") fill(readDraft());
    else fill(Object.assign({}, w.data, { rights: false }));
  }

  function showForm() {
    const state = !me.known ? "loading" : !me.user ? "signin" : !me.verified ? "verify" : me.banned ? "banned" : !me.profile ? "loading" : "ok";
    // a guest may already write a new story (the draft stays in this browser) and signs in to send it
    const guest = (state === "signin" || state === "verify") && !/^#(edit|tale|fix)-/.test(location.hash);
    form.hidden = (state !== "ok" && !guest) || (/^#fix-/.test(location.hash) && mode.kind !== "fix" && modeKey !== "missing");
    gate.hidden = state === "ok";
    if (form.hidden && preview && !preview.hidden) setPreview(false);
    const key = state + (guest ? "+form" : "");
    if (key === gateKey) return;
    gateKey = key;
    if (state === "loading") gate.innerHTML = '<p class="discussion-placeholder">' + esc(t("add.loading")) + "</p>";
    else if (state === "signin") {
      gate.innerHTML = '<div class="c-gate"><p>' + esc(t(guest ? "add.gateSigninDraft" : "add.gateSignin")) + '</p>' +
        '<button class="btn btn-primary btn-sm" type="button" data-act="signin">' + esc(t("auth.signin")) + "</button>" +
        '<button class="btn btn-quiet btn-sm" type="button" data-act="signup">' + esc(t("auth.signupLink")) + "</button></div>";
    } else if (state === "verify") {
      gate.innerHTML = '<div class="c-gate"><p>' + esc(t(guest ? "add.gateVerifyDraft" : "add.gateVerify")) + '</p>' +
        '<button class="btn btn-primary btn-sm" type="button" data-act="verify">' + esc(t("auth.verifyOpen")) + "</button></div>";
    } else if (state === "banned") {
      gate.innerHTML = '<div class="c-gate"><p>' + esc(t("add.gateBanned")) + "</p></div>";
    }
  }

  async function send() {
    if (busy) return;
    say("", "");
    if (!me.user || !me.verified) {
      // a guest's story waits in the draft: sign in (or confirm the email) and send it then
      saveDraft();
      say(t(me.user ? "add.gateVerifyDraft" : "add.gateSigninDraft"), "");
      const go = gate.querySelector('[data-act="signin"], [data-act="verify"]');
      if (go) go.click();
      return;
    }
    const btn = form.querySelector("[data-send]");
    busy = true;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    try {
      const v = values();
      const len = (s) => s.length;
      if (len(v.title) < LIMITS.title[0] || len(v.title) > LIMITS.title[1]) fail("add.errTitle");
      if (len(v.summary) < LIMITS.summary[0] || len(v.summary) > LIMITS.summary[1]) fail("add.errSummary");
      if (len(v.body) < LIMITS.body[0]) fail("add.errBody", { n: LIMITS.body[0] });
      if (len(v.body) > LIMITS.body[1]) fail("add.errBodyLong");
      if ((v.series || v.part) && !(v.series && v.series.length >= 2 && Number.isInteger(v.part) && v.part >= 1 && v.part <= 99)) fail("add.errSeries");
      if (v.series && mode.kind !== "fix" && seriesParts(v.series).some((x) => x.part === v.part)) fail("add.errPartTaken", { n: v.part });
      if (!v.sourceType) fail("add.errSourceType");
      if (v.sourceType === "classic" && (len(v.origin) < LIMITS.origin[0] || len(v.origin) > LIMITS.origin[1])) fail("add.errOrigin");
      if (v.sourceType !== "own" && len(v.sourceNote) < LIMITS.note[0]) fail("add.errSourceNote");
      if (len(v.sourceNote) > LIMITS.note[1]) fail("add.errSourceNoteLong");
      if (mode.kind === "fix") { await sendFix(v); return; }
      if (!aiAnswer()) fail("add.errAi");
      if (aiLocked() && aiAnswer() !== "yes") fail("add.aiLocked");
      if (!el("rights").checked) fail("add.errRights");
      const last = ctx.millis(me.profile && me.profile.lastSubmitAt);
      if (last && Date.now() - last < PACE_MS) fail("add.errPace");
      // at most DAY_SENDS sends in 24 hours (the database rules count them too)
      const from = ctx.millis(me.profile && me.profile.sendsFrom);
      const freshDay = !from || Date.now() > from + DAY_MS;
      const sends = freshDay ? 0 : Number(me.profile.sends) || 0;
      if (sends >= DAY_SENDS) fail("add.errDaily", { n: DAY_SENDS, time: ctx.fullTime(from + DAY_MS) });

      const uid = me.user.uid;
      const now = F.serverTimestamp();
      const batch = F.writeBatch(db);
      const content = Object.assign({}, v, { authorName: me.profile.name, status: "pending", reason: "", updatedAt: now });
      if (mode.kind === "sub") {
        OPTIONAL.forEach((f) => { if (!(f in v) && f in mode.data) content[f] = F.deleteField(); });
        batch.update(F.doc(db, "submissions", mode.id), content);
      } else {
        const ref = F.doc(F.collection(db, "submissions"));
        batch.set(ref, Object.assign(content, { uid, storyId: mode.kind === "tale" ? mode.id : null, createdAt: now }));
      }
      batch.update(F.doc(db, "users", uid), freshDay
        ? { lastSubmitAt: now, sendsFrom: now, sends: 1 }
        : { lastSubmitAt: now, sends: sends + 1 });
      await batch.commit();

      const kind = mode.kind;
      if (kind === "new") { dropDraft(draftId); pickDraft(newDraftId()); }
      if (location.hash) history.replaceState(null, "", location.pathname + location.search);
      modeKey = "new";
      mode = { kind: "new" };
      fill(kind === "new" ? {} : readDraft());
      ctx.refresh();
      say("", t(kind === "new" ? "add.sent" : "add.sentEdit"));
      toast(t(kind === "new" ? "add.sent" : "add.sentEdit"));
    } catch (e) {
      say(e && e.local ? e.message : errorText(e), "");
    } finally {
      busy = false;
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
    }
  }

  /* The team's correction: the story, the version before it, the catalog and the log in one batch. */
  async function sendFix(v) {
    const note = el("fixNote").value.replace(/\s+/g, " ").trim();
    if (note.length < 3) fail("add.errFixNote");
    const id = mode.id, ref = F.doc(db, "tales", id), snap = await F.getDoc(ref);
    if (!snap.exists() || ctx.millis(snap.data().updatedAt) !== ctx.millis(mode.data.updatedAt)) fail("add.errFixStale");
    const x = snap.data(), tale = Object.assign({}, x), change = {};
    (me.owner ? CONTENT : CARD).forEach((k) => {
      const next = v[k] === undefined ? "" : v[k];
      if (JSON.stringify(next) === JSON.stringify(x[k] === undefined ? "" : x[k])) return;
      if (OPTIONAL.indexOf(k) >= 0 && !next) { change[k] = F.deleteField(); delete tale[k]; } else change[k] = tale[k] = next;
    });
    if (!Object.keys(change).length) fail("add.errFixNothing");
    const listed = await ctx.catalogState();
    const now = F.serverTimestamp(), batch = F.writeBatch(db);
    const edit = ctx.logTale(batch, "edit", id, { title: tale.title, uid: x.uid, note });
    const old = {};
    CONTENT.forEach((k) => { if (x[k] !== undefined) old[k] = x[k]; });
    batch.set(F.doc(db, "taleVersions", edit), {
      story: id, uid: x.uid, prev: x.edit || "", note, by: me.user.uid, byName: me.profile.name, at: now, old
    });
    batch.update(ref, Object.assign(change, { edit, updatedAt: now }));
    if (listed && listed.has(id)) ctx.catalogPut(batch, id, Object.assign(tale, { updatedAt: now }), listed.get(id));
    await batch.commit();
    toast(t("add.fixDone"));
    location.href = "story.html#tale-" + id;
  }

  if (form) {
  form.addEventListener("submit", (e) => { e.preventDefault(); send(); });
  form.addEventListener("input", () => { syncForm(); saveDraft(); });

  /* ---------- Formatting buttons over the text ----------
     They only type the markup that the reading page understands (see storyHTML in main.js). */
  const bodyField = el("body");
  function edited() { bodyField.dispatchEvent(new Event("input", { bubbles: true })); bodyField.focus(); }
  function wrap(mark) {
    const { selectionStart: a, selectionEnd: b, value } = bodyField;
    let sel = value.slice(a, b);
    // a selection that is already wrapped is unwrapped
    if (sel.length > 2 * mark.length && sel.startsWith(mark) && sel.endsWith(mark)) {
      bodyField.setRangeText(sel.slice(mark.length, -mark.length), a, b, "select");
    } else if (value.slice(a - mark.length, a) === mark && value.slice(b, b + mark.length) === mark && (mark === "**" || value.slice(a - 2, a) !== "**")) {
      bodyField.setRangeText(sel, a - mark.length, b + mark.length, "select");
    } else {
      // keep spaces outside the marks: "*word *" would not read as italic
      const lead = sel.match(/^\s*/)[0], tail = sel.slice(lead.length).match(/\s*$/)[0];
      sel = sel.slice(lead.length, sel.length - tail.length);
      const text = sel || t("add.fmtSample");
      bodyField.setRangeText(lead + mark + text + mark + tail, a, b, "end");
      bodyField.setSelectionRange(a + lead.length + mark.length, a + lead.length + mark.length + text.length);
    }
    edited();
  }
  // the lines the selection touches
  function lineRange() {
    const { selectionStart: a, selectionEnd: b, value } = bodyField;
    const start = value.lastIndexOf("\n", a - 1) + 1;
    let end = value.indexOf("\n", b > a && value[b - 1] === "\n" ? b - 1 : b);
    if (end < 0) end = value.length;
    return [start, end];
  }
  function prefix(mark, re) {
    const [start, end] = lineRange();
    const lines = bodyField.value.slice(start, end).split("\n");
    const all = lines.every((l) => !l.trim() || re.test(l));
    const out = lines.map((l) => (!l.trim() ? l : all ? l.replace(re, "") : mark + l.replace(/^(#{1,3}|>)\s*/, ""))).join("\n");
    bodyField.setRangeText(out, start, end, "end");
    edited();
  }
  function insertBlock(text) {
    const { selectionStart: a, selectionEnd: b, value } = bodyField;
    const before = a === 0 || value[a - 1] === "\n" ? "" : "\n";
    const after = value[b] === "\n" ? "" : "\n";
    bodyField.setRangeText(before + text + after, a, b, "end");
    edited();
  }
  const FORMATS = {
    bold: () => wrap("**"),
    italic: () => wrap("*"),
    chapter: () => {
      const [start, end] = lineRange();
      if (start === end) insertBlock("## " + t("add.fmtChapterSample"));
      else prefix("## ", /^#{1,3}\s+/);
    },
    quote: () => prefix("> ", /^>\s?/),
    break: () => insertBlock("* * *")
  };
  form.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fmt]");
    if (!b || !FORMATS[b.getAttribute("data-fmt")]) return;
    e.preventDefault();
    FORMATS[b.getAttribute("data-fmt")]();
  });
  bodyField.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    const k = e.key.toLowerCase();
    if (k === "b" || k === "и") { e.preventDefault(); FORMATS.bold(); }
    else if (k === "i" || k === "ш") { e.preventDefault(); FORMATS.italic(); }
  });
  form.addEventListener("change", (e) => { if (e.target.name === "series") offerPart(); syncForm(); saveDraft(); });
  form.querySelector("[data-drafts]").addEventListener("click", draftClick);
  // another tab saved, sent or deleted a draft
  window.addEventListener("storage", (e) => { if (!e.key || DRAFT_RE.test(e.key)) renderDrafts(); });
  form.querySelector("[data-clear]").addEventListener("click", () => {
    say("", "");
    if (mode.kind === "new") {
      const v = values();
      if ((v.title || v.summary || v.body || v.sourceNote) && !confirm(t("add.clearAsk"))) return;
      dropDraft(draftId);
      fill({});
      return;
    }
    if (mode.kind === "fix") { location.href = "story.html#tale-" + mode.id; return; }
    history.replaceState(null, "", location.pathname + location.search);
    modeKey = "";
    applyMode();
  });
  window.addEventListener("hashchange", () => {
    if (/^#(mine|queue|reports)$/.test(location.hash) || (!location.hash && mode.kind === "new")) return; // just a jump
    applyMode();
    showForm(); // a guest may write a new story, but not edit one
    if (/^#(edit|tale|fix)-/.test(location.hash)) form.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  }

  /* ---------- My stories ---------- */

  function watchMine() {
    const uid = me.user && me.user.uid;
    if (uid === watchedUid) return;
    stops.forEach((s) => s());
    stops = [];
    watchedUid = uid;
    mySubs = myTales = null;
    if (!uid) return;
    stops.push(ctx.watch(F.query(F.collection(db, "submissions"), F.where("uid", "==", uid)), (snap) => {
      mySubs = snap.docs.filter((d) => ID_RE.test(d.id)).map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })));
      if (ctx.setMine) ctx.setMine(mySubs, myTales);
      render();
    }, (e) => console.warn("[submit] my submissions", e)));
    stops.push(ctx.watch(F.query(F.collection(db, "tales"), F.where("uid", "==", uid)), (snap) => {
      myTales = snap.docs.filter((d) => ID_RE.test(d.id)).map((d) => Object.assign({ id: d.id }, d.data({ serverTimestamps: "estimate" })));
      if (ctx.setMine) ctx.setMine(mySubs, myTales);
      render();
      if (form) syncForm(); // an edit of a story with the AI mark keeps it
    }, (e) => console.warn("[submit] my stories", e)));
  }

  function itemHead(d, href) {
    const title = href ? '<a href="' + href + '">' + esc(d.title) + "</a>" : esc(d.title);
    return '<h3 lang="' + esc(d.lang) + '" dir="' + dirOf(d.lang) + '">' + title + "</h3>" +
      '<p class="tale-meta"><span class="genre g-' + esc(d.genre) + '">' + esc(t("genre." + d.genre)) + "</span>" +
      '<span class="lang-badge">' + esc(t("lang." + d.lang)) + "</span>" +
      (d.ai === true ? '<span class="ai-badge" title="' + esc(t("ai.title")) + '">' + esc(t("ai.badge")) + "</span>" : "") +
      "<span>" + esc(t("src." + d.sourceType)) + (d.origin ? " (" + esc(d.origin) + ")" : "") + (d.sourceNote ? ": " + esc(d.sourceNote) : "") + "</span>" +
      (placeName(d.place) ? '<span class="place-tag">' + esc(placeName(d.place)) + "</span>" : "") +
      (COVER_RE.test(d.cover || "") ? "<span>" + esc(t("add.cover") + ": " + t("cover." + d.cover.slice(0, -1))) + "</span>" : "") +
      (d.series ? "<span>" + esc(t("series.label")) + " <bdi>" + esc(d.series) + "</bdi> · " + esc(t("series.part", { n: d.part })) + "</span>" : "") +
      ctx.site.tags.filter((x) => (d.tags || []).indexOf(x) >= 0).map((x) => '<span class="tag">' + esc(t("tag." + x)) + "</span>").join("") + "</p>" +
      ((d.warns || []).length ? '<p class="tale-meta">' + ctx.site.warnsHTML(ctx.site.warns.filter((x) => d.warns.indexOf(x) >= 0)) + "</p>" : "");
  }
  function placeName(id) {
    const place = ((window.JOJO_WORLD || {}).places || []).find((p) => p.id === id);
    return place ? (place[ctx.site.lang()] || place.ru).name : "";
  }

  /* The moderator's decisions the author has not seen yet stay marked "new" while on this page;
     they count as read once "My stories" has been on screen for a moment. */
  const fresh = new Set();
  let seenTimer = 0;
  if (window.IntersectionObserver && ctx.markNewsSeen && mineBox) {
    new IntersectionObserver((entries) => {
      const visible = entries.some((en) => en.isIntersecting);
      clearTimeout(seenTimer);
      if (visible) seenTimer = setTimeout(() => { if (ctx.news().length) ctx.markNewsSeen(); }, 1500);
    }, { threshold: 0.2 }).observe(document.querySelector("#mine"));
  }
  const newBadge = (id) => (fresh.has(id) ? ' <span class="st st-new">' + esc(t("add.stNew")) + "</span>" : "");

  function renderMine() {
    if (!mineBox) return;
    if (!me.known) return; // "Loading…" stays
    if (!me.user) {
      mineBox.innerHTML = '<div class="c-gate"><p>' + esc(t("desk.signin")) + "</p>" +
        '<button class="btn btn-primary btn-sm" type="button" data-act="signin">' + esc(t("auth.signin")) + "</button>" +
        '<button class="btn btn-quiet btn-sm" type="button" data-act="signup">' + esc(t("auth.signupLink")) + "</button></div>";
      return;
    }
    if (!mySubs || !myTales) { mineBox.innerHTML = '<p class="discussion-placeholder">' + esc(t("add.loading")) + "</p>"; return; }
    if (ctx.news) ctx.news().forEach((n) => fresh.add(n.id));
    const byTime = (a, b) => ctx.millis(b.updatedAt) - ctx.millis(a.updatedAt);
    const items = mySubs.slice().sort(byTime).map((s) => {
      const rejected = s.status === "rejected";
      const badge = rejected ? t("add.stRejected") : s.storyId ? t("add.stEditPending") : t("add.stPending");
      return '<article class="tale-item" data-sub="' + s.id + '">' + itemHead(s) +
        '<p class="tale-status"><span class="st st-' + (rejected ? "rejected" : "pending") + '">' + esc(badge) + "</span>" + (rejected ? newBadge(s.id) : "") + " " +
        '<span class="tale-when">' + esc(relTime(ctx.millis(s.updatedAt))) + "</span></p>" +
        (rejected && s.reason ? '<p class="tale-reason">' + esc(t("add.reason", { reason: s.reason })) + "</p>" : "") +
        '<p class="tale-actions"><a class="btn btn-quiet btn-sm" href="write.html#edit-' + s.id + '">' + esc(t("add.edit")) + "</a>" +
        '<button class="btn btn-quiet btn-sm" type="button" data-tale-act="withdraw" data-id="' + s.id + '">' + esc(t(s.storyId ? "add.withdrawEdit" : "add.withdraw")) + "</button></p></article>";
    }).concat(myTales.slice().sort((a, b) => ctx.millis(b.publishedAt) - ctx.millis(a.publishedAt)).map((d) =>
      '<article class="tale-item" data-tale="' + d.id + '">' + itemHead(d, "story.html#tale-" + d.id) +
      '<p class="tale-status"><span class="st st-published">' + esc(t("add.stPublished")) + "</span>" + newBadge(d.id) + " " +
      '<span class="tale-when">' + esc(relTime(ctx.millis(d.publishedAt))) + "</span></p>" +
      (d.edit && ctx.editedBy(d) ? '<div class="tale-reason">' + esc(t("add.editNote", { note: ctx.noteOf(d) })) +
        ' <button class="link-btn" type="button" data-tale-act="undo" data-id="' + d.id + '">' + esc(t("add.undo")) + "</button></div>" : "") +
      '<p class="tale-actions"><a class="btn btn-quiet btn-sm" href="write.html#tale-' + d.id + '">' + esc(t("add.edit")) + "</a>" +
      (ctx.voiceOn ? '<a class="btn btn-quiet btn-sm" href="story.html#tale-' + d.id + '">' + esc(t("voice.deskLink")) + "</a>" : "") +
      '<button class="btn btn-quiet btn-sm" type="button" data-tale-act="takedown" data-id="' + d.id + '">' + esc(t("tale.remove")) + "</button></p></article>"));
    mineBox.innerHTML = items.length ? items.join("") : '<p class="discussion-placeholder">' + esc(t("add.mineEmpty")) + "</p>";
  }

  /* ---------- Moderators' queue ---------- */

  function renderQueue() {
    const section = document.querySelector("#queue");
    if (!section || !queueBox) return;
    section.hidden = !me.admin;
    const jump = document.querySelector("[data-desk-jump]");
    if (jump) jump.hidden = !me.admin;
    if (!me.admin) return;
    const list = ctx.pending();
    if (!list) { queueBox.innerHTML = '<p class="discussion-placeholder">' + esc(t("add.loading")) + "</p>"; return; }
    if (!list.length) { queueBox.innerHTML = '<p class="discussion-placeholder">' + esc(t("add.queueEmpty")) + "</p>"; return; }
    // Keep what a moderator is typing and which texts are open.
    queueBox.querySelectorAll("textarea[data-reason]").forEach((a) => { reasons[a.getAttribute("data-reason")] = a.value; });
    const open = new Set([...queueBox.querySelectorAll("details[open]")].map((d) => d.getAttribute("data-id")));
    queueBox.innerHTML = list.slice().sort((a, b) => ctx.millis(a.updatedAt) - ctx.millis(b.updatedAt)).map((s) => {
      const words = ctx.site.storyWords(s.body);
      return '<article class="tale-item q-item" data-sub="' + s.id + '">' + itemHead(s) +
        '<p class="tale-status"><span class="st st-pending">' + esc(t(s.storyId ? "add.qEdit" : "add.qNew")) + "</span> " +
        '<span class="tale-when">' + esc(t("add.qBy", { name: s.authorName, when: relTime(ctx.millis(s.updatedAt)) })) + "</span>" +
        (s.storyId ? ' <a href="story.html#tale-' + s.storyId + '">' + esc(t("add.qCurrent")) + "</a>" : "") + "</p>" +
        '<p class="q-summary" lang="' + esc(s.lang) + '" dir="' + dirOf(s.lang) + '">' + esc(s.summary) + "</p>" +
        '<details data-id="' + s.id + '"' + (open.has(s.id) ? " open" : "") + "><summary>" + esc(t("add.qText", { n: words })) + "</summary>" +
        '<div class="q-body" lang="' + esc(s.lang) + '" dir="' + dirOf(s.lang) + '">' + ctx.site.storyHTML(paragraphs(s.body)).html + "</div></details>" +
        (rejecting.has(s.id)
          ? '<div class="q-reject"><label for="r-' + s.id + '">' + esc(t("add.qReason")) + "</label>" +
            '<textarea id="r-' + s.id + '" rows="2" maxlength="500" data-reason="' + s.id + '">' + esc(reasons[s.id] || "") + "</textarea>" +
            '<p class="tale-actions"><button class="btn btn-danger btn-sm" type="button" data-tale-act="reject" data-id="' + s.id + '">' + esc(t("add.qRejectSend")) + "</button>" +
            '<button class="btn btn-quiet btn-sm" type="button" data-tale-act="reject-cancel" data-id="' + s.id + '">' + esc(t("auth.cancel")) + "</button></p></div>"
          : '<p class="tale-actions"><button class="btn btn-primary btn-sm" type="button" data-tale-act="publish" data-id="' + s.id + '">' + esc(t("add.qPublish")) + "</button>" +
            '<button class="btn btn-quiet btn-sm" type="button" data-tale-act="reject-open" data-id="' + s.id + '">' + esc(t("add.qReject")) + "</button></p>") +
        "</article>";
    }).join("");
  }

  async function publish(s) {
    const id = s.storyId || s.id;
    const ref = F.doc(db, "tales", id);
    let publishedAt = F.serverTimestamp();
    if (s.storyId) {
      const old = await F.getDoc(ref);
      if (old.exists() && old.data().publishedAt) publishedAt = old.data().publishedAt;
    }
    // The author may have renamed themselves since sending.
    let authorName = s.authorName;
    try {
      const u = await F.getDoc(F.doc(db, "users", s.uid));
      if (u.exists() && u.data().name) authorName = u.data().name;
    } catch (e) { /* keep the name from the submission */ }
    const tale = { uid: s.uid, authorName, publishedAt, updatedAt: F.serverTimestamp(), from: s.id };
    FIELDS.forEach((f) => { tale[f] = s[f]; });
    if (s.origin) tale.origin = s.origin; // only a classic has it
    tale.ai = s.ai === true; // submissions sent before the AI mark have none
    tale.place = typeof s.place === "string" ? s.place : ""; // and before the map, no place
    ["cover", "series", "part", "tags", "warns"].forEach((f) => { if (s[f] !== undefined) tale[f] = s[f]; }); // only if its author gave them
    const listed = await ctx.catalogState(); // the story's catalog entry goes in the same batch
    const batch = F.writeBatch(db);
    batch.set(ref, tale);
    batch.delete(F.doc(db, "submissions", s.id));
    if (listed) ctx.catalogPut(batch, id, tale, listed.get(id));
    ctx.logTale(batch, "publish", id, tale, ctx.stampKey("publish", s.id, s.updatedAt));
    await batch.commit();
    return id;
  }

  document.querySelector("main").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-tale-act]");
    if (!btn || btn.disabled) return;
    const act = btn.getAttribute("data-tale-act"), id = btn.getAttribute("data-id");
    if (act === "reject-open") { rejecting.add(id); render(); const a = queueBox.querySelector('[data-reason="' + id + '"]'); if (a) a.focus(); return; }
    if (act === "reject-cancel") { rejecting.delete(id); delete reasons[id]; render(); return; }
    const sub = (ctx.pending() || []).find((x) => x.id === id);
    let task = null, done = "";
    if (act === "withdraw") {
      if (!confirm(t("add.withdrawAsk"))) return;
      // a published story the team returned had versions kept; they go with its last copy
      const back = !(mySubs || []).some((s) => s.id === id && s.storyId);
      task = async () => { await F.deleteDoc(F.doc(db, "submissions", id)); if (back) await ctx.dropVersions(id); };
      done = "add.withdrawn";
      if (form && mode.kind === "sub" && mode.id === id) { history.replaceState(null, "", location.pathname + location.search); modeKey = ""; }
    } else if (act === "undo") {
      if (!confirm(t("add.undoAsk"))) return;
      task = () => ctx.undoEdit(id);
      done = "add.undone";
    } else if (act === "takedown") {
      if (!confirm(t("tale.removeAsk"))) return;
      task = async () => {
        await ctx.dropVoices(id, me.user.uid);
        const listed = await ctx.catalogState();
        const batch = F.writeBatch(db);
        batch.delete(F.doc(db, "tales", id));
        if (listed && listed.has(id)) ctx.catalogDrop(batch, id);
        await batch.commit();
        await ctx.dropVersions(id);
      };
      done = "tale.removed";
    } else if (act === "publish" && sub) {
      task = async () => {
        const taleId = await publish(sub);
        toast(t("add.published"));
        return taleId;
      };
    } else if (act === "reject" && sub) {
      const area = queueBox.querySelector('[data-reason="' + id + '"]');
      const reason = (area ? area.value : "").replace(/\s+/g, " ").trim();
      if (reason.length < 3) { toast(t("add.errReason")); if (area) area.focus(); return; }
      task = async () => {
        const batch = F.writeBatch(db);
        batch.update(F.doc(db, "submissions", id), { status: "rejected", reason: reason.slice(0, 500) });
        ctx.logTale(batch, "reject", id, { title: sub.title, uid: sub.uid, note: reason }, ctx.stampKey("reject", id, sub.updatedAt));
        await batch.commit();
        rejecting.delete(id);
        delete reasons[id];
      };
      done = "add.rejected";
    }
    if (!task) return;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    try {
      await task();
      if (done) toast(t(done));
    } catch (err) {
      toast(errorText(err));
    } finally {
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      ctx.refresh();
    }
  });

  /* ---------- Drawing ---------- */

  function render() {
    watchMine();
    if (form) { renderSeriesList(); applyMode(); showForm(); }
    renderMine();
    renderQueue();
  }

  ctx.onChange(render);
  document.addEventListener("jojo:lang", () => { gateKey = ""; if (form) { renderPicks(); syncForm(); renderDrafts(); } render(); });
  if (form && !/^#(edit|tale|fix)-/.test(location.hash)) { modeKey = "new"; fill(readDraft()); }
  render();
}
