import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RULES = path.resolve(process.env.SITE || path.join(HERE, ".."), "firestore.rules");
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, writeBatch, serverTimestamp, arrayUnion, arrayRemove, collection, query, where, limit, Timestamp, FieldPath, deleteField } from "firebase/firestore";

const env = await initializeTestEnvironment({ projectId: "demo-jojo", firestore: { rules: readFileSync(RULES, "utf8"), host: "127.0.0.1", port: 8080 } });
const db = (uid, verified = true) => env.authenticatedContext(uid, { email_verified: verified }).firestore();
const anon = env.unauthenticatedContext().firestore();
let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL:", name, "-", e.message.split("\n")[0]); } }

const longAgo = Timestamp.fromMillis(Date.now() - 3600e3);
const daysAgo = Timestamp.fromMillis(Date.now() - 2 * 86400e3); // readers who may post links
async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const s = c.firestore();
    for (const [uid, name] of [["alice", "Алиса"], ["bob", "Боб"], ["mod", "Модератор"], ["evil", "Злодей"], ["fresh", "Новичок"]])
      await setDoc(doc(s, "users", uid), { name, avatar: "sigil-1", photoURL: null, createdAt: daysAgo, lastCommentAt: longAgo });
    await setDoc(doc(s, "admins", "mod"), { role: "owner" });
    await setDoc(doc(s, "bans", "evil"), { by: "mod", at: longAgo });
    await setDoc(doc(s, "comments", "CommentOneAaaaaaaaaa"), { thread: "story-1", parent: null, uid: "alice", name: "Алиса", avatar: "sigil-1", photoURL: null, text: "Первый", createdAt: longAgo, likedBy: [], hidden: false, deleted: false });
    await setDoc(doc(s, "comments", "ReplyOneBbbbbbbbbbbb"), { thread: "story-1", parent: "CommentOneAaaaaaaaaa", uid: "bob", name: "Боб", avatar: "sigil-1", photoURL: null, text: "Ответ", createdAt: longAgo, likedBy: [], hidden: false, deleted: false });
    await setDoc(doc(s, "stories", "story-1"), { likes: 1 });
    await setDoc(doc(s, "likes", "bob"), { stories: ["story-1"], last: "story-1" });
  });
}
// a block or a silence as the site writes it: reason and end date
const later = (h) => Timestamp.fromMillis(Date.now() + h * 3600e3);
const sanction = (by, extra = {}) => ({ by, at: serverTimestamp(), name: "Кто-то", reason: "Оскорбления", until: later(24), ...extra });
function comment(uid, name, extra = {}) {
  return { thread: "story-1", parent: null, uid, name, avatar: "sigil-1", photoURL: null, text: "Привет!", createdAt: serverTimestamp(), likedBy: [], hidden: false, deleted: false, ...extra };
}
// one name, one reader: a profile or a rename takes the name in names/ in the same batch
const nkey = (n) => n.replace(/[A-ZА-Я]/g, (c) => c.toLowerCase()).replace(/[ёЁ]/g, "е").replace(/\s+/g, " ").replace(/\//g, "∕");
function makeProfile(d, uid, data) {
  const b = writeBatch(d);
  b.set(doc(d, "users", uid), data);
  b.set(doc(d, "names", nkey(data.name)), { uid });
  return b.commit();
}
function renameTo(d, uid, name) {
  const b = writeBatch(d);
  b.update(doc(d, "users", uid), { name });
  b.set(doc(d, "names", nkey(name)), { uid });
  return b.commit();
}
const autoId = () => Array.from({ length: 20 }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 62)]).join("");
function post(d, uid, data, id = autoId()) {
  const b = writeBatch(d);
  b.set(doc(d, "comments", id), data);
  b.update(doc(d, "users", uid), { lastCommentAt: serverTimestamp() });
  return b.commit();
}

// What is in the database, past the rules.
async function peek(...path) {
  let x;
  await env.withSecurityRulesDisabled(async (c) => { x = (await getDoc(doc(c.firestore(), ...path))).data(); });
  return x;
}
// The team's decisions go with an entry in a log. Where the changed document cannot name it,
// its id is made of the action, the document and the time the document had.
const keyOf = (action, id, at) => action + "_" + id + "_" + (at ? Math.floor(at.toMillis()) : 0);
async function teamLog(b, d, who, key, action, target, extra = {}) {
  b.set(doc(d, "teamLog", key), { action, target, uid: "", name: "", note: "", by: who, byName: (await peek("users", who)).name, at: serverTimestamp(), ...extra });
}
async function storyLog(b, d, who, key, action, story, extra = {}) {
  b.set(doc(d, "taleLog", key), { action, story, title: "", author: "", note: "", by: who, byName: (await peek("users", who)).name, at: serverTimestamp(), ...extra });
}
// Publishes submission `from` as story `id`, as the site does.
async function publishAs(who, id, data, { from = id, keep = false, log = true, more = () => {} } = {}) {
  const d = db(who), b = writeBatch(d), waiting = await peek("submissions", from);
  b.set(doc(d, "tales", id), data);
  if (!keep) b.delete(doc(d, "submissions", from));
  if (log) await storyLog(b, d, who, keyOf("publish", from, waiting && waiting.updatedAt), "publish", id);
  more(b, d);
  return b.commit();
}
// Returns a published story to its author.
async function returnTale(who, id, { change = {}, reason = "Нет источника", log = true, more = () => {} } = {}) {
  const d = db(who), b = writeBatch(d), x = await peek("tales", id);
  const { publishedAt, updatedAt, from, edit, log: _, ...rest } = x;
  b.delete(doc(d, "tales", id));
  b.set(doc(d, "submissions", id), { ...rest, storyId: null, status: "rejected", reason, createdAt: publishedAt, updatedAt: serverTimestamp(), ...change });
  if (log) await storyLog(b, d, who, keyOf("return", id, updatedAt), "return", id);
  more(b, d);
  return b.commit();
}
// Blocks or silences a reader, or lifts it (data null).
async function punish(who, coll, uid, data, { log = true, entry = {} } = {}) {
  const d = db(who), b = writeBatch(d), was = await peek(coll, uid);
  const action = (data ? "" : "un") + (coll === "bans" ? "ban" : "mute");
  const key = data ? autoId() : keyOf(action, uid, was && was.at);
  if (data) b.set(doc(d, coll, uid), log ? { ...data, log: key } : data); else b.delete(doc(d, coll, uid));
  if (log) b.set(doc(d, "sanctionLog", key), { action, target: uid, name: "Боб", reason: "Оскорбления", until: null, by: who, byName: (await peek("users", who)).name, at: serverTimestamp(), ...entry });
  return b.commit();
}

await seed();
// reading
await t("anyone reads comments", () => assertSucceeds(getDocs(query(collection(anon, "comments"), where("thread", "==", "story-1")))));
await t("anyone reads profiles", () => assertSucceeds(getDoc(doc(anon, "users", "alice"))));
await t("anon cannot read modlog", () => assertFails(getDoc(doc(anon, "modlog", "CommentOneAaaaaaaaaa"))));
await t("reader cannot read modlog", () => assertFails(getDoc(doc(db("alice"), "modlog", "CommentOneAaaaaaaaaa"))));
await t("reader cannot read others' bans", () => assertFails(getDoc(doc(db("alice"), "bans", "evil"))));
// profiles
await t("new profile ok", () => assertSucceeds(makeProfile(db("zed"), "zed", { name: "Зед", avatar: "sigil-3", photoURL: null, createdAt: serverTimestamp() })));
await t("a reader of under a day cannot post links", () => assertFails(post(db("zed"), "zed", comment("zed", "Зед", { avatar: "sigil-3", text: "Смотрите www.spam.example" }))));
await t("a reader of under a day posts without links", () => assertSucceeds(post(db("zed"), "zed", comment("zed", "Зед", { avatar: "sigil-3", text: "Смотрите spam.example" }))));
await t("profile for someone else denied", () => assertFails(setDoc(doc(db("zed"), "users", "yan"), { name: "Ян", avatar: "sigil-3", photoURL: null, createdAt: serverTimestamp() })));
await t("bad avatar denied", () => assertFails(setDoc(doc(db("q1"), "users", "q1"), { name: "Кью", avatar: "evil", photoURL: null, createdAt: serverTimestamp() })));
await t("non-google photo denied", () => assertFails(setDoc(doc(db("q2"), "users", "q2"), { name: "Кью", avatar: "photo", photoURL: "https://evil.example/x.png", createdAt: serverTimestamp() })));
await t("google photo ok", () => assertSucceeds(makeProfile(db("q3"), "q3", { name: "Кью", avatar: "photo", photoURL: "https://lh3.googleusercontent.com/a/abc=s96-c", createdAt: serverTimestamp() })));
await t("one-letter name denied", () => assertFails(updateDoc(doc(db("alice"), "users", "alice"), { name: "А" })));
await t("rename ok", () => assertSucceeds(renameTo(db("alice"), "alice", "Алиса В.")));
await t("fake lastCommentAt denied", () => assertFails(updateDoc(doc(db("alice"), "users", "alice"), { lastCommentAt: Timestamp.fromMillis(Date.now() - 7200e3) })));
await seed();
// creating comments
await t("unverified cannot comment", () => assertFails(post(db("alice", false), "alice", comment("alice", "Алиса"))));
await t("anon cannot comment", () => assertFails(setDoc(doc(anon, "comments", "x"), comment("alice", "Алиса"))));
await t("verified comment ok", () => assertSucceeds(post(db("alice"), "alice", comment("alice", "Алиса"))));
await t("second within 15s denied", () => assertFails(post(db("alice"), "alice", comment("alice", "Алиса"))));
await t("without the profile stamp denied", () => assertFails(setDoc(doc(db("bob"), "comments", "y"), comment("bob", "Боб"))));
await t("spoofed uid denied", () => assertFails(post(db("bob"), "bob", comment("alice", "Алиса"))));
await t("wrong name denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Администрация"))));
await t("empty text denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб", { text: "   " }))));
await t("2001 chars denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб", { text: "x".repeat(2001) }))));
await t("four links denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб", { text: "http://a.com https://b.com www.c.com HTTPS://d.com" }))));
await t("pre-liked denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб", { likedBy: ["bob"] }))));
await t("bad thread denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб", { thread: "admin" }))));
await t("reply to reply denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб", { parent: "ReplyOneBbbbbbbbbbbb" }))));
await t("reply across threads denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб", { parent: "CommentOneAaaaaaaaaa", thread: "story-2" }))));
await t("reply to missing denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб", { parent: "nope" }))));
await t("reply with three links ok", () => assertSucceeds(post(db("bob"), "bob", comment("bob", "Боб", { parent: "CommentOneAaaaaaaaaa", text: "См. https://www.a.com, http://b.com и www.c.com" }))));
await t("banned cannot comment", () => assertFails(post(db("evil"), "evil", comment("evil", "Злодей"))));
await t("project thread ok", () => assertSucceeds(post(db("fresh"), "fresh", comment("fresh", "Новичок", { thread: "project" }))));
await seed();
await t("club thread ok", () => assertSucceeds(post(db("fresh"), "fresh", comment("fresh", "Новичок", { thread: "club-dark" }))));
await t("unknown club denied", () => assertFails(post(db("alice"), "alice", comment("alice", "Алиса", { thread: "club-cooking" }))));
await seed();
// editing, deleting
await t("author edits", () => assertSucceeds(updateDoc(doc(db("alice"), "comments", "CommentOneAaaaaaaaaa"), { text: "Исправлено", editedAt: serverTimestamp() })));
await t("other edits denied", () => assertFails(updateDoc(doc(db("bob"), "comments", "CommentOneAaaaaaaaaa"), { text: "Взлом", editedAt: serverTimestamp() })));
await t("author cannot change likes field freely", () => assertFails(updateDoc(doc(db("alice"), "comments", "CommentOneAaaaaaaaaa"), { likedBy: ["x", "y"] })));
await t("author cannot unhide", () => assertFails(updateDoc(doc(db("alice"), "comments", "CommentOneAaaaaaaaaa"), { hidden: true })));
await t("author soft-deletes", () => assertSucceeds(updateDoc(doc(db("bob"), "comments", "ReplyOneBbbbbbbbbbbb"), { deleted: true, text: "" })));
await t("author wipes name on account deletion", () => assertSucceeds(updateDoc(doc(db("bob"), "comments", "ReplyOneBbbbbbbbbbbb"), { deleted: true, text: "", name: "", photoURL: null })));
await t("deleting cannot rename", () => assertFails(updateDoc(doc(db("alice"), "comments", "CommentOneAaaaaaaaaa"), { deleted: true, text: "", name: "Другое имя" })));
await t("deleting cannot change avatar", () => assertFails(updateDoc(doc(db("alice"), "comments", "CommentOneAaaaaaaaaa"), { deleted: true, text: "", avatar: "sigil-5" })));
await t("hard delete by author denied", () => assertFails(deleteDoc(doc(db("alice"), "comments", "CommentOneAaaaaaaaaa"))));
await t("author name sync ok", async () => { await renameTo(db("alice"), "alice", "Алиса В."); await assertSucceeds(updateDoc(doc(db("alice"), "comments", "CommentOneAaaaaaaaaa"), { name: "Алиса В." })); });
await t("name sync to other name denied", () => assertFails(updateDoc(doc(db("alice"), "comments", "CommentOneAaaaaaaaaa"), { name: "Кто-то" })));
// likes
await t("like self ok", () => assertSucceeds(updateDoc(doc(db("bob"), "comments", "CommentOneAaaaaaaaaa"), { likedBy: arrayUnion("bob") })));
await t("unlike self ok", () => assertSucceeds(updateDoc(doc(db("bob"), "comments", "CommentOneAaaaaaaaaa"), { likedBy: arrayRemove("bob") })));
await t("like as other denied", () => assertFails(updateDoc(doc(db("bob"), "comments", "CommentOneAaaaaaaaaa"), { likedBy: arrayUnion("alice") })));
await t("double like add denied", () => assertFails(updateDoc(doc(db("bob"), "comments", "CommentOneAaaaaaaaaa"), { likedBy: ["bob", "zz"] })));
await t("unverified like denied", () => assertFails(updateDoc(doc(db("bob", false), "comments", "CommentOneAaaaaaaaaa"), { likedBy: arrayUnion("bob") })));
// story likes: the count in stories/{key} and the reader's list in likes/{uid} change together
const likeBatch = (c, uid, key, count, list, last = key) => {
  const b = writeBatch(c);
  b.set(doc(c, "stories", key), { likes: count });
  b.set(doc(c, "likes", uid), { stories: list, last });
  return b.commit();
};
await t("story like create ok", () => assertSucceeds(likeBatch(db("alice"), "alice", "story-2", 1, ["story-2"])));
await t("story like add ok", () => assertSucceeds(likeBatch(db("alice"), "alice", "story-1", 2, ["story-2", "story-1"])));
await t("story like twice denied", () => assertFails(likeBatch(db("alice"), "alice", "story-1", 3, ["story-2", "story-1", "story-1"])));
await t("story like counted twice denied", () => assertFails(likeBatch(db("fresh"), "fresh", "story-1", 4, ["story-1"])));
await t("story count alone denied", () => assertFails(setDoc(doc(db("fresh"), "stories", "story-1"), { likes: 3 })));
await t("story count increment alone denied", () => assertFails(updateDoc(doc(db("fresh"), "stories", "story-1"), { likes: 100 })));
await t("like list alone denied", () => assertFails(setDoc(doc(db("fresh"), "likes", "fresh"), { stories: ["story-1"], last: "story-1" })));
await t("like list for another denied", () => assertFails(likeBatch(db("fresh"), "bob", "story-1", 3, ["story-1", "story-2"], "story-2")));
await t("two stories in one write denied", async () => {
  const c = db("fresh"), b = writeBatch(c);
  b.set(doc(c, "stories", "story-1"), { likes: 3 });
  b.set(doc(c, "stories", "story-2"), { likes: 2 });
  b.set(doc(c, "likes", "fresh"), { stories: ["story-1", "story-2"], last: "story-1" });
  await assertFails(b.commit());
});
await t("like list with a wrong last denied", () => assertFails(likeBatch(db("fresh"), "fresh", "story-1", 3, ["story-1"], "story-2")));
await t("story like extra field denied", async () => {
  const c = db("fresh"), b = writeBatch(c);
  b.set(doc(c, "stories", "story-1"), { likes: 3, likedBy: ["fresh"] });
  b.set(doc(c, "likes", "fresh"), { stories: ["story-1"], last: "story-1" });
  await assertFails(b.commit());
});
await t("story unlike ok", () => assertSucceeds(likeBatch(db("alice"), "alice", "story-1", 1, ["story-2"])));
await t("unlike a story not liked denied", () => assertFails(likeBatch(db("fresh"), "fresh", "story-1", 0, [])));
await t("unverified story like denied", () => assertFails(likeBatch(db("fresh", false), "fresh", "story-1", 2, ["story-1"])));
await t("like lists are private", async () => {
  await assertSucceeds(getDoc(doc(db("alice"), "likes", "alice")));
  await assertFails(getDoc(doc(db("bob"), "likes", "alice")));
  await assertFails(getDoc(doc(anon, "likes", "alice")));
  await assertFails(getDocs(collection(db("mod"), "likes")));
  await assertSucceeds(getDocs(collection(anon, "stories")));
});
await t("old likedBy document is replaced by a count", async () => {
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "stories", "story-5"), { likedBy: ["x", "y"] }));
  await assertSucceeds(likeBatch(db("bob"), "bob", "story-5", 1, ["story-1", "story-5"]));
});
await t("banned cannot like a comment", () => assertFails(updateDoc(doc(db("evil"), "comments", "CommentOneAaaaaaaaaa"), { likedBy: arrayUnion("evil") })));
await t("banned cannot like a story", () => assertFails(likeBatch(db("evil"), "evil", "story-1", 2, ["story-1"])));
await t("banned can take a like back", async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), "stories", "story-4"), { likes: 2 });
    await setDoc(doc(c.firestore(), "likes", "evil"), { stories: ["story-4"], last: "story-4" });
  });
  await assertSucceeds(likeBatch(db("evil"), "evil", "story-4", 1, []));
});
await t("empty like list may be deleted", async () => {
  await assertSucceeds(deleteDoc(doc(db("evil"), "likes", "evil")));
  await assertFails(deleteDoc(doc(db("alice"), "likes", "alice")));
  await assertFails(deleteDoc(doc(db("alice"), "likes", "bob")));
});
// news marked as read: seen/{uid}
await t("author saves what they have seen", () => assertSucceeds(setDoc(doc(db("alice"), "seen", "alice"), { rejected: ["r:x|why"], tales: { AbCdEfGhIjKlMnOpQrSt: 1 } })));
await t("author reads own seen", () => assertSucceeds(getDoc(doc(db("alice"), "seen", "alice"))));
await t("other cannot read seen", () => assertFails(getDoc(doc(db("bob"), "seen", "alice"))));
await t("other cannot write seen", () => assertFails(setDoc(doc(db("bob"), "seen", "alice"), { rejected: [], tales: {} })));
await t("seen extra field denied", () => assertFails(setDoc(doc(db("alice"), "seen", "alice"), { rejected: [], tales: {}, x: 1 })));
await t("seen too long denied", () => assertFails(setDoc(doc(db("alice"), "seen", "alice"), { rejected: Array.from({ length: 201 }, (_, i) => "r" + i), tales: {} })));
await t("author deletes own seen", () => assertSucceeds(deleteDoc(doc(db("alice"), "seen", "alice"))));
// traveller's passport: passport/{uid}
const stampsDoc = (places, extra = {}) => ({ places, at: serverTimestamp(), ...extra });
await t("reader saves their stamps", () => assertSucceeds(setDoc(doc(db("alice"), "passport", "alice"), stampsDoc(["abbey", "oaks"]))));
await t("reader reads own passport", () => assertSucceeds(getDoc(doc(db("alice"), "passport", "alice"))));
await t("other cannot read a passport", () => assertFails(getDoc(doc(db("bob"), "passport", "alice"))));
await t("visitor cannot read a passport", () => assertFails(getDoc(doc(anon, "passport", "alice"))));
await t("other cannot write a passport", () => assertFails(setDoc(doc(db("bob"), "passport", "alice"), stampsDoc(["abbey"]))));
await t("unknown place in passport denied", () => assertFails(setDoc(doc(db("alice"), "passport", "alice"), stampsDoc(["abbey", "moon"]))));
await t("passport extra field denied", () => assertFails(setDoc(doc(db("alice"), "passport", "alice"), stampsDoc(["abbey"], { x: 1 }))));
await t("passport with a made-up time denied", () => assertFails(setDoc(doc(db("alice"), "passport", "alice"), stampsDoc(["abbey"], { at: longAgo }))));
await t("passport too long denied", () => assertFails(setDoc(doc(db("alice"), "passport", "alice"), stampsDoc(Array.from({ length: 101 }, () => "abbey")))));
await t("reader deletes own passport", () => assertSucceeds(deleteDoc(doc(db("alice"), "passport", "alice"))));
// reports
const report = (uid, extra = {}) => ({ comment: "CommentOneAaaaaaaaaa", thread: "story-1", uid, reason: "spam", note: "", at: serverTimestamp(), ...extra });
await t("report ok", () => assertSucceeds(setDoc(doc(db("bob"), "reports", "CommentOneAaaaaaaaaa_bob"), report("bob"))));
await t("report twice denied", () => assertFails(setDoc(doc(db("bob"), "reports", "CommentOneAaaaaaaaaa_bob"), report("bob", { reason: "abuse" }))));
await t("report under another id denied", () => assertFails(setDoc(doc(db("fresh"), "reports", "CommentOneAaaaaaaaaa_x"), report("fresh"))));
await t("report as someone else denied", () => assertFails(setDoc(doc(db("fresh"), "reports", "CommentOneAaaaaaaaaa_bob2"), report("bob2"))));
await t("report own comment denied", () => assertFails(setDoc(doc(db("alice"), "reports", "CommentOneAaaaaaaaaa_alice"), report("alice"))));
await t("report bad reason denied", () => assertFails(setDoc(doc(db("fresh"), "reports", "CommentOneAaaaaaaaaa_fresh"), report("fresh", { reason: "hate" }))));
await t("report long note denied", () => assertFails(setDoc(doc(db("fresh"), "reports", "CommentOneAaaaaaaaaa_fresh"), report("fresh", { note: "x".repeat(301) }))));
await t("report wrong thread denied", () => assertFails(setDoc(doc(db("fresh"), "reports", "CommentOneAaaaaaaaaa_fresh"), report("fresh", { thread: "story-2" }))));
await t("report unverified denied", () => assertFails(setDoc(doc(db("fresh", false), "reports", "CommentOneAaaaaaaaaa_fresh"), report("fresh"))));
await t("report banned denied", () => assertFails(setDoc(doc(db("evil"), "reports", "CommentOneAaaaaaaaaa_evil"), report("evil"))));
await t("reporter reads own", () => assertSucceeds(getDocs(query(collection(db("bob"), "reports"), where("uid", "==", "bob")))));
await t("reader cannot list reports", () => assertFails(getDocs(collection(db("alice"), "reports"))));
await t("visitor cannot read reports", () => assertFails(getDoc(doc(anon, "reports", "CommentOneAaaaaaaaaa_bob"))));
await t("report cannot be edited", () => assertFails(updateDoc(doc(db("bob"), "reports", "CommentOneAaaaaaaaaa_bob"), { note: "ещё" })));
await t("mod lists reports", () => assertSucceeds(getDocs(collection(db("mod"), "reports"))));
await t("other reader cannot dismiss", () => assertFails(deleteDoc(doc(db("alice"), "reports", "CommentOneAaaaaaaaaa_bob"))));
await t("mod dismisses", () => assertSucceeds(deleteDoc(doc(db("mod"), "reports", "CommentOneAaaaaaaaaa_bob"))));
await t("reporter withdraws", async () => { await setDoc(doc(db("fresh"), "reports", "CommentOneAaaaaaaaaa_fresh"), report("fresh")); await assertSucceeds(deleteDoc(doc(db("fresh"), "reports", "CommentOneAaaaaaaaaa_fresh"))); });
await t("story bad id denied", () => assertFails(likeBatch(db("fresh"), "fresh", "hack", 1, ["hack"])));
// moderation
const hide = async (who, id, text, { log = true } = {}) => {
  const d = db(who), b = writeBatch(d), key = autoId();
  const c = await peek("comments", id);
  b.set(doc(d, "modlog", id), { text, uid: c.uid, name: c.name, thread: "story-1", by: who, at: serverTimestamp() });
  b.update(doc(d, "comments", id), { hidden: true, text: "", ...(log ? { log: key } : {}) });
  if (log) await teamLog(b, d, who, key, "hide", id);
  return b.commit();
};
const unhide = async (who, id, text, { log = true } = {}) => {
  const d = db(who), b = writeBatch(d), key = autoId();
  b.update(doc(d, "comments", id), { hidden: false, text, ...(log ? { log: key } : {}) });
  b.delete(doc(d, "modlog", id));
  if (log) await teamLog(b, d, who, key, "unhide", id);
  return b.commit();
};
await t("mod hides without modlog denied", () => assertFails(updateDoc(doc(db("mod"), "comments", "CommentOneAaaaaaaaaa"), { hidden: true, text: "" })));
await t("mod cannot rewrite a comment", () => assertFails(updateDoc(doc(db("mod"), "comments", "CommentOneAaaaaaaaaa"), { text: "Другие слова" })));
await t("mod cannot write modlog alone", () => assertFails(setDoc(doc(db("mod"), "modlog", "CommentOneAaaaaaaaaa"), { text: "x", uid: "alice", name: "Алиса", thread: "story-1", by: "mod", at: serverTimestamp() })));
await t("mod hides with a forged modlog text denied", () => assertFails(hide("mod", "CommentOneAaaaaaaaaa", "Другие слова")));
await t("mod hides", () => assertSucceeds(hide("mod", "CommentOneAaaaaaaaaa", "Исправлено")));
await t("mod cannot edit modlog", () => assertFails(updateDoc(doc(db("mod"), "modlog", "CommentOneAaaaaaaaaa"), { text: "Другие слова" })));
await t("mod hides without an entry in the log denied", () => assertFails(hide("mod", "ReplyOneBbbbbbbbbbbb", "Ответ", { log: false })));
await t("mod restores with other text denied", () => assertFails(unhide("mod", "CommentOneAaaaaaaaaa", "Другие слова")));
await t("mod restores without an entry in the log denied", () => assertFails(unhide("mod", "CommentOneAaaaaaaaaa", "Исправлено", { log: false })));
await t("mod cannot drop modlog of a hidden comment", () => assertFails(deleteDoc(doc(db("mod"), "modlog", "CommentOneAaaaaaaaaa"))));
await t("mod restores", () => assertSucceeds(unhide("mod", "CommentOneAaaaaaaaaa", "Исправлено")));
await t("mod hides again", () => assertSucceeds(hide("mod", "CommentOneAaaaaaaaaa", "Исправлено")));
await t("reader hides denied", () => assertFails(updateDoc(doc(db("bob"), "comments", "ReplyOneBbbbbbbbbbbb"), { hidden: true, text: "" })));
await t("author cannot edit hidden", () => assertFails(updateDoc(doc(db("alice"), "comments", "CommentOneAaaaaaaaaa"), { text: "снова", editedAt: serverTimestamp() })));
await t("mod bans", () => assertSucceeds(punish("mod", "bans", "bob", sanction("mod"))));
await t("a block without an entry in the log denied", () => assertFails(punish("mod", "bans", "alice", sanction("mod"), { log: false })));
await t("mod cannot ban self", () => assertFails(setDoc(doc(db("mod"), "bans", "mod"), sanction("mod"))));
await t("reader bans denied", () => assertFails(setDoc(doc(db("alice"), "bans", "bob"), sanction("alice"))));
await t("banned sees own ban", () => assertSucceeds(getDoc(doc(db("bob"), "bans", "bob"))));
await t("mod unbans", () => assertSucceeds(punish("mod", "bans", "bob", null)));
await t("mod hard-deletes", () => assertSucceeds(deleteDoc(doc(db("mod"), "comments", "ReplyOneBbbbbbbbbbbb"))));
await t("self-made admin denied", () => assertFails(setDoc(doc(db("alice"), "admins", "alice"), { role: "owner" })));
await t("admin flag readable by self", () => assertSucceeds(getDoc(doc(db("mod"), "admins", "mod"))));
await t("admin flag hidden from others", () => assertFails(getDoc(doc(db("alice"), "admins", "mod"))));
await t("profile delete own ok", () => assertSucceeds(deleteDoc(doc(db("fresh"), "users", "fresh"))));

// readers' stories
await seed();
const ID = "AbCdEfGhIjKlMnOpQrSt", ID2 = "ZyXwVuTsRqPoNmLkJiHg";
const content = (extra = {}) => ({ lang: "ru", genre: "myth", title: "Легенда о реке", summary: "Короткое описание истории для карточки.", body: "Слово ".repeat(80), sourceType: "folk", sourceNote: "Записано со слов бабушки", ...extra });
const sub = (uid, name, extra = {}) => ({ ...content(), uid, authorName: name, storyId: null, status: "pending", reason: "", createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
// a send stamps the profile: lastSubmitAt, and the 24-hour count (sends, sendsFrom)
async function send(d, uid, id, data, op = "set") {
  let u = {};
  await env.withSecurityRulesDisabled(async (c) => { u = (await getDoc(doc(c.firestore(), "users", uid))).data() || {}; });
  const fresh = !u.sendsFrom || Date.now() > u.sendsFrom.toMillis() + 864e5;
  const b = writeBatch(d);
  if (op === "set") b.set(doc(d, "submissions", id), data); else b.update(doc(d, "submissions", id), data);
  b.update(doc(d, "users", uid), fresh ? { lastSubmitAt: serverTimestamp(), sendsFrom: serverTimestamp(), sends: 1 } : { lastSubmitAt: serverTimestamp(), sends: u.sends + 1 });
  return b.commit();
}
const unpace = (uid) => env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", uid), { lastSubmitAt: longAgo }));
await t("submit ok", () => assertSucceeds(send(db("alice"), "alice", ID, sub("alice", "Алиса"))));
await t("submit again within a minute denied", () => assertFails(send(db("alice"), "alice", ID2, sub("alice", "Алиса"))));
await t("submit without counting denied", async () => {
  await unpace("alice");
  const d = db("alice"), b = writeBatch(d);
  b.set(doc(d, "submissions", ID2), sub("alice", "Алиса"));
  b.update(doc(d, "users", "alice"), { lastSubmitAt: serverTimestamp() });
  await assertFails(b.commit());
});
await t("a sixth send in 24 hours denied", async () => {
  await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", "fresh"), { lastSubmitAt: longAgo, sendsFrom: longAgo, sends: 5 }));
  await assertFails(send(db("fresh"), "fresh", "FiVeSeNdSfIvEsEnDs01", sub("fresh", "Новичок")));
});
await t("the count cannot be reset early", async () => {
  await assertFails(updateDoc(doc(db("fresh"), "users", "fresh"), { sends: 0 }));
  await assertFails(updateDoc(doc(db("fresh"), "users", "fresh"), { lastSubmitAt: serverTimestamp(), sendsFrom: serverTimestamp(), sends: 1 }));
  await assertFails(deleteField && updateDoc(doc(db("fresh"), "users", "fresh"), { sendsFrom: deleteField(), sends: deleteField() }));
});
await t("a new day starts a new count", async () => {
  await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", "fresh"), { lastSubmitAt: longAgo, sendsFrom: Timestamp.fromMillis(Date.now() - 25 * 3600e3), sends: 5 }));
  await assertSucceeds(send(db("fresh"), "fresh", "FiVeSeNdSfIvEsEnDs01", sub("fresh", "Новичок")));
  await env.withSecurityRulesDisabled((c) => deleteDoc(doc(c.firestore(), "submissions", "FiVeSeNdSfIvEsEnDs01")));
});
await t("submit without stamping denied", () => assertFails(setDoc(doc(db("bob"), "submissions", ID2), sub("bob", "Боб"))));
await t("submit unverified denied", () => assertFails(send(db("bob", false), "bob", ID2, sub("bob", "Боб"))));
await t("submit banned denied", () => assertFails(send(db("evil"), "evil", ID2, sub("evil", "Злодей"))));
await t("submit as other denied", () => assertFails(send(db("bob"), "bob", ID2, sub("alice", "Алиса"))));
await t("submit wrong name denied", () => assertFails(send(db("bob"), "bob", ID2, sub("bob", "Не Боб"))));
await t("submit already approved denied", () => assertFails(send(db("bob"), "bob", ID2, sub("bob", "Боб", { status: "approved" }))));
await t("submit short text denied", () => assertFails(send(db("bob"), "bob", ID2, sub("bob", "Боб", { body: "Коротко" }))));
await t("submit bad genre denied", () => assertFails(send(db("bob"), "bob", ID2, sub("bob", "Боб", { genre: "horror" }))));
await t("submit folk without source denied", () => assertFails(send(db("bob"), "bob", ID2, sub("bob", "Боб", { sourceNote: " " }))));
await t("a classic names its author; other stories cannot", async () => {
  await assertFails(send(db("bob"), "bob", ID2, sub("bob", "Боб", { sourceType: "classic" })));
  await assertFails(send(db("bob"), "bob", ID2, sub("bob", "Боб", { sourceType: "classic", origin: " " })));
  await assertFails(send(db("bob"), "bob", ID2, sub("bob", "Боб", { sourceType: "classic", origin: "П".repeat(101) })));
  await assertFails(send(db("bob"), "bob", ID2, sub("bob", "Боб", { origin: "А. С. Пушкин" })));
  let before;
  await env.withSecurityRulesDisabled(async (c) => { before = (await getDoc(doc(c.firestore(), "users", "bob"))).data(); });
  const id = "ClAsSiCcLaSsIcClAs01", classic = { sourceType: "classic", origin: "А. С. Пушкин" };
  await assertSucceeds(send(db("bob"), "bob", id, sub("bob", "Боб", classic)));
  const publish = (origin) => publishAs("mod", id, { ...content(classic), origin, uid: "bob", authorName: "Боб", publishedAt: serverTimestamp(), updatedAt: serverTimestamp(), from: id });
  await assertFails(publish("Другой автор"));
  await assertSucceeds(publish("А. С. Пушкин"));
  await env.withSecurityRulesDisabled(async (c) => {
    await deleteDoc(doc(c.firestore(), "tales", id));
    await setDoc(doc(c.firestore(), "users", "bob"), before);
  });
});
await t("submit bad id denied", () => assertFails(send(db("bob"), "bob", "short", sub("bob", "Боб"))));
await t("submit unknown language denied", () => assertFails(send(db("bob"), "bob", ID2, sub("bob", "Боб", { lang: "de" }))));
await t("submit own without note, in Ukrainian, ok", () => assertSucceeds(send(db("bob"), "bob", ID2, sub("bob", "Боб", { lang: "uk", sourceType: "own", sourceNote: "" }))));
await t("submit with the AI mark ok; a non-boolean mark denied", async () => {
  let before;
  await env.withSecurityRulesDisabled(async (c) => { before = (await getDoc(doc(c.firestore(), "users", "bob"))).data(); });
  await unpace("bob");
  await assertFails(send(db("bob"), "bob", "AiMarkAiMarkAiMark02", sub("bob", "Боб", { ai: "yes" })));
  await assertSucceeds(send(db("bob"), "bob", "AiMarkAiMarkAiMark01", sub("bob", "Боб", { ai: true })));
  // put back: the submission and bob's send count, for the tests below
  await env.withSecurityRulesDisabled(async (c) => {
    await deleteDoc(doc(c.firestore(), "submissions", "AiMarkAiMarkAiMark01"));
    await setDoc(doc(c.firestore(), "users", "bob"), before);
  });
});
await t("author reads own", () => assertSucceeds(getDocs(query(collection(db("alice"), "submissions"), where("uid", "==", "alice")))));
await t("other cannot read", () => assertFails(getDoc(doc(db("bob"), "submissions", ID))));
await t("visitor cannot read", () => assertFails(getDoc(doc(anon, "submissions", ID))));
await t("mod lists pending", () => assertSucceeds(getDocs(query(collection(db("mod"), "submissions"), where("status", "==", "pending")))));
const sendBack = async (who, id, reason, { log = true } = {}) => {
  const d = db(who), b = writeBatch(d), x = await peek("submissions", id);
  b.update(doc(d, "submissions", id), { status: "rejected", reason });
  if (log) await storyLog(b, d, who, keyOf("reject", id, x.updatedAt), "reject", id, { note: reason });
  return b.commit();
};
await t("mod rejects without an entry in the log denied", () => assertFails(sendBack("mod", ID, "Нет источника", { log: false })));
await t("mod rejects with reason", () => assertSucceeds(sendBack("mod", ID, "Нет источника")));
await t("mod reject without reason denied", () => assertFails(sendBack("mod", ID2, "")));
await t("mod cannot delete a submission", () => assertFails(deleteDoc(doc(db("mod"), "submissions", ID2))));
await t("author cannot approve", () => assertFails(updateDoc(doc(db("bob"), "submissions", ID2), { status: "approved" })));
await t("author resends after a minute", async () => {
  await unpace("alice");
  await assertSucceeds(send(db("alice"), "alice", ID, { title: "Легенда о реке (2)", status: "pending", reason: "", updatedAt: serverTimestamp() }, "update"));
});
await t("resend cannot change createdAt", async () => {
  await unpace("alice");
  await assertFails(send(db("alice"), "alice", ID, { createdAt: longAgo, updatedAt: serverTimestamp() }, "update"));
});
const tale = (uid, name, extra = {}) => ({ ...content(), uid, authorName: name, publishedAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
await t("reader cannot publish", () => assertFails(setDoc(doc(db("alice"), "tales", ID), tale("alice", "Алиса"))));
// moderators' log of story decisions
const logEntry = (action, story, extra = {}) => ({ action, story, title: "Легенда о реке", author: "alice", note: "", by: "mod", byName: "Модератор", at: serverTimestamp(), ...extra });
const TITLE2 = { title: "Легенда о реке (2)", from: ID };
await t("mod cannot publish without a submission", () => assertFails(publishAs("mod", "NoSuchSubNoSuchSub01", tale("alice", "Алиса", { from: "NoSuchSubNoSuchSub01" }))));
await t("mod cannot publish under another author", () => assertFails(publishAs("mod", ID, tale("bob", "Боб", TITLE2))));
await t("mod cannot change the text when publishing", () => assertFails(publishAs("mod", ID, tale("alice", "Алиса", { title: "Другое название", from: ID }))));
await t("mod cannot add the AI mark when publishing", () => assertFails(publishAs("mod", ID, tale("alice", "Алиса", { ...TITLE2, ai: true }))));
await t("mod cannot publish and keep the submission", () => assertFails(publishAs("mod", ID, tale("alice", "Алиса", TITLE2), { keep: true })));
await t("mod cannot publish without an entry in the log", () => assertFails(publishAs("mod", ID, tale("alice", "Алиса", TITLE2), { log: false })));
await t("mod publishes", () => assertSucceeds(publishAs("mod", ID, tale("alice", "Алиса", TITLE2))));
await t("log of a publication that did not happen denied", () => assertFails(setDoc(doc(collection(db("mod"), "taleLog")), logEntry("publish", ID2))));
await t("log of a takedown that did not happen denied", () => assertFails(setDoc(doc(collection(db("mod"), "taleLog")), logEntry("return", ID))));
await t("log of a refusal that did not happen denied", () => assertFails(setDoc(doc(collection(db("mod"), "taleLog")), logEntry("reject", ID2))));
await t("log under another moderator denied", () => assertFails(setDoc(doc(collection(db("mod"), "taleLog")), logEntry("dismiss", ID, { by: "alice" }))));
await t("log with a wrong name denied", () => assertFails(setDoc(doc(collection(db("mod"), "taleLog")), logEntry("dismiss", ID, { byName: "Кто-то" }))));
await t("log with an old date denied", () => assertFails(setDoc(doc(collection(db("mod"), "taleLog")), logEntry("dismiss", ID, { at: longAgo }))));
await t("log unknown action denied", () => assertFails(setDoc(doc(collection(db("mod"), "taleLog")), logEntry("delete", ID))));
await t("reader cannot write the log", () => assertFails(setDoc(doc(collection(db("alice"), "taleLog")), logEntry("dismiss", ID, { by: "alice", byName: "Алиса" }))));
await t("mod logs dismissed reports", () => assertSucceeds(setDoc(doc(db("mod"), "taleLog", "LogDismissAaaaaaaaaa"), logEntry("dismiss", ID))));
await t("log cannot be edited or deleted", async () => {
  await assertFails(updateDoc(doc(db("mod"), "taleLog", "LogDismissAaaaaaaaaa"), { note: "другое" }));
  await assertFails(deleteDoc(doc(db("mod"), "taleLog", "LogDismissAaaaaaaaaa")));
});
await t("only moderators read the log", async () => {
  await assertSucceeds(getDocs(collection(db("mod"), "taleLog")));
  await assertFails(getDocs(collection(db("alice"), "taleLog")));
  await assertFails(getDoc(doc(anon, "taleLog", "LogDismissAaaaaaaaaa")));
});
await t("anyone reads tales", () => assertSucceeds(getDoc(doc(anon, "tales", ID))));
await t("mod publish invalid denied", () => assertFails(setDoc(doc(db("mod"), "tales", ID2), tale("bob", "Боб", { body: "мало" }))));
await t("author cannot edit tale directly", () => assertFails(updateDoc(doc(db("alice"), "tales", ID), { title: "Новое имя" })));
await t("author edit goes through a submission", async () => {
  await unpace("alice");
  await assertSucceeds(send(db("alice"), "alice", "EdItEdItEdItEdIt0001", sub("alice", "Алиса", { storyId: ID })));
});
await t("edit of someone else's tale denied", () => assertFails(send(db("fresh"), "fresh", "EdItEdItEdItEdIt0002", sub("fresh", "Новичок", { storyId: ID }))));
await t("author renames on tale", async () => {
  await renameTo(db("alice"), "alice", "Алиса Р.");
  await assertSucceeds(updateDoc(doc(db("alice"), "tales", ID), { authorName: "Алиса Р." }));
});
await t("other cannot rename tale", () => assertFails(updateDoc(doc(db("bob"), "tales", ID), { authorName: "Боб" })));
await t("tale likes and comments", async () => {
  let own = [];
  await env.withSecurityRulesDisabled(async (c) => { own = (await getDoc(doc(c.firestore(), "likes", "bob"))).data().stories; });
  await assertSucceeds(likeBatch(db("bob"), "bob", "tale-" + ID, 1, own.concat("tale-" + ID)));
  await assertSucceeds(post(db("bob"), "bob", comment("bob", "Боб", { thread: "tale-" + ID })));
});
await t("bad tale key denied", () => assertFails(likeBatch(db("fresh"), "fresh", "tale-x", 1, ["tale-x"])));
await t("other cannot take down", () => assertFails(deleteDoc(doc(db("bob"), "tales", ID))));
await t("mod returns a story to its author", async () => {
  const ID3 = "TaKeNdOwNtAkEnDoWn03";
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "tales", ID3), tale("bob", "Боб", { publishedAt: longAgo, updatedAt: longAgo, from: ID3 })));
  await assertFails(deleteDoc(doc(db("mod"), "tales", ID3)));
  await assertFails(returnTale("mod", ID3, { log: false }));
  await assertFails(returnTale("mod", ID3, { reason: "" }));
  await assertFails(returnTale("mod", ID3, { change: { body: "Другой текст. ".repeat(40) } }));
  await assertFails(returnTale("mod", ID3, { change: { uid: "alice" } }));
  await assertFails(returnTale("bob", ID3));
  await assertSucceeds(returnTale("mod", ID3));
  await assertSucceeds(getDoc(doc(db("bob"), "submissions", ID3)).then((x) => { if (x.data().reason !== "Нет источника") throw new Error("no reason"); }));
  // corrected and sent again, it is published at its old address
  const before = await peek("users", "bob");
  await unpace("bob");
  await assertSucceeds(send(db("bob"), "bob", ID3, { body: "Новый текст. ".repeat(40), status: "pending", reason: "", updatedAt: serverTimestamp() }, "update"));
  await assertSucceeds(publishAs("mod", ID3, tale("bob", "Боб", { body: "Новый текст. ".repeat(40), from: ID3 })));
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "users", "bob"), before));
});
await t("an edit of a story returned meanwhile may be sent again", async () => {
  const S = "ReTuRnEdReTuRnEd0001", E = "ReTuRnEdReTuRnEd0002", before = await peek("users", "bob");
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "submissions", E), sub("bob", "Боб", { storyId: S, createdAt: longAgo, updatedAt: longAgo })));
  await unpace("bob");
  await assertSucceeds(send(db("bob"), "bob", E, { title: "Поправленная", status: "pending", reason: "", updatedAt: serverTimestamp() }, "update"));
  await unpace("bob");
  await assertFails(send(db("bob"), "bob", "ReTuRnEdReTuRnEd0003", sub("bob", "Боб", { storyId: S })));
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "users", "bob"), before));
});
await t("mod sends a story back and logs it", () => assertSucceeds(sendBack("mod", ID2, "Нет источника")));
await t("author takes down", () => assertSucceeds(deleteDoc(doc(db("alice"), "tales", ID))));
await t("author withdraws submission", () => assertSucceeds(deleteDoc(doc(db("bob"), "submissions", ID2))));

// catalog of published stories: one document, written together with the stories
await seed();
{
  const cat = (d) => doc(d, "catalog", "tales");
  const entry = (uid, name, extra = {}) => ({ lang: "ru", genre: content().genre, title: content().title, summary: content().summary, uid, authorName: name, words: 300, publishedAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
  const publishWith = async (who, id, uid, name, catExtra = {}, withCatalog = true) => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "submissions", id), { ...sub(uid, name), createdAt: longAgo, updatedAt: longAgo }));
    return publishAs(who, id, tale(uid, name, { from: id }), { more: (b, d) => { if (withCatalog) b.update(cat(d), new FieldPath("items", id), entry(uid, name, catExtra), "last", id); } });
  };
  const rename = (d, id, name, { tale: onTale = true, catalog = true, extra = {} } = {}) => {
    const b = writeBatch(d);
    if (onTale) b.update(doc(d, "tales", id), { authorName: name });
    if (catalog) b.update(cat(d), new FieldPath("items", id, "authorName"), name, ...Object.entries(extra).flatMap(([k, v]) => [new FieldPath("items", id, k), v]), "last", id);
    return b.commit();
  };
  const takeDown = (d, id, { tale: onTale = true, catalog = true } = {}) => {
    const b = writeBatch(d);
    if (onTale) b.delete(doc(d, "tales", id));
    if (catalog) b.update(cat(d), new FieldPath("items", id), deleteField(), "last", id);
    return b.commit();
  };
  const C1 = "CataCataCataCataCat1", C2 = "CataCataCataCataCat2", C3 = "CataCataCataCataCat3";
  await t("catalog: reader cannot create it", () => assertFails(setDoc(cat(db("alice")), { items: {}, last: "" })));
  await t("catalog: moderator creates it", () => assertSucceeds(setDoc(cat(db("mod")), { items: {}, last: "" })));
  await t("catalog: anyone reads it", () => assertSucceeds(getDoc(cat(anon))));
  await t("catalog: extra field denied", () => assertFails(setDoc(cat(db("mod")), { items: {}, last: "", x: 1 })));
  await t("catalog: publishing without the entry denied", () => assertFails(publishWith("mod", C1, "alice", "Алиса", {}, false)));
  await t("catalog: entry with another title denied", () => assertFails(publishWith("mod", C1, "alice", "Алиса", { title: "Другое" })));
  await t("catalog: moderator publishes with the entry", () => assertSucceeds(publishWith("mod", C1, "alice", "Алиса")));
  await t("catalog: second story", () => assertSucceeds(publishWith("mod", C2, "bob", "Боб")));
  await t("catalog: the team cannot empty it or touch another story", async () => {
    await assertFails(setDoc(cat(db("mod")), { items: {}, last: C1 }));
    await assertFails(updateDoc(cat(db("mod")), new FieldPath("items", C1, "title"), "Другое", "last", C1));
    await assertFails(updateDoc(cat(db("mod")), new FieldPath("items", C2), deleteField(), "last", C2));
    await assertFails(updateDoc(cat(db("mod")), new FieldPath("items", C1, "voice"), true, new FieldPath("items", C2, "voice"), true, "last", C1));
  });
  await t("catalog: reader cannot add an entry", () => assertFails(updateDoc(cat(db("bob")), new FieldPath("items", C3), entry("bob", "Боб"), "last", C3)));
  await renameTo(db("alice"), "alice", "Алиса Р.");
  await t("catalog: rename on the story alone denied", () => assertFails(rename(db("alice"), C1, "Алиса Р.", { catalog: false })));
  await t("catalog: rename in the catalog alone denied", () => assertFails(rename(db("alice"), C1, "Алиса Р.", { tale: false })));
  await t("catalog: rename that also changes the title denied", () => assertFails(rename(db("alice"), C1, "Алиса Р.", { extra: { title: "Моё" } })));
  await t("catalog: renaming someone else's entry denied", () => assertFails(rename(db("alice"), C2, "Алиса Р.")));
  await t("catalog: \"last\" naming another story denied", async () => {
    const d = db("alice"), b = writeBatch(d);
    b.update(doc(d, "tales", C1), { authorName: "Алиса Р." });
    b.update(cat(d), new FieldPath("items", C1, "authorName"), "Алиса Р.", "last", C2);
    await assertFails(b.commit());
  });
  await t("catalog: author renames story and entry", () => assertSucceeds(rename(db("alice"), C1, "Алиса Р.")));
  // the mark of the author's reading: a moderator puts it on, the author takes it off with the reading
  const mark = (d, id, on, { reading = false, extra = {} } = {}) => {
    const b = writeBatch(d);
    if (reading) b.delete(doc(d, "voices", id));
    b.update(cat(d), new FieldPath("items", id, "voice"), on ? true : deleteField(), ...Object.entries(extra).flatMap(([k, v]) => [new FieldPath("items", id, k), v]), "last", id);
    return b.commit();
  };
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "voices", C1), { uid: "alice", id: "ReadingOneAaaaaaaaaa", secs: 9, at: longAgo }));
  await t("reading mark: the author cannot put it on", () => assertFails(mark(db("alice"), C1, true)));
  await t("reading mark: a moderator does", () => assertSucceeds(mark(db("mod"), C1, true)));
  await t("reading mark: stays while the reading is there", () => assertFails(mark(db("alice"), C1, false)));
  await t("reading mark: another reader cannot take it off", () => assertFails(mark(db("bob"), C1, false)));
  await t("reading mark: nothing else changes with it", () => assertFails(mark(db("alice"), C1, false, { reading: true, extra: { title: "Моё" } })));
  await t("reading mark: a renamed story keeps it", () => assertSucceeds(rename(db("alice"), C1, "Алиса Р.")));
  await t("reading mark: goes with the reading", () => assertSucceeds(mark(db("alice"), C1, false, { reading: true })));
  await t("catalog: taking down without the entry denied", () => assertFails(takeDown(db("alice"), C1, { catalog: false })));
  await t("catalog: dropping the entry of a story still up denied", () => assertFails(takeDown(db("alice"), C1, { tale: false })));
  await t("catalog: other reader cannot drop the entry", () => assertFails(takeDown(db("bob"), C1)));
  // the AI mark: a moderator puts it on (or takes it off) with the catalog entry; an edit keeps it
  const aiMark = async (who, id, ai, { catalog = true, log = true, action = ai ? "aimark" : "aiunmark" } = {}) => {
    const d = db(who), b = writeBatch(d), key = autoId();
    b.update(doc(d, "tales", id), { ai, ...(log ? { log: key } : {}) });
    if (catalog) b.update(cat(d), new FieldPath("items", id, "ai"), ai, "last", id);
    if (log) await storyLog(b, d, who, key, action, id);
    return b.commit();
  };
  await t("ai mark: without the catalog entry denied", () => assertFails(aiMark("mod", C2, true, { catalog: false })));
  await t("ai mark: the author cannot put it on", () => assertFails(aiMark("bob", C2, true, { log: false })));
  await t("ai mark: a log entry that does not match, or none, denied", async () => {
    await assertFails(aiMark("mod", C2, true, { action: "aiunmark" }));
    await assertFails(aiMark("mod", C2, true, { log: false }));
  });
  await t("ai mark: a moderator puts it on", () => assertSucceeds(aiMark("mod", C2, true)));
  await t("ai mark: the author cannot take it off", () => assertFails(aiMark("bob", C2, false, { log: false })));
  await t("ai mark: an edit without the mark denied, with it ok", async () => {
    let before;
    await env.withSecurityRulesDisabled(async (c) => { before = (await getDoc(doc(c.firestore(), "users", "bob"))).data(); });
    await unpace("bob");
    await assertFails(send(db("bob"), "bob", "AiEditAiEditAiEdit01", sub("bob", "Боб", { storyId: C2, ai: false })));
    await assertSucceeds(send(db("bob"), "bob", "AiEditAiEditAiEdit01", sub("bob", "Боб", { storyId: C2, ai: true })));
    await env.withSecurityRulesDisabled(async (c) => {
      await deleteDoc(doc(c.firestore(), "submissions", "AiEditAiEditAiEdit01"));
      await setDoc(doc(c.firestore(), "users", "bob"), before);
    });
  });
  await t("ai mark: a moderator takes it off", () => assertSucceeds(aiMark("mod", C2, false)));
  await t("catalog: author takes the story down with its entry", () => assertSucceeds(takeDown(db("alice"), C1)));
  await t("catalog: moderator returns a story with its entry", async () => {
    await assertFails(returnTale("mod", C2));
    await assertSucceeds(returnTale("mod", C2, { more: (b, d) => b.update(cat(d), new FieldPath("items", C2), deleteField(), "last", C2) }));
  });
  await t("catalog: reader cannot delete it", () => assertFails(deleteDoc(cat(db("alice")))));
  await t("catalog: entries are gone", async () => {
    const snap = await getDoc(cat(anon));
    if (Object.keys(snap.data().items).length) throw new Error("entries left: " + Object.keys(snap.data().items));
  });
}

// ids end up in HTML attributes: only automatic-looking ids are accepted
await seed();
await t("comment with an odd id denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб"), 'x" onmouseover="alert(1)" a="')));
await t("comment with a short id denied", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб"), "abc")));
await t("comment with an automatic id ok", () => assertSucceeds(post(db("bob"), "bob", comment("bob", "Боб"))));
await t("report on an odd comment id denied", async () => {
  const odd = 'y" onfocus="alert(1)';
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "comments", odd), { thread: "story-1", parent: null, uid: "alice", name: "Алиса", avatar: "sigil-1", photoURL: null, text: "old", createdAt: longAgo, likedBy: [], hidden: false, deleted: false }));
  await assertFails(setDoc(doc(db("fresh"), "reports", odd + "_fresh"), { comment: odd, thread: "story-1", uid: "fresh", reason: "spam", note: "", at: serverTimestamp() }));
});

// reports on published stories
await seed();
{
  const T = "TaleTaleTaleTaleTal1";
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "tales", T), { uid: "alice", title: "x" }));
  const rep = (uid, extra = {}) => ({ tale: T, uid, reason: "source", note: "Это рассказ Гоголя", at: serverTimestamp(), ...extra });
  await t("story report ok", () => assertSucceeds(setDoc(doc(db("bob"), "taleReports", T + "_bob"), rep("bob"))));
  await t("story report twice denied", () => assertFails(setDoc(doc(db("bob"), "taleReports", T + "_bob"), rep("bob", { reason: "spam" }))));
  await t("story report under another id denied", () => assertFails(setDoc(doc(db("fresh"), "taleReports", T + "_x"), rep("fresh"))));
  await t("story report as someone else denied", () => assertFails(setDoc(doc(db("fresh"), "taleReports", T + "_bob2"), rep("bob2"))));
  await t("report own story denied", () => assertFails(setDoc(doc(db("alice"), "taleReports", T + "_alice"), rep("alice"))));
  await t("story report bad reason denied", () => assertFails(setDoc(doc(db("fresh"), "taleReports", T + "_fresh"), rep("fresh", { reason: "boring" }))));
  await t("story report long note denied", () => assertFails(setDoc(doc(db("fresh"), "taleReports", T + "_fresh"), rep("fresh", { note: "x".repeat(301) }))));
  await t("story report on a missing story denied", () => assertFails(setDoc(doc(db("fresh"), "taleReports", "NoSuchTaleNoSuchTal1_fresh"), rep("fresh", { tale: "NoSuchTaleNoSuchTal1" }))));
  await t("story report odd id denied", () => assertFails(setDoc(doc(db("fresh"), "taleReports", 'x"y_fresh'), rep("fresh", { tale: 'x"y' }))));
  await t("story report unverified denied", () => assertFails(setDoc(doc(db("fresh", false), "taleReports", T + "_fresh"), rep("fresh"))));
  await t("story report banned denied", () => assertFails(setDoc(doc(db("evil"), "taleReports", T + "_evil"), rep("evil"))));
  await t("reporter reads own story report", () => assertSucceeds(getDoc(doc(db("bob"), "taleReports", T + "_bob"))));
  await t("others cannot read story reports", () => assertFails(getDoc(doc(db("alice"), "taleReports", T + "_bob"))));
  await t("mod lists story reports", () => assertSucceeds(getDocs(collection(db("mod"), "taleReports"))));
  await t("story report cannot be edited", () => assertFails(updateDoc(doc(db("bob"), "taleReports", T + "_bob"), { note: "ещё" })));
  await t("author cannot dismiss", () => assertFails(deleteDoc(doc(db("alice"), "taleReports", T + "_bob"))));
  await t("mod dismisses story report", () => assertSucceeds(deleteDoc(doc(db("mod"), "taleReports", T + "_bob"))));
  await t("reporter withdraws story report", async () => { await setDoc(doc(db("fresh"), "taleReports", T + "_fresh"), rep("fresh")); await assertSucceeds(deleteDoc(doc(db("fresh"), "taleReports", T + "_fresh"))); });
}

// the team: an owner (role "owner", set in the console) adds and removes moderators
await seed();
{
  const mod = (by = "mod") => ({ role: "moderator", by, at: serverTimestamp() });
  await t("owner adds a moderator", () => assertSucceeds(setDoc(doc(db("mod"), "admins", "alice"), mod())));
  await t("a moderator cannot add another", () => assertFails(setDoc(doc(db("alice"), "admins", "bob"), mod("alice"))));
  await t("a reader cannot add themselves", () => assertFails(setDoc(doc(db("bob"), "admins", "bob"), mod("bob"))));
  await t("nobody makes an owner from the site", () => assertFails(setDoc(doc(db("mod"), "admins", "bob"), { role: "owner", by: "mod", at: serverTimestamp() })));
  await t("owner cannot add a blocked reader", () => assertFails(setDoc(doc(db("mod"), "admins", "evil"), mod())));
  await t("owner cannot add an account without a profile", () => assertFails(setDoc(doc(db("mod"), "admins", "ghost"), mod())));
  await t("owner cannot sign for someone else", () => assertFails(setDoc(doc(db("mod"), "admins", "bob"), mod("alice"))));
  await t("the team reads the list, readers do not", async () => {
    await assertSucceeds(getDocs(collection(db("alice"), "admins")));
    await assertFails(getDocs(collection(db("bob"), "admins")));
    await assertSucceeds(getDoc(doc(db("bob"), "admins", "bob")));
  });
  await t("a moderator cannot block the owner", () => assertFails(punish("alice", "bans", "mod", sanction("alice"))));
  await t("the owner cannot block a moderator", () => assertFails(punish("mod", "bans", "alice", sanction("mod"))));
  await t("a moderator silences a reader", () => assertSucceeds(punish("alice", "mutes", "bob", sanction("alice"))));
  await t("a moderator cannot silence the owner", () => assertFails(punish("alice", "mutes", "mod", sanction("alice"))));
  await t("a moderator cannot remove another", () => assertFails(deleteDoc(doc(db("alice"), "admins", "mod"))));
  await t("the owner cannot remove themselves", () => assertFails(deleteDoc(doc(db("mod"), "admins", "mod"))));
  await t("an entry cannot be changed", () => assertFails(updateDoc(doc(db("mod"), "admins", "alice"), { role: "owner" })));
  await t("owner removes a moderator", () => assertSucceeds(deleteDoc(doc(db("mod"), "admins", "alice"))));
  await t("a removed moderator loses the rights", () => assertFails(getDocs(collection(db("alice"), "admins"))));
}

// security review, Dec 2026: pace limits, the list of readers, names, the catalog
await seed();
{
  await t("anyone reads one profile", () => assertSucceeds(getDoc(doc(anon, "users", "alice"))));
  await t("readers do not list the profiles (only the team does)", async () => {
    await assertFails(getDocs(collection(anon, "users")));
    await assertFails(getDocs(collection(db("alice"), "users")));
    await assertSucceeds(getDocs(query(collection(db("mod"), "users"), limit(50))));
  });
  await t("profile cannot go right after a comment (would reset the pause)", async () => {
    await assertSucceeds(post(db("bob"), "bob", comment("bob", "Боб")));
    await assertFails(deleteDoc(doc(db("bob"), "users", "bob")));
  });
  await t("profile cannot go within 24 h of a story send", async () => {
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", "fresh"), { lastSubmitAt: longAgo, sends: 2, sendsFrom: longAgo }));
    await assertFails(deleteDoc(doc(db("fresh"), "users", "fresh")));
  });
  await t("profile goes once the limits are over", async () => {
    const dayAgo = Timestamp.fromMillis(Date.now() - 25 * 3600e3);
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", "fresh"), { lastSubmitAt: dayAgo, sendsFrom: dayAgo }));
    await assertSucceeds(deleteDoc(doc(db("fresh"), "users", "fresh")));
  });
  const named = (uid, name) => makeProfile(db(uid), uid, { name, avatar: "sigil-1", photoURL: null, createdAt: serverTimestamp() });
  await t("name with a direction override denied", () => assertFails(named("n1", "Вася\u202Eадмин")));
  await t("name with a zero-width space denied", () => assertFails(named("n2", "Ва\u200Bся")));
  await t("name like the site denied", () => assertFails(named("n3", "JoJo ING")));
  await t("name like the team denied", () => assertFails(named("n4", "Модератор Вася")));
  await t("ordinary names still ok", async () => {
    await assertSucceeds(named("n5", "Вася Пупкин"));
    await assertSucceeds(named("n6", "שרה כהן"));
    await assertSucceeds(named("n7", "Mary-Jane O'Neil"));
  });
  await t("rename to a reserved name denied", () => assertFails(renameTo(db("alice"), "alice", "Admin")));
  await t("the team may use a reserved name", () => assertSucceeds(renameTo(db("mod"), "mod", "JoJo ING")));
  await t("an old reserved name does not block the pace stamp", async () => {
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", "bob"), { name: "Bob the admin", lastCommentAt: longAgo }));
    await assertSucceeds(post(db("bob"), "bob", comment("bob", "Bob the admin")));
  });
  await setDoc(doc(db("mod"), "catalog", "tales"), { items: {}, last: "" });
  await setDoc(doc(db("mod"), "admins", "alice"), { role: "moderator", by: "mod", at: serverTimestamp() });
  await t("a moderator cannot delete the catalog", () => assertFails(deleteDoc(doc(db("alice"), "catalog", "tales"))));
  await t("the owner can", () => assertSucceeds(deleteDoc(doc(db("mod"), "catalog", "tales"))));
}

// blocks by the owner, silences by moderators, Dec 2026
await seed();
{
  await setDoc(doc(db("mod"), "admins", "alice"), { role: "moderator", by: "mod", at: serverTimestamp() });
  const log = (d, action, target) => ({ action, target, name: "Боб", reason: "Оскорбления", until: null, by: d, byName: d === "mod" ? "Модератор" : "Алиса", at: serverTimestamp() });
  // the owner blocks, with a reason, for some days or for good
  await t("owner blocks for good", () => assertSucceeds(punish("mod", "bans", "bob", sanction("mod", { until: null }))));
  await t("blocked for good cannot comment", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб"))));
  await t("blocked cannot send a story report", () => assertFails(setDoc(doc(db("bob"), "reports", "CommentOneAaaaaaaaaa_bob"), { comment: "CommentOneAaaaaaaaaa", thread: "story-1", uid: "bob", reason: "spam", note: "", at: serverTimestamp() })));
  await t("blocked reads their own block", () => assertSucceeds(getDoc(doc(db("bob"), "bans", "bob"))));
  await t("a moderator reads blocks, a reader does not", async () => {
    await assertSucceeds(getDocs(collection(db("alice"), "bans")));
    await assertFails(getDoc(doc(db("fresh"), "bans", "bob")));
  });
  await t("a moderator cannot lift a block", () => assertFails(punish("alice", "bans", "bob", null)));
  await t("owner lifts the block, logged", () => assertSucceeds(punish("mod", "bans", "bob", null)));
  await t("lifted: comments again", () => assertSucceeds(post(db("bob"), "bob", comment("bob", "Боб"))));
  await t("block without a reason denied", () => assertFails(punish("mod", "bans", "fresh", sanction("mod", { reason: " " }))));
  await t("block already over denied", () => assertFails(punish("mod", "bans", "fresh", sanction("mod", { until: Timestamp.fromMillis(Date.now() - 1000) }))));
  await t("block with extra fields denied", () => assertFails(punish("mod", "bans", "fresh", sanction("mod", { ip: "1.2.3.4" }))));
  await t("block of an account without a profile denied", () => assertFails(punish("mod", "bans", "ghost", sanction("mod"))));
  await t("an expired block lets the reader comment", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "bans", "fresh"), { by: "mod", at: longAgo, name: "Новичок", reason: "Спам", until: Timestamp.fromMillis(Date.now() - 1000) }));
    await assertSucceeds(post(db("fresh"), "fresh", comment("fresh", "Новичок")));
  });
  await t("an old block without a date still holds", () => assertFails(post(db("evil"), "evil", comment("evil", "Злодей"))));
  // moderators silence in the comments for at most 30 days
  await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", "bob"), { lastCommentAt: longAgo }));
  await t("moderator silences for a day, logged", () => assertSucceeds(punish("alice", "mutes", "bob", sanction("alice"))));
  await t("silenced cannot comment", () => assertFails(post(db("bob"), "bob", comment("bob", "Боб"))));
  await t("silenced cannot edit a comment", async () => {
    const mine = (await getDocs(query(collection(db("bob"), "comments"), where("uid", "==", "bob")))).docs[0];
    await assertFails(updateDoc(mine.ref, { text: "правка", editedAt: serverTimestamp() }));
  });
  await t("silenced still likes a story", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "likes", "bob"), { stories: [], last: "story-1" }));
    const d = db("bob"), b = writeBatch(d);
    b.set(doc(d, "likes", "bob"), { stories: ["story-1"], last: "story-1" });
    b.set(doc(d, "stories", "story-1"), { likes: 2 });
    await assertSucceeds(b.commit());
  });
  await t("silenced still reports", () => assertSucceeds(setDoc(doc(db("bob"), "reports", "CommentOneAaaaaaaaaa_bob"), { comment: "CommentOneAaaaaaaaaa", thread: "story-1", uid: "bob", reason: "spam", note: "", at: serverTimestamp() })));
  await t("silence over 30 days denied", () => assertFails(punish("alice", "mutes", "fresh", sanction("alice", { until: later(24 * 40) }))));
  await t("silence for good denied", () => assertFails(punish("alice", "mutes", "fresh", sanction("alice", { until: null }))));
  await t("a reader cannot silence", () => assertFails(punish("fresh", "mutes", "bob", sanction("fresh"))));
  await t("a reader cannot lift their silence", () => assertFails(punish("bob", "mutes", "bob", null)));
  await t("silence signed by someone else denied", () => assertFails(punish("alice", "mutes", "fresh", sanction("mod"))));
  await t("an expired silence lets the reader comment", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "mutes", "bob"), { by: "alice", at: longAgo, name: "Боб", reason: "Спам", until: Timestamp.fromMillis(Date.now() - 1000) }));
    await assertSucceeds(post(db("bob"), "bob", comment("bob", "Боб")));
  });
  await t("moderator lifts a silence, logged", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "mutes", "fresh"), { by: "alice", at: longAgo, name: "Новичок", reason: "Спам", until: later(5) }));
    await assertSucceeds(punish("alice", "mutes", "fresh", null));
  });
  // the log
  await t("a log entry without the action denied", () => assertFails(setDoc(doc(collection(db("alice"), "sanctionLog")), log("alice", "mute", "evil"))));
  await t("a log entry signed by someone else denied", () => assertFails(punish("alice", "mutes", "evil", sanction("alice", { name: "Злодей" }), { entry: { by: "mod" } })));
  await t("a reader cannot write the log", () => assertFails(setDoc(doc(collection(db("fresh"), "sanctionLog")), log("fresh", "unban", "evil"))));
  await t("the team reads the log, readers do not", async () => {
    await assertSucceeds(getDocs(collection(db("alice"), "sanctionLog")));
    await assertFails(getDocs(collection(db("bob"), "sanctionLog")));
  });
  await t("log entries cannot be changed or deleted", async () => {
    const e = (await getDocs(collection(db("mod"), "sanctionLog"))).docs[0];
    await assertFails(updateDoc(e.ref, { reason: "другое" }));
    await assertFails(deleteDoc(e.ref));
  });
}

// a story's place on the world map
{
  await seed();
  const PID = "PlAcEpLaCePlAcEpLa01";
  await t("submit with a place ok", () => assertSucceeds(send(db("bob"), "bob", PID, sub("bob", "Боб", { place: "abbey" }))));
  await t("submit with an unknown place denied", async () => {
    await unpace("alice");
    await assertFails(send(db("alice"), "alice", "PlAcEpLaCePlAcEpLa02", sub("alice", "Алиса", { place: "moon" })));
  });
  await t("submit with a non-string place denied", async () => {
    await unpace("alice");
    await assertFails(send(db("alice"), "alice", "PlAcEpLaCePlAcEpLa02", sub("alice", "Алиса", { place: 5 })));
  });
  await t("submit with an empty place ok", async () => {
    await unpace("alice");
    await assertSucceeds(send(db("alice"), "alice", "PlAcEpLaCePlAcEpLa03", sub("alice", "Алиса", { place: "" })));
  });
  await t("mod cannot move the story when publishing", () => assertFails(publishAs("mod", PID, tale("bob", "Боб", { from: PID, place: "oaks" }))));
  await t("mod cannot drop the place when publishing", () => assertFails(publishAs("mod", PID, tale("bob", "Боб", { from: PID }))));
  await t("mod publishes with the place", () => assertSucceeds(publishAs("mod", PID, tale("bob", "Боб", { from: PID, place: "abbey" }))));
}

// the cover an author picks for a story
{
  await seed();
  const CID = "CoVeRcOvErCoVeRcOv01", CID2 = "CoVeRcOvErCoVeRcOv02";
  await t("submit with a cover ok", () => assertSucceeds(send(db("bob"), "bob", CID, sub("bob", "Боб", { cover: "dark-42" }))));
  for (const cover of ["dark-52", "dark-43", "space-00", "", "dark-42\"><b>", 5, null]) {
    await t("submit with the cover " + JSON.stringify(cover) + " denied", async () => {
      await unpace("alice");
      await assertFails(send(db("alice"), "alice", CID2, sub("alice", "Алиса", { cover })));
    });
  }
  const publish = (extra) => publishAs("mod", CID, tale("bob", "Боб", { from: CID, ...extra }));
  await t("mod cannot change the cover when publishing", () => assertFails(publish({ cover: "dark-41" })));
  await t("mod cannot drop the cover when publishing", () => assertFails(publish({})));
  await t("mod publishes with the cover", () => assertSucceeds(publish({ cover: "dark-42" })));
}

// the world map edited by the team, Dec 2026
await seed();
{
  await setDoc(doc(db("mod"), "admins", "alice"), { role: "moderator", by: "mod", at: serverTimestamp() });
  const txt = (name, text = "") => ({ name, text });
  const place = (extra = {}) => ({ region: "isles", x: 640, y: 400, hidden: false, ru: txt("Тихая гавань", "Корабли"), en: txt("Quiet Harbour"), he: txt(""), ...extra });
  const builtIn = Object.fromEntries(["hut", "house", "glade", "abbey", "marsh", "bridge", "oaks", "stone", "pass", "gates", "clay", "isle", "crossroads"]
    .map((id) => [id, place({ ru: txt("Место " + id) })]));
  const world = (who, places, last) => setDoc(doc(db(who), "world", "places"), { places, last, by: who, at: serverTimestamp() });
  await t("anyone reads the map", () => assertSucceeds(getDoc(doc(anon, "world", "places"))));
  await t("a reader cannot edit the map", () => assertFails(world("bob", { ...builtIn, harbour: place() }, "harbour")));
  await t("before the first edit, an unknown place is refused", () => assertFails(setDoc(doc(db("alice"), "passport", "alice"), stampsDoc(["harbour"]))));
  await t("a moderator adds a place (copying in the built-in ones)", () => assertSucceeds(world("alice", { ...builtIn, harbour: place() }, "harbour")));
  await t("the new place is valid for stamps", () => assertSucceeds(setDoc(doc(db("bob"), "passport", "bob"), stampsDoc(["harbour", "abbey"]))));
  await t("a submission may take the new place", () => assertSucceeds(send(db("bob"), "bob", "WoRlDwOrLdWoRlDwOr01", sub("bob", "Боб", { place: "harbour" }))));
  await t("a moderator edits one place", () => assertSucceeds(world("alice", { ...builtIn, harbour: place({ x: 700, hidden: true }) }, "harbour")));
  await t("a place with a Ukrainian name", () => assertSucceeds(world("alice", { ...builtIn, harbour: place({ x: 700, hidden: true, uk: txt("Тиха гавань", "Кораблі") }) }, "harbour")));
  await t("a bad Ukrainian name denied", () => assertFails(world("alice", { ...builtIn, harbour: place({ x: 700, hidden: true, uk: { name: 5, text: "" } }) }, "harbour")));
  await t("changing two places at once denied", () => assertFails(world("alice", { ...builtIn, abbey: place({ x: 30 }), harbour: place({ x: 710 }) }, "harbour")));
  await t("a change not named in last denied", () => assertFails(world("alice", { ...builtIn, abbey: place({ x: 30 }), harbour: place({ x: 700, hidden: true }) }, "harbour")));
  await t("a place without a Russian name denied", () => assertFails(world("alice", { ...builtIn, cove: place({ ru: txt(" ") }) }, "cove")));
  await t("a place off the map denied", () => assertFails(world("alice", { ...builtIn, cove: place({ x: 1200 }) }, "cove")));
  await t("an unknown region denied", () => assertFails(world("alice", { ...builtIn, cove: place({ region: "moon" }) }, "cove")));
  await t("extra fields in a place denied", () => assertFails(world("alice", { ...builtIn, cove: place({ html: "<b>" }) }, "cove")));
  await t("a bad place id denied", () => assertFails(world("alice", { ...builtIn, "Cove-1": place() }, "Cove-1")));
  await t("a moderator cannot remove a place", () => {
    const { harbour, ...rest } = { ...builtIn, harbour: 1 };
    return assertFails(world("alice", rest, "harbour"));
  });
  await t("the owner removes a place", () => assertSucceeds(world("mod", builtIn, "harbour")));
  await t("a removed place is refused for new stamps", () => assertFails(setDoc(doc(db("alice"), "passport", "alice"), stampsDoc(["harbour"]))));
  await t("signed by someone else denied", () => assertFails(setDoc(doc(db("alice"), "world", "places"), { places: { ...builtIn, cove: place() }, last: "cove", by: "mod", at: serverTimestamp() })));
  await t("only world/places", () => assertFails(setDoc(doc(db("mod"), "world", "other"), { places: builtIn, last: "hut", by: "mod", at: serverTimestamp() })));
  await t("nobody deletes the map", () => assertFails(deleteDoc(doc(db("mod"), "world", "places"))));
}

// profiles and roles, Dec 2026: the role marks (roles/team), a passport shown on the profile,
// the team's list of readers
await seed();
{
  const mark = (who, uid, role) => setDoc(doc(db(who), "roles", "team"), { members: { [uid]: role || deleteField() }, last: uid }, { merge: true });
  await t("anyone reads the role marks", () => assertSucceeds(getDoc(doc(anon, "roles", "team"))));
  await t("a reader cannot mark themselves", () => assertFails(mark("alice", "alice", "moderator")));
  await t("the owner marks themselves as owner", () => assertSucceeds(mark("mod", "mod", "owner")));
  await t("a wrong role for the owner denied", () => assertFails(mark("mod", "mod", "moderator")));
  await t("a mark for someone off the team denied", () => assertFails(mark("mod", "bob", "moderator")));
  await t("adding a moderator together with the mark", async () => {
    const d = db("mod"), b = writeBatch(d);
    b.set(doc(d, "admins", "alice"), { role: "moderator", by: "mod", at: serverTimestamp() });
    b.set(doc(d, "roles", "team"), { members: { alice: "moderator" }, last: "alice" }, { merge: true });
    await assertSucceeds(b.commit());
  });
  await t("two marks at once denied", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "admins", "bob"), { role: "moderator" }));
    await assertFails(setDoc(doc(db("mod"), "roles", "team"), { members: { mod: "owner", bob: "moderator" }, last: "bob" })); // drops alice, adds bob
    await env.withSecurityRulesDisabled((c) => deleteDoc(doc(c.firestore(), "admins", "bob")));
  });
  await t("a moderator cannot become owner by the mark", () => assertFails(mark("alice", "alice", "owner")));
  await t("an unknown role denied", () => assertFails(mark("mod", "alice", "king")));
  await t("only roles/team", () => assertFails(setDoc(doc(db("mod"), "roles", "other"), { members: { mod: "owner" }, last: "mod" })));
  await t("extra fields denied", () => assertFails(setDoc(doc(db("mod"), "roles", "team"), { members: { mod: "owner" }, last: "mod", x: 1 }, { merge: true })));
  await t("removing a moderator together with the mark", async () => {
    const d = db("mod"), b = writeBatch(d);
    b.delete(doc(d, "admins", "alice"));
    b.set(doc(d, "roles", "team"), { members: { alice: deleteField() }, last: "alice" }, { merge: true });
    await assertSucceeds(b.commit());
  });
  await t("a stale mark is taken off by the team", async () => {
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "roles", "team"), { "members.ghost": "moderator" }));
    await assertFails(mark("mod", "ghost", "moderator"));
    await assertSucceeds(mark("mod", "ghost", null));
  });
  await t("a removed moderator's mark cannot stay", () => assertFails(mark("mod", "alice", "moderator")));
  await t("nobody deletes the marks", () => assertFails(deleteDoc(doc(db("mod"), "roles", "team"))));
  // the mark for monthly support (supporters/list)
  const gift = (who, uid, m) => setDoc(doc(db(who), "supporters", "list"), { members: { [uid]: m === null ? deleteField() : m }, last: uid }, { merge: true });
  const month = (extra = {}) => ({ since: serverTimestamp(), until: later(24 * 30), ...extra });
  await t("a reader cannot take the supporter mark", () => assertFails(gift("bob", "bob", month())));
  await t("the owner gives the supporter mark", () => assertSucceeds(gift("mod", "bob", month())));
  await t("anyone reads the supporters", () => assertSucceeds(getDoc(doc(anon, "supporters", "list"))));
  await t("the owner prolongs it for good", () => assertSucceeds(gift("mod", "bob", { until: null })));
  await t("a reader cannot prolong their own", () => assertFails(gift("bob", "bob", { until: later(24 * 900) })));
  await t("a moderator cannot give it or take it off", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "admins", "fresh"), { role: "moderator" }));
    await assertFails(gift("fresh", "alice", month()));
    await assertFails(gift("fresh", "bob", null));
    await env.withSecurityRulesDisabled((c) => deleteDoc(doc(c.firestore(), "admins", "fresh")));
  });
  await t("a supporter mark that is already over denied", () => assertFails(gift("mod", "alice", month({ until: longAgo }))));
  await t("a supporter mark for nobody denied", () => assertFails(gift("mod", "ghost", month())));
  await t("extra fields in the supporter mark denied", () => assertFails(gift("mod", "alice", month({ sum: 5 }))));
  await t("a supporter mark without an end denied", () => assertFails(gift("mod", "alice", { since: serverTimestamp() })));
  await t("two supporters at once denied", () => assertFails(setDoc(doc(db("mod"), "supporters", "list"), { members: { alice: month(), fresh: month() }, last: "alice" }, { merge: true })));
  await t("only supporters/list", () => assertFails(setDoc(doc(db("mod"), "supporters", "other"), { members: { bob: month() }, last: "bob" })));
  await t("a reader cannot take off someone else's mark", () => assertFails(gift("alice", "bob", null)));
  await t("a signed-out visitor cannot write supporters", () => assertFails(setDoc(doc(anon, "supporters", "list"), { members: {}, last: "bob" })));
  await t("a reader takes off their own mark", () => assertSucceeds(gift("bob", "bob", null)));
  await t("nobody deletes the supporters", () => assertFails(deleteDoc(doc(db("mod"), "supporters", "list"))));
  await t("the team lists readers", () => assertSucceeds(getDocs(query(collection(db("mod"), "users"), where("name", ">=", "А")))));

  await t("a passport is hidden by default", async () => {
    await assertSucceeds(setDoc(doc(db("alice"), "passport", "alice"), stampsDoc(["abbey"])));
    await assertFails(getDoc(doc(anon, "passport", "alice")));
  });
  await t("the reader shows the stamps on the profile", () => assertSucceeds(updateDoc(doc(db("alice"), "users", "alice"), { showStamps: true })));
  await t("anyone reads a shown passport", async () => {
    await assertSucceeds(getDoc(doc(anon, "passport", "alice")));
    await assertSucceeds(getDoc(doc(db("bob"), "passport", "alice")));
  });
  await t("nobody lists passports", () => assertFails(getDocs(collection(db("bob"), "passport"))));
  await t("showStamps must be true or false", () => assertFails(updateDoc(doc(db("alice"), "users", "alice"), { showStamps: "yes" })));
  await t("the passport has no other fields", () => assertFails(setDoc(doc(db("alice"), "passport", "alice"), stampsDoc(["abbey"], { shown: true }))));
  await t("the reader hides it again", async () => {
    await assertSucceeds(updateDoc(doc(db("alice"), "users", "alice"), { showStamps: false }));
    await assertFails(getDoc(doc(anon, "passport", "alice")));
  });
  await t("another reader cannot show someone's passport", () => assertFails(updateDoc(doc(db("bob"), "users", "alice"), { showStamps: true })));
}

// ---------- club topics and reply notices ----------
{
  await seed();
  const TOPIC = "TopicOneCcccccccccccc".slice(0, 20);
  await env.withSecurityRulesDisabled(async (c) => {
    const s = c.firestore();
    await setDoc(doc(s, "topics", TOPIC), { club: "epic", title: "С чего начать?", text: "Посоветуйте", uid: "alice", name: "Алиса", avatar: "sigil-1", photoURL: null, createdAt: longAgo, lastAt: longAgo, count: 0, pinned: false, hidden: false, deleted: false });
    await setDoc(doc(s, "topics", "HiddenTopicDdddddddd"), { club: "epic", title: "Скрытая", text: "x", uid: "bob", name: "Боб", avatar: "sigil-1", photoURL: null, createdAt: longAgo, lastAt: longAgo, count: 0, pinned: false, hidden: true, deleted: false });
    await setDoc(doc(s, "tales", "TaleOneEeeeeeeeeeeee"), { uid: "bob", title: "Сказка Боба" });
  });
  const topic = (uid, name, extra = {}) => ({ club: "epic", title: "Любимые саги", text: "Какие ваши?", uid, name, avatar: "sigil-1", photoURL: null, createdAt: serverTimestamp(), lastAt: serverTimestamp(), count: 0, pinned: false, hidden: false, deleted: false, ...extra });
  function open(d, uid, data, id = autoId()) {
    const b = writeBatch(d);
    b.set(doc(d, "topics", id), data);
    b.update(doc(d, "users", uid), { lastTopicAt: serverTimestamp() });
    return b.commit();
  }
  function replyIn(d, uid, data, bump = true, id = autoId()) {
    const b = writeBatch(d);
    b.set(doc(d, "comments", id), data);
    b.update(doc(d, "users", uid), { lastCommentAt: serverTimestamp() });
    if (bump) b.update(doc(d, "topics", data.thread.slice(6)), { lastAt: serverTimestamp(), count: (bump === true ? 1 : bump) });
    return b.commit();
  }
  await t("anyone reads topics", () => assertSucceeds(getDocs(query(collection(anon, "topics"), where("club", "==", "epic")))));
  await t("a topic with four links denied", () => assertFails(open(db("bob"), "bob", topic("bob", "Боб", { text: "https://a.com https://b.com https://c.com https://d.com" }))));
  await t("verified reader opens a topic", () => assertSucceeds(open(db("bob"), "bob", topic("bob", "Боб"))));
  await t("a second topic within a minute denied", () => assertFails(open(db("bob"), "bob", topic("bob", "Боб"))));
  await t("a topic without the profile stamp denied", () => assertFails(setDoc(doc(db("fresh"), "topics", autoId()), topic("fresh", "Новичок"))));
  await t("unverified cannot open a topic", () => assertFails(open(db("fresh", false), "fresh", topic("fresh", "Новичок"))));
  await t("banned cannot open a topic", () => assertFails(open(db("evil"), "evil", topic("evil", "Злодей"))));
  await t("unknown club denied", () => assertFails(open(db("fresh"), "fresh", topic("fresh", "Новичок", { club: "admin" }))));
  await t("short title denied", () => assertFails(open(db("fresh"), "fresh", topic("fresh", "Новичок", { title: "Hi" }))));
  await t("a pre-pinned topic denied", () => assertFails(open(db("fresh"), "fresh", topic("fresh", "Новичок", { pinned: true }))));
  await t("a topic with a count denied", () => assertFails(open(db("fresh"), "fresh", topic("fresh", "Новичок", { count: 5 }))));
  await t("spoofed author denied", () => assertFails(open(db("fresh"), "fresh", topic("alice", "Алиса"))));
  await t("reply in a topic moves it on", () => assertSucceeds(replyIn(db("fresh"), "fresh", comment("fresh", "Новичок", { thread: "topic-" + TOPIC, to: "alice" }))));
  await t("reply count must go up by one", async () => {
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", "bob"), { lastCommentAt: longAgo }));
    await assertFails(replyIn(db("bob"), "bob", comment("bob", "Боб", { thread: "topic-" + TOPIC, to: "alice" }), 5));
  });
  await t("moving a topic without a comment denied", () => assertFails(updateDoc(doc(db("bob"), "topics", TOPIC), { lastAt: serverTimestamp(), count: 2 })));
  await t("no replies in a hidden topic", () => assertFails(replyIn(db("bob"), "bob", comment("bob", "Боб", { thread: "topic-HiddenTopicDdddddddd" }), false)));
  await t("no replies in a missing topic", () => assertFails(replyIn(db("bob"), "bob", comment("bob", "Боб", { thread: "topic-NoSuchTopicFfffffff" }), false)));
  await t("the author edits the topic", () => assertSucceeds(updateDoc(doc(db("alice"), "topics", TOPIC), { title: "С чего начать эпику?", text: "Посоветуйте книгу", editedAt: serverTimestamp() })));
  await t("someone else cannot edit it", () => assertFails(updateDoc(doc(db("bob"), "topics", TOPIC), { title: "Взлом", editedAt: serverTimestamp() })));
  await t("a reader cannot pin", () => assertFails(updateDoc(doc(db("alice"), "topics", TOPIC), { pinned: true })));
  const topicSet = async (who, change, action) => {
    const d = db(who), b = writeBatch(d), key = autoId();
    b.update(doc(d, "topics", TOPIC), { ...change, log: key });
    await teamLog(b, d, who, key, action, TOPIC);
    return b.commit();
  };
  await t("a moderator pins and hides", async () => {
    await assertSucceeds(updateDoc(doc(db("mod"), "topics", TOPIC), { pinned: true }));
    await assertFails(updateDoc(doc(db("mod"), "topics", TOPIC), { hidden: true }));
    await assertSucceeds(topicSet("mod", { hidden: true }, "topichide"));
    await assertSucceeds(topicSet("mod", { hidden: false }, "topicshow"));
  });
  await t("a closed topic takes no replies until it is opened", async () => {
    const reply = async () => {
      await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", "bob"), { lastCommentAt: longAgo }));
      return replyIn(db("bob"), "bob", comment("bob", "Боб", { thread: "topic-" + TOPIC, to: "alice" }), 2);
    };
    await assertFails(topicSet("bob", { locked: true }, "lock"));
    await assertFails(topicSet("mod", { locked: true }, "unlock"));
    await assertSucceeds(topicSet("mod", { locked: true }, "lock"));
    await assertFails(reply());
    await assertSucceeds(topicSet("mod", { locked: false }, "unlock"));
    await assertSucceeds(reply());
  });
  await t("a moderator cannot rewrite a topic", () => assertFails(updateDoc(doc(db("mod"), "topics", TOPIC), { title: "Другое" })));
  await t("the author deletes the topic (text wiped)", () => assertSucceeds(updateDoc(doc(db("alice"), "topics", TOPIC), { deleted: true, title: "", text: "" })));
  await t("no replies in a deleted topic", async () => {
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", "bob"), { lastCommentAt: longAgo }));
    await assertFails(replyIn(db("bob"), "bob", comment("bob", "Боб", { thread: "topic-" + TOPIC })));
  });
  await t("only the administrator removes a topic, with an entry in the log", async () => {
    const drop = async (who) => {
      const d = db(who), b = writeBatch(d);
      b.delete(doc(d, "topics", TOPIC));
      await teamLog(b, d, who, "topicdel_" + TOPIC, "topicdel", TOPIC);
      return b.commit();
    };
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "admins", "fresh"), { role: "deputy" }));
    await assertFails(drop("alice"));
    await assertFails(drop("fresh"));
    await assertFails(deleteDoc(doc(db("mod"), "topics", TOPIC)));
    await assertSucceeds(drop("mod"));
  });
  // whom a comment notifies
  await seed();
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "tales", "TaleOneEeeeeeeeeeeee"), { uid: "bob", title: "Сказка Боба" }));
  await t("a reply notifies the comment's author", () => assertSucceeds(post(db("bob"), "bob", comment("bob", "Боб", { parent: "CommentOneAaaaaaaaaa", to: "alice" }))));
  await t("a reply cannot notify someone else", () => assertFails(post(db("fresh"), "fresh", comment("fresh", "Новичок", { parent: "CommentOneAaaaaaaaaa", to: "mod" }))));
  await t("a comment on a reader's story notifies its author", () => assertSucceeds(post(db("fresh"), "fresh", comment("fresh", "Новичок", { thread: "tale-TaleOneEeeeeeeeeeeee", to: "bob" }))));
  await t("nobody to notify under a classic story", () => assertFails(post(db("alice"), "alice", comment("alice", "Алиса", { to: "bob" }))));
  await t("one cannot notify oneself", async () => {
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", "bob"), { lastCommentAt: longAgo }));
    await assertFails(post(db("bob"), "bob", comment("bob", "Боб", { thread: "tale-TaleOneEeeeeeeeeeeee", to: "bob" })));
  });
  await t("the reader keeps until when replies are read", () => assertSucceeds(setDoc(doc(db("alice"), "seen", "alice"), { rejected: [], tales: {}, replies: Date.now() })));
  await t("replies-read must be a number", () => assertFails(setDoc(doc(db("alice"), "seen", "alice"), { rejected: [], tales: {}, replies: "now" })));
  await t("anyone finds the replies to a reader (they are public comments)", () => assertSucceeds(getDocs(query(collection(anon, "comments"), where("to", "==", "alice")))));
  await t("profile delete waits a minute after a topic", async () => {
    const d = db("fresh");
    await assertSucceeds(open(d, "fresh", topic("fresh", "Новичок")));
    await assertFails(deleteDoc(doc(d, "users", "fresh")));
  });
}

// one name, one reader (Dec 2026): names/{key}
await seed();
{
  const profile = (name) => ({ name, avatar: "sigil-1", photoURL: null, createdAt: serverTimestamp() });
  await t("a profile without its name in names/ denied", () => assertFails(setDoc(doc(db("nina"), "users", "nina"), profile("Нина"))));
  await t("a profile together with its name ok", () => assertSucceeds(makeProfile(db("nina"), "nina", profile("Нина"))));
  await t("anyone asks whether a name is taken", () => assertSucceeds(getDoc(doc(anon, "names", "нина"))));
  await t("nobody lists the names", () => assertFails(getDocs(collection(db("mod"), "names"))));
  await t("the same name in other letters is taken", async () => {
    await assertFails(makeProfile(db("nina2"), "nina2", profile("НИНА")));
    await assertFails(makeProfile(db("nina3"), "nina3", profile("нина")));
  });
  await t("ё and е are one name", async () => {
    await assertSucceeds(makeProfile(db("fedor"), "fedor", profile("Фёдор")));
    await assertFails(makeProfile(db("fedor2"), "fedor2", profile("Федор")));
  });
  await t("renaming to a taken name denied", () => assertFails(renameTo(db("alice"), "alice", "Нина")));
  await t("a name with no letter or digit denied", () => assertFails(setDoc(doc(db("dots"), "users", "dots"), profile(".."))));
  await t("a name like __x__ denied", () => assertFails(setDoc(doc(db("under"), "users", "under"), profile("__x__"))));
  await t("taking a name for someone else denied", () => assertFails(setDoc(doc(db("bob"), "names", "боб-2"), { uid: "alice" })));
  await t("taking a name that is not one's own denied", () => assertFails(setDoc(doc(db("bob"), "names", "кто-то"), { uid: "bob" })));
  await t("a name cannot be handed over", () => assertFails(setDoc(doc(db("nina"), "names", "нина"), { uid: "bob" })));
  await t("a rename takes the new name and lets the old one go", async () => {
    const d = db("nina"), b = writeBatch(d);
    b.update(doc(d, "users", "nina"), { name: "Нина Л." });
    b.set(doc(d, "names", "нина л."), { uid: "nina" });
    b.delete(doc(d, "names", "нина"));
    await assertSucceeds(b.commit());
  });
  await t("the freed name can be taken", () => assertSucceeds(makeProfile(db("nina2"), "nina2", profile("Нина"))));
  await t("one cannot free someone else's name", () => assertFails(deleteDoc(doc(db("bob"), "names", "нина"))));
  await t("one cannot free the name one still uses", () => assertFails(deleteDoc(doc(db("nina2"), "names", "нина"))));
  await t("a case-only rename keeps the name", () => assertSucceeds(updateDoc(doc(db("nina2"), "users", "nina2"), { name: "НИНА" })));
  await t("leaving frees the name", async () => {
    const d = db("fedor"), b = writeBatch(d);
    b.delete(doc(d, "users", "fedor"));
    b.delete(doc(d, "names", "федор"));
    await assertSucceeds(b.commit());
  });
  await t("readers from before keep their names; the team gives a shared one to one of them", async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), "users", "old1"), { name: "Двойник", avatar: "sigil-1", photoURL: null, createdAt: longAgo });
      await setDoc(doc(c.firestore(), "users", "old2"), { name: "двойник", avatar: "sigil-1", photoURL: null, createdAt: longAgo });
    });
    await assertSucceeds(updateDoc(doc(db("old2"), "users", "old2"), { avatar: "sigil-2" })); // no rename: no name needed
    await assertFails(setDoc(doc(db("alice"), "names", "двойник"), { uid: "old1" }));
    await assertFails(setDoc(doc(db("mod"), "names", "двойник"), { uid: "bob" }));
    await assertSucceeds(setDoc(doc(db("mod"), "names", "двойник"), { uid: "old1" }));
    await assertFails(renameTo(db("old2"), "old2", "ДВОЙНИК"));
  });
  await t("the team clears a name whose reader is gone", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "names", "призрак"), { uid: "ghost" }));
    await assertFails(deleteDoc(doc(db("alice"), "names", "призрак")));
    await assertSucceeds(deleteDoc(doc(db("mod"), "names", "призрак")));
  });
}

// ---------- bookmarks and followed authors ----------
{
  await seed();
  await t("the reader keeps bookmarks", () => assertSucceeds(setDoc(doc(db("alice"), "shelf", "alice"), { items: ["story-1", "tale-AAAAAAAAAAAAAAAAAAAA"] })));
  await t("bookmarks are private", () => assertFails(getDoc(doc(db("bob"), "shelf", "alice"))));
  await t("nobody writes another's bookmarks", () => assertFails(setDoc(doc(db("bob"), "shelf", "alice"), { items: [] })));
  await t("bookmarks hold only items", () => assertFails(setDoc(doc(db("alice"), "shelf", "alice"), { items: [], x: 1 })));
  await t("at most 300 bookmarks", () => assertFails(setDoc(doc(db("alice"), "shelf", "alice"), { items: Array.from({ length: 301 }, (_, i) => "story-" + i) })));
  await t("the reader follows an author", () => assertSucceeds(setDoc(doc(db("alice"), "follows", "alice"), { authors: { bob: Date.now() } })));
  await t("follows are private", () => assertFails(getDoc(doc(db("bob"), "follows", "alice"))));
  await t("one cannot follow oneself", () => assertFails(setDoc(doc(db("alice"), "follows", "alice"), { authors: { alice: Date.now() } })));
  await t("nobody writes another's follows", () => assertFails(setDoc(doc(db("bob"), "follows", "alice"), { authors: {} })));
  await t("anon has no bookmarks", () => assertFails(getDoc(doc(anon, "shelf", "alice"))));
}

// ---------- private messages ----------
{
  await seed();
  const CHAT = "alice_bob";
  const now = serverTimestamp;
  const exp = () => Timestamp.fromMillis(Date.now() + 30 * 86400e3);
  // the first message creates the conversation, as js/messages.js does
  function firstMsg(d, uid, other, text = "Привет!", flags = [], id = autoId(), extra = (b) => b) {
    const b = writeBatch(d);
    const members = [uid, other].sort();
    b.set(doc(d, "dms", members.join("_")), { members, lastAt: now(), lastFrom: uid, last: text.slice(0, 120), read: { [uid]: now() }, expireAt: exp() });
    b.set(doc(d, "dms", members.join("_"), "msgs", id), { uid, text, createdAt: now(), flags, expireAt: exp() });
    b.update(doc(d, "users", uid), { lastDmAt: now(), lastChatAt: now() });
    extra(b, id, d);
    return b.commit();
  }
  function msg(d, uid, chat, text = "Ещё", flags = [], id = autoId(), extra = (b) => b) {
    const b = writeBatch(d);
    b.update(doc(d, "dms", chat), { lastAt: now(), lastFrom: uid, last: text.slice(0, 120), ["read." + uid]: now(), expireAt: exp() });
    b.set(doc(d, "dms", chat, "msgs", id), { uid, text, createdAt: now(), flags, expireAt: exp() });
    b.update(doc(d, "users", uid), { lastDmAt: now() });
    extra(b, id, d);
    return b.commit();
  }
  const unpaceDm = (uid) => env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", uid), { lastDmAt: longAgo, lastChatAt: longAgo }));
  const flag = (chat, msgId, uid, to, text, by, extra = {}) => ({ chat, msg: msgId, uid, to, text, cats: ["insult"], source: "auto", reason: "", by, at: now(), ...extra });
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), "users", "fresh"), { name: "Новичок", avatar: "sigil-1", photoURL: null, createdAt: serverTimestamp() });
  });

  await t("a reader starts a conversation", () => assertSucceeds(firstMsg(db("alice"), "alice", "bob", "Привет!", [], "MsgOneAaaaaaaaaaaaaa")));
  await t("both read it", async () => { await assertSucceeds(getDoc(doc(db("bob"), "dms", CHAT))); await assertSucceeds(getDocs(collection(db("bob"), "dms", CHAT, "msgs"))); });
  await t("the list of one's conversations", () => assertSucceeds(getDocs(query(collection(db("bob"), "dms"), where("members", "array-contains", "bob")))));
  await t("a third reader cannot read it", async () => { await assertFails(getDoc(doc(db("zed"), "dms", CHAT))); await assertFails(getDocs(collection(db("zed"), "dms", CHAT, "msgs"))); });
  await t("the team cannot read it without a flag", () => assertFails(getDocs(collection(db("mod"), "dms", CHAT, "msgs"))));
  await t("nobody lists everyone's conversations", () => assertFails(getDocs(collection(db("mod"), "dms"))));
  await t("too fast: a message every 2 s", () => assertFails(msg(db("alice"), "alice", CHAT)));
  await unpaceDm("alice");
  await t("the other answers", () => assertSucceeds(msg(db("bob"), "bob", CHAT, "Здравствуй", [], "MsgTwoBbbbbbbbbbbbbb")));
  await t("bob marks it read", () => assertSucceeds(updateDoc(doc(db("bob"), "dms", CHAT), { "read.bob": serverTimestamp() })));
  await t("nobody marks it read for the other", () => assertFails(updateDoc(doc(db("bob"), "dms", CHAT), { "read.alice": serverTimestamp() })));
  await t("a message as someone else denied", async () => { await unpaceDm("alice"); await assertFails(msg(db("alice"), "bob", CHAT)); });
  await t("a message of over 1000 characters denied", () => assertFails(msg(db("alice"), "alice", CHAT, "я".repeat(1001))));
  await t("unknown flags denied", () => assertFails(msg(db("alice"), "alice", CHAT, "Текст", ["evil"])));
  await t("a message without the conversation's stamp denied", () => assertFails((() => {
    const d = db("alice"), b = writeBatch(d);
    b.set(doc(d, "dms", CHAT, "msgs", autoId()), { uid: "alice", text: "Тайком", createdAt: now(), flags: [], expireAt: exp() });
    b.update(doc(d, "users", "alice"), { lastDmAt: now() });
    return b.commit();
  })()));
  await t("nobody edits a message", () => assertFails(updateDoc(doc(db("alice"), "dms", CHAT, "msgs", "MsgOneAaaaaaaaaaaaaa"), { text: "Другое" })));
  await t("a conversation of others cannot be made", () => assertFails(firstMsg(db("alice"), "bob", "zed")));
  await t("the id must be the two members", async () => { await unpaceDm("alice"); await assertFails((() => {
    const d = db("alice"), b = writeBatch(d);
    b.set(doc(d, "dms", "x_y"), { members: ["alice", "zed"], lastAt: now(), lastFrom: "alice", last: "", read: { alice: now() }, expireAt: exp() });
    b.update(doc(d, "users", "alice"), { lastDmAt: now(), lastChatAt: now() });
    return b.commit();
  })()); });
  await t("not to a reader that does not exist", () => assertFails(firstMsg(db("alice"), "alice", "ghost")));
  await t("a new reader cannot start a conversation in the first day", () => assertFails(firstMsg(db("fresh"), "fresh", "alice")));
  await t("but answers in one that exists", async () => {
    await unpaceDm("alice");
    await assertSucceeds(firstMsg(db("alice"), "alice", "fresh", "Добро пожаловать"));
    await assertSucceeds(msg(db("fresh"), "fresh", "alice_fresh", "Спасибо"));
  });
  await t("a new conversation at most once a minute", () => assertFails(firstMsg(db("alice"), "alice", "zed")));
  await t("a blocked reader cannot write", async () => { await unpaceDm("evil"); await assertFails(firstMsg(db("evil"), "evil", "alice")); });
  await t("unverified cannot write", async () => { await unpaceDm("alice"); await assertFails(msg(db("alice", false), "alice", CHAT)); });
  // blocks
  await t("bob blocks alice", () => assertSucceeds(setDoc(doc(db("bob"), "dmBlocks", "bob"), { uids: { alice: true } })));
  await t("blocks are private", () => assertFails(getDoc(doc(db("alice"), "dmBlocks", "bob"))));
  await t("a blocked sender cannot write", async () => { await unpaceDm("alice"); await assertFails(msg(db("alice"), "alice", CHAT)); });
  await t("the blocker still writes", async () => { await unpaceDm("bob"); await assertSucceeds(msg(db("bob"), "bob", CHAT, "Пока")); });
  await t("bob unblocks", () => assertSucceeds(setDoc(doc(db("bob"), "dmBlocks", "bob"), { uids: {} })));
  // messages only from followed authors
  await t("bob takes messages only from those he follows", () => assertSucceeds(updateDoc(doc(db("bob"), "users", "bob"), { dmFollowsOnly: true })));
  await t("the setting is true or false", () => assertFails(updateDoc(doc(db("bob"), "users", "bob"), { dmFollowsOnly: "yes" })));
  await t("then alice cannot write to him", async () => { await unpaceDm("alice"); await assertFails(msg(db("alice"), "alice", CHAT)); });
  await t("the team still can", async () => { await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "dms", "bob_mod"), { members: ["bob", "mod"], lastAt: longAgo, lastFrom: "bob", last: "", read: {}, expireAt: longAgo })); await unpaceDm("mod"); await assertSucceeds(msg(db("mod"), "mod", "bob_mod", "Здравствуйте, это модератор")); });
  await t("once he follows her, she can", async () => {
    await setDoc(doc(db("bob"), "follows", "bob"), { authors: { alice: Date.now() } });
    await unpaceDm("alice");
    await assertSucceeds(msg(db("alice"), "alice", CHAT));
  });
  await t("bob takes messages from everyone again", () => assertSucceeds(updateDoc(doc(db("bob"), "users", "bob"), { dmFollowsOnly: false })));
  // flags
  await unpaceDm("alice");
  await t("the sender's flag goes with the message", () => assertSucceeds(msg(db("alice"), "alice", CHAT, "Ты дебил", ["insult"], "MsgRudeCcccccccccccc", (b, id, d) => {
    b.set(doc(d, "dmFlags", id + "_alice"), flag(CHAT, id, "alice", "bob", "Ты дебил", "alice"));
    b.set(doc(d, "dmCases", CHAT), { at: now() });
  })));
  await t("the flag's text must be the message's", () => assertFails((() => {
    const d = db("bob"), b = writeBatch(d);
    b.set(doc(d, "dmFlags", "MsgOneAaaaaaaaaaaaaa_bob"), flag(CHAT, "MsgOneAaaaaaaaaaaaaa", "alice", "bob", "Выдуманный текст", "bob"));
    b.set(doc(d, "dmCases", CHAT), { at: now() });
    return b.commit();
  })()));
  await t("the receiver reports a message", () => assertSucceeds((() => {
    const d = db("bob"), b = writeBatch(d);
    b.set(doc(d, "dmFlags", "MsgOneAaaaaaaaaaaaaa_bob"), flag(CHAT, "MsgOneAaaaaaaaaaaaaa", "alice", "bob", "Привет!", "bob", { cats: [], source: "report", reason: "spam" }));
    b.set(doc(d, "dmCases", CHAT), { at: now() });
    return b.commit();
  })()));
  await t("one report per reader per message", () => assertFails(setDoc(doc(db("bob"), "dmFlags", "MsgOneAaaaaaaaaaaaaa_bob"), flag(CHAT, "MsgOneAaaaaaaaaaaaaa", "alice", "bob", "Привет!", "bob", { cats: [], source: "report" }))));
  await t("a stranger cannot flag", () => assertFails((() => {
    const d = db("zed"), b = writeBatch(d);
    b.set(doc(d, "dmFlags", "MsgOneAaaaaaaaaaaaaa_zed"), flag(CHAT, "MsgOneAaaaaaaaaaaaaa", "alice", "bob", "Привет!", "zed"));
    b.set(doc(d, "dmCases", CHAT), { at: now() });
    return b.commit();
  })()));
  await t("readers do not read flags", () => assertFails(getDocs(collection(db("bob"), "dmFlags"))));
  await t("the team reads flags", () => assertSucceeds(getDocs(collection(db("mod"), "dmFlags"))));
  await t("with a flag open the team reads the conversation", async () => { await assertSucceeds(getDoc(doc(db("mod"), "dms", CHAT))); await assertSucceeds(getDocs(collection(db("mod"), "dms", CHAT, "msgs"))); });
  await t("the team still cannot read another conversation", () => assertFails(getDocs(collection(db("mod"), "dms", "alice_fresh", "msgs"))));
  await t("a reader cannot clear a message", () => assertFails(updateDoc(doc(db("bob"), "dms", CHAT, "msgs", "MsgRudeCcccccccccccc"), { cleared: true })));
  await t("the team clears a message and closes the case", () => assertSucceeds((() => {
    const d = db("mod"), b = writeBatch(d);
    b.update(doc(d, "dms", CHAT, "msgs", "MsgRudeCcccccccccccc"), { cleared: true });
    b.delete(doc(d, "dmFlags", "MsgRudeCcccccccccccc_alice"));
    b.delete(doc(d, "dmFlags", "MsgOneAaaaaaaaaaaaaa_bob"));
    b.delete(doc(d, "dmCases", CHAT));
    return b.commit();
  })()));
  await t("once closed the team cannot read it again", () => assertFails(getDocs(collection(db("mod"), "dms", CHAT, "msgs"))));
  await t("nor delete a message", () => assertFails(deleteDoc(doc(db("mod"), "dms", CHAT, "msgs", "MsgOneAaaaaaaaaaaaaa"))));
  // kept 30 days
  await t("a message without expireAt denied", async () => { await unpaceDm("alice"); await assertFails((() => {
    const d = db("alice"), b = writeBatch(d);
    b.update(doc(d, "dms", CHAT), { lastAt: now(), lastFrom: "alice", last: "x", expireAt: exp() });
    b.set(doc(d, "dms", CHAT, "msgs", autoId()), { uid: "alice", text: "x", createdAt: now(), flags: [] });
    b.update(doc(d, "users", "alice"), { lastDmAt: now() });
    return b.commit();
  })()); });
  await t("expireAt must be 30 days ahead", () => assertFails((() => {
    const d = db("alice"), b = writeBatch(d);
    const far = Timestamp.fromMillis(Date.now() + 365 * 86400e3);
    b.update(doc(d, "dms", CHAT), { lastAt: now(), lastFrom: "alice", last: "x", expireAt: far });
    b.set(doc(d, "dms", CHAT, "msgs", autoId()), { uid: "alice", text: "x", createdAt: now(), flags: [], expireAt: far });
    b.update(doc(d, "users", "alice"), { lastDmAt: now() });
    return b.commit();
  })()));
  await env.withSecurityRulesDisabled(async (c) => {
    const old = Timestamp.fromMillis(Date.now() - 31 * 86400e3);
    await setDoc(doc(c.firestore(), "dms", CHAT, "msgs", "OldMsgAaaaaaaaaaaaaa"), { uid: "bob", text: "Давнее", createdAt: old, flags: [], expireAt: old });
    await setDoc(doc(c.firestore(), "dms", "bob_zed"), { members: ["bob", "zed"], lastAt: old, lastFrom: "zed", last: "", read: {}, expireAt: old });
  });
  await t("a reader deletes a message older than 30 days", () => assertSucceeds(deleteDoc(doc(db("alice"), "dms", CHAT, "msgs", "OldMsgAaaaaaaaaaaaaa"))));
  await t("but not a newer one", () => assertFails(deleteDoc(doc(db("alice"), "dms", CHAT, "msgs", "MsgTwoBbbbbbbbbbbbbb"))));
  await t("a conversation silent for 30 days goes", () => assertSucceeds(deleteDoc(doc(db("bob"), "dms", "bob_zed"))));
  await t("an active one stays", () => assertFails(deleteDoc(doc(db("bob"), "dms", CHAT))));
  await t("a stranger deletes nothing", () => assertFails(deleteDoc(doc(db("zed"), "dms", CHAT, "msgs", "MsgOneAaaaaaaaaaaaaa"))));
  // a reader's own messages go with their account, and only then
  await t("a reader cannot take a message back", () => assertFails(deleteDoc(doc(db("alice"), "dms", CHAT, "msgs", "MsgOneAaaaaaaaaaaaaa"))));
  await t("nor blank the preview", () => assertFails(updateDoc(doc(db("bob"), "dms", CHAT), { last: "" })));
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await setDoc(doc(d, "dms", "alice_fresh", "msgs", "FreshMsgAaaaaaaaaaaa"), { uid: "fresh", text: "Моё", createdAt: serverTimestamp(), flags: [], expireAt: exp() });
    await updateDoc(doc(d, "dms", "alice_fresh"), { lastFrom: "fresh", last: "Моё" });
    await setDoc(doc(d, "dms", "alice_fresh", "msgs", "AliceToFreshAaaaaaaa"), { uid: "alice", text: "Ответ", createdAt: serverTimestamp(), flags: [], expireAt: exp() });
    await setDoc(doc(d, "dmBlocks", "fresh"), { uids: { evil: true } });
    // many conversations, as a busy reader would have: the batch must stay within the rules' limits
    for (let i = 0; i < 25; i++) {
      const chat = "fresh_z" + String(i).padStart(2, "0");
      await setDoc(doc(d, "dms", chat), { members: ["fresh", "z" + String(i).padStart(2, "0")], lastAt: serverTimestamp(), lastFrom: "fresh", last: "Привет", read: {}, expireAt: exp() });
      await setDoc(doc(d, "dms", chat, "msgs", "ManyMsg" + String(i).padStart(2, "0") + "aaaaaaaaaaa"), { uid: "fresh", text: "Привет", createdAt: serverTimestamp(), flags: [], expireAt: exp() });
    }
  });
  await t("the batch that deletes the account takes one's own messages", () => assertSucceeds((() => {
    const d = db("fresh"), b = writeBatch(d);
    b.delete(doc(d, "users", "fresh"));
    b.delete(doc(d, "dmBlocks", "fresh"));
    b.update(doc(d, "dms", "alice_fresh"), { last: "" });
    b.delete(doc(d, "dms", "alice_fresh", "msgs", "FreshMsgAaaaaaaaaaaa"));
    for (let i = 0; i < 25; i++) {
      const chat = "fresh_z" + String(i).padStart(2, "0");
      b.update(doc(d, "dms", chat), { last: "" });
      b.delete(doc(d, "dms", chat, "msgs", "ManyMsg" + String(i).padStart(2, "0") + "aaaaaaaaaaa"));
    }
    return b.commit();
  })()));
  await t("but not the other reader's", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "users", "fresh"), { name: "Новичок", avatar: "sigil-1", photoURL: null, createdAt: longAgo }));
    await assertFails((() => {
      const d = db("fresh"), b = writeBatch(d);
      b.delete(doc(d, "users", "fresh"));
      b.delete(doc(d, "dms", "alice_fresh", "msgs", "AliceToFreshAaaaaaaa"));
      return b.commit();
    })());
  });
}

// ---------- Profile photos (js/photos.js, cloudflare/photos-worker.js) ----------
{
  await seed();
  const ID1 = "PhotoOneAaaaaaaaaaaa", ID2 = "PhotoTwoBbbbbbbbbbbb", GOOGLE = "https://lh3.googleusercontent.com/a/x";
  const own = (uid, id) => `/api/photos/${uid}/${id}.jpg`;
  const sent = (extra = {}) => ({ id: ID1, status: "wait", reason: "", by: "", at: serverTimestamp(), shown: "", googleOff: false, ...extra });
  const stored = (uid, extra = {}) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "photos", uid), { ...sent(), at: longAgo, ...extra }));
  const user = (uid, extra) => env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), "users", uid), extra));
  const P = (d, uid) => doc(d, "photos", uid);
  const wear = (d, uid, avatar, photoURL) => updateDoc(doc(d, "users", uid), { avatar, photoURL });
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "admins", "helper"), { role: "moderator" }));
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "users", "helper"), { name: "Помощница", avatar: "sigil-1", photoURL: null, createdAt: daysAgo, lastCommentAt: longAgo }));

  await t("photo: drawn face ok", () => assertSucceeds(wear(db("alice"), "alice", "face-owl", null)));
  await t("photo: unknown face denied", () => assertFails(wear(db("alice"), "alice", "face-evil", null)));
  await t("photo: own address without approval denied", () => assertFails(wear(db("alice"), "alice", "photo", own("alice", ID1))));
  await t("photo: email not confirmed denied", () => assertFails(setDoc(P(db("alice", false), "alice"), sent())));
  await t("photo: blocked reader denied", () => assertFails(setDoc(P(db("evil"), "evil"), sent())));
  await t("photo: for someone else denied", () => assertFails(setDoc(P(db("alice"), "bob"), sent())));
  await t("photo: sent as approved denied", () => assertFails(setDoc(P(db("alice"), "alice"), sent({ status: "ok", shown: ID1 }))));
  await t("photo: sent as waiting but shown denied", () => assertFails(setDoc(P(db("alice"), "alice"), sent({ shown: ID1 }))));
  await t("photo: odd id denied", () => assertFails(setDoc(P(db("alice"), "alice"), sent({ id: "../x" }))));
  await t("photo: extra field denied", () => assertFails(setDoc(P(db("alice"), "alice"), sent({ note: "x" }))));
  await t("photo: sent ok", () => assertSucceeds(setDoc(P(db("alice"), "alice"), sent())));
  await t("photo: another within a minute denied", () => assertFails(updateDoc(P(db("alice"), "alice"), { id: ID2, at: serverTimestamp() })));
  await t("photo: waiting one cannot be worn", () => assertFails(wear(db("alice"), "alice", "photo", own("alice", ID1))));
  await t("photo: self-approval denied", () => assertFails(updateDoc(P(db("alice"), "alice"), { status: "ok", shown: ID1, by: "alice", at: serverTimestamp() })));
  await t("photo: reader sees theirs", () => assertSucceeds(getDoc(P(db("alice"), "alice"))));
  await t("photo: others do not", () => assertFails(getDoc(P(db("bob"), "alice"))));
  await t("photo: readers cannot list the queue", () => assertFails(getDocs(query(collection(db("bob"), "photos"), where("status", "==", "wait")))));
  await t("photo: the team lists the queue", () => assertSucceeds(getDocs(query(collection(db("helper"), "photos"), where("status", "==", "wait")))));

  const PHOTO = { ok: "photook", no: "photono", off: "photooff" };
  const decide = async (d, who, uid, p, u, log = true) => {
    const b = writeBatch(d), was = await peek("photos", uid);
    if (log) await teamLog(b, d, who, keyOf("photo", uid, was && was.at), PHOTO[p.status], uid);
    b.update(P(d, uid), { by: who, at: serverTimestamp(), ...p });
    if (u) b.update(doc(d, "users", uid), u);
    return b.commit();
  };
  const ok = (id) => ({ status: "ok", reason: "", shown: id });
  await t("photo: moderator cannot approve another photo", () => assertFails(decide(db("helper"), "helper", "alice", ok(ID2))));
  await t("photo: refusal needs a known reason", () => assertFails(decide(db("helper"), "helper", "alice", { status: "no", reason: "ugly" })));
  await t("photo: refusal signed by another denied", () => assertFails(decide(db("helper"), "mod", "alice", { status: "no", reason: "rights" })));
  await t("photo: moderator cannot change an avatar on a whim", () => assertFails(wear(db("helper"), "alice", "sigil-3", null)));
  await t("photo: approval cannot put on another address", () => assertFails(decide(db("helper"), "helper", "alice", ok(ID1), { avatar: "photo", photoURL: GOOGLE })));
  await t("photo: approval cannot touch the name", () => assertFails(decide(db("helper"), "helper", "alice", ok(ID1), { avatar: "photo", photoURL: own("alice", ID1), name: "Другая" })));
  await t("photo: without an entry in the log denied", () => assertFails(decide(db("helper"), "helper", "alice", ok(ID1), { avatar: "photo", photoURL: own("alice", ID1) }, false)));
  await t("photo: moderator approves", () => assertSucceeds(decide(db("helper"), "helper", "alice", ok(ID1), { avatar: "photo", photoURL: own("alice", ID1) })));
  await t("photo: a decision is not changed afterwards", () => assertFails(decide(db("helper"), "helper", "alice", { status: "no", reason: "rights" })));
  const copy = (d, avatar, photoURL) => updateDoc(doc(d, "comments", "CommentOneAaaaaaaaaa"), { avatar, photoURL });
  await t("photo: a reader cannot copy it onto others' comments", () => assertFails(copy(db("bob"), "photo", own("alice", ID1))));
  await t("photo: a moderator copies only what the profile has", () => assertFails(copy(db("helper"), "photo", GOOGLE)));
  await t("photo: a moderator copies it onto the author's comments", () => assertSucceeds(copy(db("helper"), "photo", own("alice", ID1))));
  await t("photo: reader puts on a sign and the photo again", () => assertSucceeds(wear(db("alice"), "alice", "sigil-2", null).then(() => wear(db("alice"), "alice", "photo", own("alice", ID1)))));
  await t("photo: nobody else wears it", () => assertFails(wear(db("bob"), "bob", "photo", own("alice", ID1))));
  await t("photo: comments still go with a photo on", () => assertSucceeds(post(db("alice"), "alice", comment("alice", "Алиса", { avatar: "photo", photoURL: own("alice", ID1) }))));

  // reports
  const report = (d, uid, target, extra = {}) => setDoc(doc(d, "photoReports", target + "_" + uid), { target, uid, photo: own("alice", ID1), reason: "person", note: "", at: serverTimestamp(), ...extra });
  await t("photo report: email not confirmed denied", () => assertFails(report(db("bob", false), "bob", "alice")));
  await t("photo report: blocked reader denied", () => assertFails(report(db("evil"), "evil", "alice")));
  await t("photo report: another photo denied", () => assertFails(report(db("bob"), "bob", "alice", { photo: GOOGLE })));
  await t("photo report: unknown reason denied", () => assertFails(report(db("bob"), "bob", "alice", { reason: "ugly" })));
  await t("photo report: on oneself denied", () => assertFails(report(db("alice"), "alice", "alice")));
  await t("photo report: on a drawn avatar denied", () => assertFails(report(db("alice"), "alice", "bob", { photo: null })));
  await t("photo report ok", () => assertSucceeds(report(db("bob"), "bob", "alice")));
  await t("photo report: twice denied", () => assertFails(report(db("bob"), "bob", "alice")));
  await t("photo report: its target cannot read it", () => assertFails(getDoc(doc(db("alice"), "photoReports", "alice_bob"))));
  await t("photo report: the team reads them", () => assertSucceeds(getDocs(collection(db("helper"), "photoReports"))));

  // taking down
  const off = { id: "", status: "off", reason: "person", shown: "", googleOff: false };
  await t("photo: a reader cannot take down another's", () => assertFails(decide(db("bob"), "bob", "alice", off)));
  await t("photo: down with a drawn avatar and the report", () => assertSucceeds((async () => {
    const d = db("helper"), b = writeBatch(d);
    await teamLog(b, d, "helper", keyOf("photo", "alice", (await peek("photos", "alice")).at), "photooff", "alice");
    b.update(P(d, "alice"), { ...off, by: "helper", at: serverTimestamp() });
    b.update(doc(d, "users", "alice"), { avatar: "sigil-4", photoURL: null });
    b.delete(doc(d, "photoReports", "alice_bob"));
    return b.commit();
  })()));
  await t("photo: taken down cannot be worn", () => assertFails(wear(db("alice"), "alice", "photo", own("alice", ID1))));
  await t("photo: Google one still can", () => assertSucceeds(wear(db("alice"), "alice", "photo", GOOGLE)));
  await t("photo: Google one is taken down", () => assertSucceeds(decide(db("helper"), "helper", "alice", { ...off, googleOff: true }, { avatar: "sigil-4", photoURL: null })));
  await t("photo: and cannot be worn", () => assertFails(wear(db("alice"), "alice", "photo", GOOGLE)));
  await t("photo: the reader cannot lift that", () => assertFails(updateDoc(P(db("alice"), "alice"), { googleOff: false })));
  await t("photo: nor by deleting the record", () => assertFails(deleteDoc(P(db("alice"), "alice"))));
  await t("photo: nor by sending a new one", () => assertFails(stored("alice", { googleOff: true }).then(() => updateDoc(P(db("alice"), "alice"), sent({ id: ID2 })))));
  await t("photo: first decision may be a take-down", () => assertSucceeds(user("bob", { avatar: "photo", photoURL: GOOGLE }).then(async () => {
    const d = db("helper"), b = writeBatch(d);
    await teamLog(b, d, "helper", "photo_bob_0", "photooff", "bob");
    b.set(P(d, "bob"), { ...off, googleOff: true, by: "helper", at: serverTimestamp() });
    b.update(doc(d, "users", "bob"), { avatar: "sigil-1", photoURL: null });
    return b.commit();
  })));

  // the reader's own steps
  const none = { id: "", status: "none", reason: "", by: "" };
  await t("photo: a new one after a minute, the shown one stays", () => assertSucceeds(stored("alice", { status: "ok", shown: ID1, by: "mod" })
    .then(() => updateDoc(P(db("alice"), "alice"), { id: ID2, status: "wait", reason: "", by: "", at: serverTimestamp() }))));
  await t("photo: taking it back does not free the pause", () => assertFails(updateDoc(P(db("alice"), "alice"), { ...none, at: longAgo })));
  await t("photo: taken back, the shown one stays", () => assertSucceeds(updateDoc(P(db("alice"), "alice"), none)));
  await t("photo: taking back cannot show another", () => assertFails(updateDoc(P(db("alice"), "alice"), { ...none, shown: ID2 })));
  await t("photo: deleted by the reader", () => assertSucceeds(updateDoc(P(db("alice"), "alice"), { ...none, shown: "" })));
  await t("photo: goes with the account", () => assertSucceeds((() => {
    const d = db("bob"), b = writeBatch(d);
    b.delete(doc(d, "users", "bob"));
    b.delete(P(d, "bob"));
    return b.commit();
  })()));
}

// ---------- Recorded voices (js/voice.js, cloudflare/voice-worker.js) ----------
{
  await seed();
  const CHAT = "alice_bob", now = serverTimestamp, exp = () => Timestamp.fromMillis(Date.now() + 30 * 86400e3);
  const off = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
  const follow = (uid, ...others) => off((d) => setDoc(doc(d, "follows", uid), { authors: Object.fromEntries(others.map((u) => [u, 1])) }));
  const V = { text: "", voice: 12, flags: [] };
  async function say(uid, extra = V, other = uid === "alice" ? "bob" : "alice", d = db(uid)) {
    await off((x) => updateDoc(doc(x, "users", uid), { lastDmAt: longAgo, lastChatAt: longAgo }));
    const members = [uid, other].sort(), chat = members.join("_"), b = writeBatch(d);
    let fresh = true;
    await off(async (x) => { fresh = !(await getDoc(doc(x, "dms", chat))).exists(); });
    if (fresh) b.set(doc(d, "dms", chat), { members, lastAt: now(), lastFrom: uid, last: "🎤 0:12", read: { [uid]: now() }, expireAt: exp() });
    else b.update(doc(d, "dms", chat), { lastAt: now(), lastFrom: uid, last: "🎤 0:12", ["read." + uid]: now(), expireAt: exp() });
    b.set(doc(d, "dms", chat, "msgs", extra.id || autoId()), (({ id, ...rest }) => ({ uid, createdAt: now(), expireAt: exp(), ...rest }))(extra));
    b.update(doc(d, "users", uid), fresh ? { lastDmAt: now(), lastChatAt: now() } : { lastDmAt: now() });
    return b.commit();
  }
  const may = (uid, chat = CHAT, v = true) => getDoc(doc(db(uid, v), "dmVoice", chat));
  await off((d) => setDoc(doc(d, "admins", "helper"), { role: "moderator" }));
  await off((d) => setDoc(doc(d, "users", "helper"), { name: "Помощница", avatar: "sigil-1", photoURL: null, createdAt: daysAgo, lastCommentAt: longAgo }));

  await t("voice: not between strangers", async () => { await assertFails(may("alice")); await assertFails(say("alice")); });
  await follow("alice", "bob");
  await t("voice: not when only one follows", async () => { await assertFails(may("alice")); await assertFails(say("alice")); await assertFails(may("bob")); await assertFails(say("bob")); });
  await follow("bob", "alice");
  await t("voice: both follow, may ask", async () => { await assertSucceeds(may("alice")); await assertSucceeds(may("bob")); });
  await t("voice: a third reader may not ask", () => assertFails(may("zed")));
  await t("voice: email not confirmed", () => assertFails(may("alice", CHAT, false)));
  await t("voice: odd conversation id", () => assertFails(may("alice", "alice")));
  await t("voice: nothing is written there", () => assertFails(setDoc(doc(db("alice"), "dmVoice", CHAT), { a: 1 })));
  await t("voice: first message", () => assertSucceeds(say("alice")));
  await t("voice: an answer", () => assertSucceeds(say("bob")));
  await t("voice: longer than a minute", () => assertFails(say("alice", { ...V, voice: 61 })));
  await t("voice: no length", () => assertFails(say("alice", { ...V, voice: 0 })));
  await t("voice: with a text", () => assertFails(say("alice", { ...V, text: "и текст" })));
  await t("voice: an empty text is not a message", () => assertFails(say("alice", { text: "", flags: [] })));
  await t("voice: text still goes", () => assertSucceeds(say("alice", { text: "Привет", flags: [] })));
  await t("voice: also to a reader who takes messages from followed authors only", async () => {
    await off((d) => updateDoc(doc(d, "users", "bob"), { dmFollowsOnly: true }));
    await assertSucceeds(say("alice"));
  });
  await t("voice: a report", async () => {
    const id = "VoiceMsgAaaaaaaaaaaa";
    await assertSucceeds(say("alice", { ...V, id }));
    const d = db("bob"), b = writeBatch(d);
    b.set(doc(d, "dmFlags", id + "_bob"), { chat: CHAT, msg: id, uid: "alice", to: "bob", text: "", cats: [], source: "report", reason: "abuse", by: "bob", at: now() });
    b.set(doc(d, "dmCases", CHAT), { at: now() });
    await assertSucceeds(b.commit());
    await assertSucceeds(getDoc(doc(db("helper"), "dms", CHAT, "msgs", id)));
  });
  await t("voice: a blocked sender", async () => {
    await off((d) => setDoc(doc(d, "dmBlocks", "bob"), { uids: { alice: true } }));
    await assertFails(may("alice")); await assertFails(say("alice"));
  });

  const TALE = "VoicedTaleAaaaaaaaaa", R1 = "ReadingOneAaaaaaaaaa", R2 = "ReadingTwoBbbbbbbbbb";
  await off((d) => setDoc(doc(d, "tales", TALE), { uid: "alice", title: "Сказка" }));
  const S = (d, id = TALE) => doc(d, "voiceSends", id), A = (d, id = TALE) => doc(d, "voices", id);
  const sent = (x = {}) => ({ uid: "alice", id: R1, secs: 300, status: "wait", reason: "", by: "", at: now(), ...x });
  await t("reading: someone else's story", () => assertFails(setDoc(S(db("bob")), sent({ uid: "bob" }))));
  await t("reading: in another's name", () => assertFails(setDoc(S(db("bob")), sent())));
  await t("reading: a story that is not there", () => assertFails(setDoc(S(db("alice"), R2), sent())));
  await t("reading: email not confirmed", () => assertFails(setDoc(S(db("alice", false)), sent())));
  await t("reading: approved by oneself", () => assertFails(setDoc(S(db("alice")), sent({ status: "ok" }))));
  await t("reading: longer than 45 minutes", () => assertFails(setDoc(S(db("alice")), sent({ secs: 2701 }))));
  await t("reading: odd id", () => assertFails(setDoc(S(db("alice")), sent({ id: "../x" }))));
  await t("reading: sent", () => assertSucceeds(setDoc(S(db("alice")), sent())));
  await t("reading: another at once denied", () => assertFails(setDoc(S(db("alice")), sent({ id: R2 }))));
  await t("reading: who sees it", async () => {
    await assertSucceeds(getDocs(query(collection(db("alice"), "voiceSends"), where("uid", "==", "alice"))));
    await assertSucceeds(getDocs(query(collection(db("helper"), "voiceSends"), where("status", "==", "wait"))));
    await assertFails(getDoc(S(db("bob"))));
    await assertFails(getDocs(query(collection(db("bob"), "voiceSends"), where("status", "==", "wait"))));
  });
  const logReading = async (b, d, action, coll = "voiceSends") => teamLog(b, d, "helper", keyOf("voice", TALE, (await peek(coll, TALE)).at), action, TALE);
  const approve = async (d, who, x = {}, status = { status: "ok" }, log = true) => {
    const b = writeBatch(d);
    if (log && who === "helper") await logReading(b, d, "voiceok");
    b.set(A(d), { uid: "alice", id: R1, secs: 300, at: now(), ...x });
    b.update(S(d), { reason: "", by: who, at: now(), ...status });
    return b.commit();
  };
  await t("reading: the author cannot approve", () => assertFails(approve(db("alice"), "alice")));
  await t("reading: another recording cannot be approved", () => assertFails(approve(db("helper"), "helper", { id: R2 })));
  await t("reading: nor for another reader", () => assertFails(approve(db("helper"), "helper", { uid: "bob" })));
  await t("reading: approval needs both writes", async () => {
    await assertFails(setDoc(A(db("helper")), { uid: "alice", id: R1, secs: 300, at: now() }));
    await assertFails(updateDoc(S(db("helper")), { status: "ok", reason: "", by: "helper", at: now() }));
  });
  await t("reading: refusal needs a known reason", () => assertFails(updateDoc(S(db("helper")), { status: "no", reason: "ugly", by: "helper", at: now() })));
  await t("reading: without an entry in the log denied", () => assertFails(approve(db("helper"), "helper", {}, { status: "ok" }, false)));
  await t("reading: approved", () => assertSucceeds(approve(db("helper"), "helper")));
  await t("reading: everyone may find it", () => assertSucceeds(getDoc(A(env.unauthenticatedContext().firestore()))));
  await t("reading: nobody else deletes it", () => assertFails(deleteDoc(A(db("bob")))));
  const later = () => off((d) => updateDoc(S(d), { at: longAgo }));
  await t("reading: a new one, not accepted; the old one stays", async () => {
    await later();
    await assertSucceeds(setDoc(S(db("alice")), sent({ id: R2 })));
    const d = db("helper"), b = writeBatch(d);
    await logReading(b, d, "voiceno");
    b.update(S(d), { status: "no", reason: "quality", by: "helper", at: now() });
    await assertSucceeds(b.commit());
    await assertSucceeds(getDoc(A(db("bob"))).then((s) => { if (s.data().id !== R1) throw new Error("changed"); }));
  });
  await t("reading: taken down with a reason", async () => {
    const d = db("helper"), down = { status: "off", reason: "rights", by: "helper", at: now() };
    await assertFails(updateDoc(S(d), down));
    await assertFails(deleteDoc(A(d)));
    const b = writeBatch(d);
    await logReading(b, d, "voiceoff", "voices");
    b.delete(A(d)); b.update(S(d), down);
    await assertSucceeds(b.commit());
  });
  await t("reading: the author deletes what there is", async () => {
    await off((d) => setDoc(A(d), { uid: "alice", id: R1, secs: 300 }));
    const d = db("alice"), b = writeBatch(d);
    b.delete(A(d)); b.delete(S(d));
    await assertSucceeds(b.commit());
  });
}


// ranks: a moderator, a deputy, the administrator. Nobody decides about their own rank or above.
await seed();
{
  const T1 = "RaNkRaNkRaNkRaNk0001", T2 = "RaNkRaNkRaNkRaNk0002", CO = "CommentOwnerAaaaaaaa", CM = "CommentModerAaaaaaaa";
  const at = Timestamp.fromMillis(Date.now() - 3600e3);
  const put = (...a) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), ...a.slice(0, -1)), a[a.length - 1]));
  for (const [uid, name] of [["dep", "Зам"], ["hel", "Помощник"], ["dep2", "Второй зам"]])
    await put("users", uid, { name, avatar: "sigil-1", photoURL: null, createdAt: daysAgo, lastCommentAt: longAgo });
  const entry = (role) => ({ role, by: "mod", at: serverTimestamp() });
  await t("the administrator appoints a deputy", () => assertSucceeds(setDoc(doc(db("mod"), "admins", "dep"), entry("deputy"))));
  await t("and moves them between the two roles", async () => {
    await assertSucceeds(setDoc(doc(db("mod"), "admins", "dep"), entry("moderator")));
    await assertSucceeds(setDoc(doc(db("mod"), "admins", "dep"), entry("deputy")));
    await assertFails(setDoc(doc(db("mod"), "admins", "dep"), entry("owner")));
  });
  await t("a deputy appoints nobody and raises nobody", async () => {
    await setDoc(doc(db("mod"), "admins", "hel"), entry("moderator"));
    await put("admins", "dep2", { role: "deputy" });
    await assertFails(setDoc(doc(db("dep"), "admins", "bob"), { role: "moderator", by: "dep", at: serverTimestamp() }));
    await assertFails(setDoc(doc(db("dep"), "admins", "hel"), { role: "deputy", by: "dep", at: serverTimestamp() }));
    await assertFails(deleteDoc(doc(db("dep"), "admins", "hel")));
    await assertFails(setDoc(doc(db("dep"), "admins", "dep"), { role: "owner", by: "dep", at: serverTimestamp() }));
  });
  await t("the mark by the name says deputy", async () => {
    await assertFails(setDoc(doc(db("dep"), "roles", "team"), { members: { dep: "moderator" }, last: "dep" }));
    await assertSucceeds(setDoc(doc(db("dep"), "roles", "team"), { members: { dep: "deputy" }, last: "dep" }));
  });
  // comments
  const said = (uid, name) => ({ thread: "story-1", parent: null, uid, name, avatar: "sigil-1", photoURL: null, text: "Слова", createdAt: at, likedBy: [], hidden: false, deleted: false });
  await put("comments", CO, said("mod", "Модератор"));
  await put("comments", CM, said("hel", "Помощник"));
  await t("nobody hides the administrator's comment but themselves", async () => {
    await assertFails(hide("hel", CO, "Слова"));
    await assertFails(hide("dep", CO, "Слова"));
  });
  await t("a deputy hides a moderator's comment, a moderator does not hide their own", async () => {
    await assertFails(hide("hel", CM, "Слова"));
    await assertSucceeds(hide("dep", CM, "Слова"));
  });
  await t("only the administrator deletes a comment for good", async () => {
    await assertFails(deleteDoc(doc(db("hel"), "comments", "ReplyOneBbbbbbbbbbbb")));
    await assertFails(deleteDoc(doc(db("dep"), "comments", "ReplyOneBbbbbbbbbbbb")));
  });
  // reports on oneself
  await put("reports", CM + "_bob", { comment: CM, uid: "bob" });
  await put("photoReports", "hel_bob", { target: "hel", uid: "bob" });
  await t("a moderator cannot dismiss reports on themselves; a deputy can", async () => {
    await assertFails(deleteDoc(doc(db("hel"), "reports", CM + "_bob")));
    await assertFails(deleteDoc(doc(db("hel"), "photoReports", "hel_bob")));
    await assertSucceeds(deleteDoc(doc(db("dep"), "reports", CM + "_bob")));
    await assertSucceeds(deleteDoc(doc(db("dep"), "photoReports", "hel_bob")));
  });
  // private messages
  const M = "MsgRankAaaaaaaaaaaaa";
  for (const [chat, members] of [["bob_hel", ["bob", "hel"]], ["bob_mod", ["bob", "mod"]], ["alice_bob", ["alice", "bob"]]]) {
    await put("dms", chat, { members, lastAt: at, lastFrom: "bob", last: "", read: {} });
    await put("dms", chat, "msgs", M, { uid: members[1], text: "x", createdAt: at, flags: [] });
    await put("dmCases", chat, { at });
    await put("dmFlags", M + "_" + chat, { chat, msg: M, uid: members[1] });
  }
  await t("a flagged conversation of the team goes to someone above", async () => {
    await assertFails(getDocs(collection(db("hel"), "dms", "bob_mod", "msgs")));
    await assertFails(getDocs(collection(db("dep"), "dms", "bob_mod", "msgs")));
    await assertSucceeds(getDocs(collection(db("dep"), "dms", "bob_hel", "msgs")));
    await assertFails(deleteDoc(doc(db("hel"), "dmFlags", M + "_bob_hel")));
    await assertFails(deleteDoc(doc(db("hel"), "dmCases", "bob_hel")));
    await assertSucceeds(getDocs(collection(db("hel"), "dms", "alice_bob", "msgs")));
  });
  await t("a flagged message is deleted only with an entry in the log", async () => {
    await assertFails(deleteDoc(doc(db("hel"), "dms", "alice_bob", "msgs", M)));
    const d = db("hel"), b = writeBatch(d);
    b.delete(doc(d, "dms", "alice_bob", "msgs", M));
    await teamLog(b, d, "hel", "dmdel_" + M, "dmdel", M);
    await assertSucceeds(b.commit());
  });
  // blocks by rank
  await t("a moderator blocks for 24 hours at most", async () => {
    await assertFails(punish("hel", "bans", "fresh", sanction("hel", { until: later(48) })));
    await assertFails(punish("hel", "bans", "fresh", sanction("hel", { until: null })));
    await assertSucceeds(punish("hel", "bans", "fresh", sanction("hel")));
    await assertFails(punish("hel", "bans", "fresh", sanction("hel"))); // not prolonged
  });
  await t("a deputy makes it up to 30 days, not for good", async () => {
    await assertFails(punish("dep", "bans", "fresh", sanction("dep", { until: null })));
    await assertFails(punish("dep", "bans", "fresh", sanction("dep", { until: later(24 * 40) })));
    await assertSucceeds(punish("dep", "bans", "fresh", sanction("dep", { until: later(24 * 30) })));
  });
  await t("who lifts a block: the same rank or above", async () => {
    await assertFails(punish("hel", "bans", "fresh", null));
    await assertFails(punish("dep2", "bans", "fresh", null, { log: false }));
    await assertSucceeds(punish("dep2", "bans", "fresh", null));
    await assertSucceeds(punish("mod", "bans", "fresh", sanction("mod", { until: null })));
    await assertFails(punish("dep", "bans", "fresh", null));
    await assertFails(punish("dep", "bans", "fresh", sanction("dep")));
    await assertSucceeds(punish("mod", "bans", "fresh", null));
  });
  await t("nobody on the team is blocked while on it", async () => {
    await assertFails(punish("dep", "bans", "hel", sanction("dep")));
    await assertFails(punish("dep", "mutes", "mod", sanction("dep")));
  });
  await t("a silence set by the administrator is not lifted by a moderator", async () => {
    await assertSucceeds(punish("mod", "mutes", "bob", sanction("mod")));
    await assertFails(punish("hel", "mutes", "bob", null));
    await assertSucceeds(punish("mod", "mutes", "bob", null));
  });
  // stories of the team
  const waits = (uid, name, id) => put("submissions", id, { ...sub(uid, name), createdAt: at, updatedAt: at });
  await waits("hel", "Помощник", T1);
  await t("nobody publishes their own story; a deputy publishes a moderator's", async () => {
    await assertFails(publishAs("hel", T1, tale("hel", "Помощник", { from: T1 })));
    await assertSucceeds(publishAs("dep", T1, tale("hel", "Помощник", { from: T1 })));
  });
  await t("the administrator publishes their own", async () => {
    await waits("mod", "Модератор", T2);
    await assertFails(publishAs("dep", T2, tale("mod", "Модератор", { from: T2 })));
    await assertSucceeds(publishAs("mod", T2, tale("mod", "Модератор", { from: T2 })));
  });
  await t("nobody returns the administrator's story", async () => {
    await assertFails(returnTale("hel", T2));
    await assertFails(returnTale("dep", T2));
  });
  // corrections
  const B1 = "CoRrEcTcOrReCtCoRr01";
  await put("catalog", "tales", { items: {}, last: "" });
  await waits("bob", "Боб", B1);
  const cat = (d) => doc(d, "catalog", "tales");
  const card = (x, extra = {}) => ({ lang: x.lang, genre: x.genre, title: x.title, summary: x.summary, uid: x.uid, authorName: x.authorName, words: 80, publishedAt: x.publishedAt, updatedAt: x.updatedAt, ai: false, place: x.place || "", ...(x.sourceType === "classic" ? { origin: x.origin } : {}), ...(x.cover ? { cover: x.cover } : {}),
    ...Object.fromEntries(["series", "part", "tags", "warns"].filter((k) => k in x).map((k) => [k, x[k]])), ...extra });
  const first = tale("bob", "Боб", { from: B1 });
  await t("a story to correct", () => assertSucceeds(publishAs("hel", B1, first, { more: (b, d) => b.update(cat(d), new FieldPath("items", B1), card(first), "last", B1) })));
  const OLD = ["lang", "genre", "title", "summary", "body", "sourceType", "sourceNote", "origin", "place", "cover", "series", "part", "tags", "warns"];
  const correct = async (who, change, { log = true, version = true, old = {}, catalog = true, note = "Опечатка в названии", prev } = {}) => {
    const d = db(who), b = writeBatch(d), x = await peek("tales", B1), id = autoId(), now = serverTimestamp();
    b.update(doc(d, "tales", B1), { ...change, edit: id, updatedAt: now });
    if (version) b.set(doc(d, "taleVersions", id), { story: B1, uid: x.uid, prev: prev != null ? prev : x.edit || "", note, by: who, byName: (await peek("users", who)).name, at: now, old: { ...Object.fromEntries(OLD.filter((k) => k in x).map((k) => [k, x[k]])), ...old } });
    if (log) await storyLog(b, d, who, id, "edit", B1, { note });
    if (catalog) b.update(cat(d), new FieldPath("items", B1), card({ ...x, ...change, updatedAt: now }), "last", B1);
    return b.commit();
  };
  await t("a moderator corrects the genre and the place, not the text", async () => {
    await assertFails(correct("hel", { title: "Другое имя" }));
    await assertFails(correct("hel", { body: "Другой текст. ".repeat(40) }));
    await assertFails(correct("dep", { summary: "Совсем другое описание истории." }));
    await assertSucceeds(correct("hel", { genre: "dark", place: "abbey" }));
  });
  await t("a correction keeps the version before it, the log and the catalog", async () => {
    await assertFails(correct("mod", { title: "Имя" }, { log: false }));
    await assertFails(correct("mod", { title: "Имя" }, { version: false }));
    await assertFails(correct("mod", { title: "Имя" }, { old: { title: "Не то" } }));
    await assertFails(correct("mod", { title: "Имя" }, { prev: "" }));
    await assertFails(correct("mod", { title: "Имя" }, { catalog: false }));
    await assertFails(correct("mod", { title: "Имя" }, { note: " " }));
    await assertFails(correct("mod", { title: "Имя", uid: "alice" }));
    await assertFails(correct("bob", { title: "Имя" }));
  });
  await t("the administrator corrects the text", () => assertSucceeds(correct("mod", { title: "Легенда о большой реке", body: "Исправлено. ".repeat(40) })));
  await t("the author and the team read the versions, others do not", async () => {
    await assertSucceeds(getDocs(query(collection(db("bob"), "taleVersions"), where("uid", "==", "bob"))));
    await assertSucceeds(getDocs(collection(db("hel"), "taleVersions")));
    await assertFails(getDocs(collection(db("alice"), "taleVersions")));
  });
  const undo = async (who, { change = {}, log = true } = {}) => {
    const d = db(who), b = writeBatch(d), x = await peek("tales", B1), v = await peek("taleVersions", x.edit);
    const back = { ...Object.fromEntries(OLD.filter((k) => k in x && !(k in v.old)).map((k) => [k, deleteField()])), ...v.old, ...change };
    b.update(doc(d, "tales", B1), { ...back, edit: v.prev });
    if (log) await storyLog(b, d, who, "undo_" + x.edit, "undo", B1);
    b.update(cat(d), new FieldPath("items", B1), card({ place: "", ...Object.fromEntries(Object.entries(x).filter(([k]) => !OLD.includes(k))), ...v.old }), "last", B1);
    return b.commit();
  };
  await t("only the author brings the version back, exactly as it was", async () => {
    await assertFails(undo("alice"));
    await assertFails(undo("bob", { change: { body: "Совсем новое. ".repeat(40) } }));
    await assertFails(undo("bob", { log: false }));
    await assertSucceeds(undo("bob"));
    if ((await peek("tales", B1)).genre !== "dark") throw new Error("the first correction is gone too");
    await assertSucceeds(undo("bob"));
    const x = await peek("tales", B1);
    if (x.genre !== first.genre || x.edit !== "") throw new Error("not the first version");
    await assertFails(undo("bob").catch((e) => { throw Object.assign(e, { code: "permission-denied" }); }));
  });
  await t("the team corrects tags and warnings; the series only the administrator", async () => {
    await assertFails(correct("hel", { series: "Чужой цикл", part: 1 }));
    await assertFails(correct("hel", { tags: ["gold"] }));
    await assertSucceeds(correct("hel", { tags: ["road"], warns: ["death"] }));
    await assertFails(undo("bob", { change: { tags: ["road"] } }));
    await assertSucceeds(undo("bob"));
    if ("tags" in (await peek("tales", B1))) throw new Error("the tags stayed");
    // everything at once: near the limit of expressions a request may take
    await assertSucceeds(correct("mod", { title: "Большая река", place: "abbey", cover: "dark-42", sourceType: "classic", origin: "Автор", series: "Река", part: 2, tags: ["dragons", "magic", "road", "mystery", "winter"], warns: ["violence", "horror", "death", "abuse", "selfharm"] }));
    await assertSucceeds(undo("bob"));
  });
  await t("the author cannot write other entries in the log", () => assertFails(setDoc(doc(db("bob"), "taleLog", autoId()), { action: "dismiss", story: B1, title: "", author: "", note: "", by: "bob", byName: "Боб", at: serverTimestamp() })));
  // names
  const KEY = nkey("Злодей");
  await put("names", KEY, { uid: "evil" });
  const offName = async (who, name, { log = true } = {}) => {
    const d = db(who), b = writeBatch(d), id = autoId();
    b.update(doc(d, "users", "evil"), { name, nameOff: id });
    b.set(doc(d, "names", nkey(name)), { uid: "evil" });
    b.update(doc(d, "names", KEY), { uid: "off" });
    if (log) await teamLog(b, d, who, id, "name", "evil");
    return b.commit();
  };
  await t("the team takes off a name only for a neutral one", async () => {
    await assertFails(offName("hel", "Дурак"));
    await assertFails(offName("hel", "Читатель 4821", { log: false }));
    await assertFails(offName("bob", "Читатель 4821"));
    await assertSucceeds(offName("hel", "Читатель 4821"));
  });
  await t("the name taken off is nobody's", async () => {
    await assertFails(renameTo(db("evil"), "evil", "Злодей"));
    await assertFails(renameTo(db("bob"), "bob", "Злодей"));
    await assertFails(deleteDoc(doc(db("hel"), "names", KEY)));
  });
  await t("the reader picks another name, and the notice goes", async () => {
    const d = db("evil"), b = writeBatch(d);
    b.update(doc(d, "users", "evil"), { name: "Добряк", nameOff: deleteField() });
    b.set(doc(d, "names", nkey("Добряк")), { uid: "evil" });
    b.delete(doc(d, "names", nkey("Читатель 4821")));
    await assertSucceeds(b.commit());
    await assertFails(updateDoc(doc(d, "users", "evil"), { nameOff: "x" }));
  });
  await t("nobody renames the administrator", async () => {
    const d = db("dep"), b = writeBatch(d), id = autoId();
    b.update(doc(d, "users", "mod"), { name: "Читатель 1111", nameOff: id });
    b.set(doc(d, "names", nkey("Читатель 1111")), { uid: "mod" });
    await teamLog(b, d, "dep", id, "name", "mod");
    await assertFails(b.commit());
  });
  // the log
  await t("the team's log: read by the team, never changed", async () => {
    const e = (await getDocs(collection(db("hel"), "teamLog"))).docs[0];
    await assertFails(updateDoc(e.ref, { note: "другое" }));
    await assertFails(deleteDoc(doc(db("mod"), "teamLog", e.id)));
    await assertFails(getDocs(collection(db("bob"), "teamLog")));
    await assertFails(setDoc(doc(db("bob"), "teamLog", autoId()), { action: "hide", target: "x", uid: "", name: "", note: "", by: "bob", byName: "Боб", at: serverTimestamp() }));
  });
}

// series, tags and warnings
{
  await seed();
  const ALL = { place: "abbey", cover: "dark-42", ai: false, series: "Хроники реки", part: 2, tags: ["dragons", "magic", "road", "mystery", "winter"], warns: ["violence", "horror", "death", "abuse", "selfharm"] };
  const S = "SeRiEsSeRiEsSeRiEs01";
  const bad = [["a series without a part", { part: undefined }], ["a part without a series", { series: undefined }], ["a one-letter series", { series: "Р" }],
    ["a series with spaces around", { series: " Река " }], ["a long series", { series: "р".repeat(81) }], ["part 0", { part: 0 }], ["part 100", { part: 100 }], ["part 1.5", { part: 1.5 }], ["a part in words", { part: "2" }],
    ["six tags", { tags: ["dragons", "magic", "monsters", "ghosts", "gods", "beasts"] }], ["the same tag twice", { tags: ["magic", "magic"] }], ["an unknown tag", { tags: ["<b>"] }], ["an empty list of tags", { tags: [] }], ["tags in a string", { tags: "magic" }],
    ["an unknown warning", { warns: ["boring"] }], ["the same warning twice", { warns: ["death", "death"] }]];
  for (const [name, change] of bad) {
    const data = Object.fromEntries(Object.entries(sub("bob", "Боб", { ...ALL, ...change })).filter(([, v]) => v !== undefined));
    await t("story with " + name + " denied", () => assertFails(send(db("bob"), "bob", S, data)));
  }
  await t("story with a series, tags and warnings ok", () => assertSucceeds(send(db("bob"), "bob", S, sub("bob", "Боб", ALL))));
  await t("published only with the same series, tags and warnings", async () => {
    const as = (x) => publishAs("mod", S, tale("bob", "Боб", { ...ALL, from: S, ...x }));
    await assertFails(as({ part: 3 }));
    await assertFails(as({ series: "Другой цикл" }));
    await assertFails(as({ tags: ["magic"] }));
    await assertFails(as({ warns: ["death"] }));
    await assertSucceeds(as({}));
  });
  await t("returned to the author with all of it", async () => {
    await assertFails(returnTale("mod", S, { change: { tags: ["love"] } }));
    await assertSucceeds(returnTale("mod", S));
  });
  await t("the author takes the story out of the series", async () => {
    await unpace("bob");
    await assertFails(send(db("bob"), "bob", S, { series: deleteField(), status: "pending", reason: "", updatedAt: serverTimestamp() }, "update"));
    await assertSucceeds(send(db("bob"), "bob", S, { series: deleteField(), part: deleteField(), tags: deleteField(), status: "pending", reason: "", updatedAt: serverTimestamp() }, "update"));
  });
}

// "about me"
{
  await seed();
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "admins", "fresh"), { role: "moderator" }));
  const me = (who, about, ok = true) => updateDoc(doc(db(who, ok), "users", who), { about });
  await t("about me ok", () => assertSucceeds(me("alice", "Пишу сказки.\nМой блог: https://blog.example")));
  await t("about me: 301 characters denied", () => assertFails(me("alice", "я".repeat(301))));
  await t("about me: empty denied", () => assertFails(me("alice", " ")));
  await t("about me: not a string denied", () => assertFails(me("alice", ["x"])));
  await t("about me: four links denied", () => assertFails(me("alice", "www.a.com www.b.com www.c.com www.d.com")));
  await t("about me: email not confirmed denied", () => assertFails(me("bob", "Привет", false)));
  await t("about me: blocked denied", () => assertFails(me("evil", "Привет")));
  await t("about me: for another denied", () => assertFails(updateDoc(doc(db("bob"), "users", "alice"), { about: "Я глупая" })));
  await t("about me: silenced denied, other fields stay open", async () => {
    await assertSucceeds(punish("mod", "mutes", "bob", sanction("mod")));
    await assertFails(me("bob", "Привет"));
    await assertSucceeds(updateDoc(doc(db("bob"), "users", "bob"), { avatar: "sigil-2" }));
    await assertSucceeds(punish("mod", "mutes", "bob", null));
  });
  const text = (await peek("users", "alice")).about;
  const report = (who, extra = {}, ok = true) => setDoc(doc(db(who, ok), "aboutReports", (extra.target || "alice") + "_" + who), { target: "alice", uid: who, text, reason: "spam", note: "", at: serverTimestamp(), ...extra });
  await t("about me report: wrong ones denied", async () => {
    await assertFails(report("bob", { text: "Другое" }));
    await assertFails(report("bob", { reason: "person" }));
    await assertFails(report("bob", { uid: "mod" }));
    await assertFails(report("bob", { target: "mod", text: null }));
    await assertFails(report("alice"));
    await assertFails(report("evil"));
    await assertFails(report("bob", {}, false));
  });
  await t("about me report ok", () => assertSucceeds(report("bob")));
  await t("about me report: seen by its author and the team", async () => {
    await assertSucceeds(getDocs(query(collection(db("bob"), "aboutReports"), where("uid", "==", "bob"))));
    await assertSucceeds(getDocs(collection(db("fresh"), "aboutReports")));
    await assertFails(getDoc(doc(db("alice"), "aboutReports", "alice_bob")));
  });
  const clear = async (who, uid, { log = true, change = {} } = {}) => {
    const d = db(who), b = writeBatch(d), id = autoId();
    b.update(doc(d, "users", uid), { about: deleteField(), aboutOff: id, ...change });
    if (log) await teamLog(b, d, who, id, "about", uid, { uid, note: text });
    if (uid === "alice") b.delete(doc(d, "aboutReports", "alice_bob"));
    return b.commit();
  };
  await t("about me: cleared by the team, with an entry in the log", async () => {
    await assertFails(clear("bob", "alice"));
    await assertFails(clear("fresh", "alice", { log: false }));
    await assertFails(clear("fresh", "alice", { change: { about: "Исправлено" } }));
    await assertFails(clear("fresh", "alice", { change: { name: "Другое" } }));
    await assertSucceeds(clear("fresh", "alice"));
    await assertFails(clear("fresh", "alice"));
  });
  await t("about me: a moderator does not clear the administrator's", async () => {
    await assertSucceeds(me("mod", "Это мой сайт"));
    await assertFails(clear("fresh", "mod"));
  });
  await t("about me: a new text takes the notice off", async () => {
    await assertFails(updateDoc(doc(db("alice"), "users", "alice"), { aboutOff: "x" }));
    await assertSucceeds(updateDoc(doc(db("alice"), "users", "alice"), { about: "Пишу сказки.", aboutOff: deleteField() }));
  });
}

console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup();
process.exit(fail ? 1 : 0);
