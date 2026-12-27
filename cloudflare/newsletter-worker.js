// Cloudflare Worker: the site's newsletter (jojoing.com/api/newsletter).
//
// The form on the site sends an address here. The Worker checks that the
// request comes from a reader and not a script (Firebase App Check), emails a
// link through Brevo, and puts the address on the list only after the reader
// has opened that link (double opt-in). It then sends the welcome letter.
// Nothing is stored here: the links carry the address, signed with a key made
// from BREVO_API_KEY, so nobody can confirm or unsubscribe someone else.
//
// Setup, step by step: cloudflare/newsletter.md. In short:
//   Cloudflare dashboard → Workers & Pages → Create → Worker, paste this file,
//   Settings → Variables and Secrets → add the secret BREVO_API_KEY,
//   Settings → Domains & Routes → Add route: jojoing.com/api/newsletter*
// Check: https://jojoing.com/api/newsletter answers {"ok":true,"ready":true}.
//
// The lists "JoJo ING · RU", "· EN", "· HE" and "· UK" are created in Brevo by
// themselves with the first subscriber. The monthly letters are made from the
// same layout by tools/newsletter/build.mjs.
// This folder is not published with the site (see .github/workflows/static.yml).

const SITE = "https://jojoing.com";
const API = "https://api.brevo.com/v3";
const SENDER = { name: "JoJo ING", email: "news@jojoing.com" };
const LANGS = ["ru", "en", "he", "uk"];
const FOLDER = "JoJo ING";
const listName = (lang) => "JoJo ING · " + lang.toUpperCase();

// From js/config.js → firebase: the project's number and the app's id (both are public).
const FIREBASE_PROJECT = "475184734405";
const FIREBASE_APP = "1:475184734405:web:bd0af0cb86dea76d2dd0ac";
const APPCHECK_KEYS = "https://firebaseappcheck.googleapis.com/v1/jwks";

const CONFIRM_DAYS = 7;
const COOLDOWN = 600; // seconds before another confirmation goes to the same address

/* ---------- The letters ---------- */

const FOOT = {
  ru: { from: "JoJo ING — сайт фэнтезийных историй. Ведёт Виктор Сердюк, Израиль.", why: "Вы получили это письмо, потому что подписались на новости jojoing.com.", leave: "Отписаться", privacy: "Конфиденциальность" },
  en: { from: "JoJo ING, a home for fantasy stories. Run by Victor Serdiuk, Israel.", why: "You are getting this letter because you subscribed to news from jojoing.com.", leave: "Unsubscribe", privacy: "Privacy" },
  he: { from: "JoJo ING — אתר של סיפורי פנטזיה. מנהל האתר: ויקטור סרדיוק, ישראל.", why: "קיבלתם את המכתב הזה כי נרשמתם לחדשות של jojoing.com.", leave: "ביטול הרשמה", privacy: "פרטיות" },
  uk: { from: "JoJo ING — сайт фентезійних історій. Веде Віктор Сердюк, Ізраїль.", why: "Ви отримали цей лист, бо підписалися на новини jojoing.com.", leave: "Відписатися", privacy: "Конфіденційність" }
};

const CONFIRM = {
  ru: {
    subject: "Подтвердите подписку на JoJo ING",
    preview: "Остался один шаг: нажмите кнопку в письме.",
    title: "Остался один шаг",
    text: ["Кто-то, надеемся, что вы, указал этот адрес в форме подписки на jojoing.com. Подтвердите его, и раз в месяц мы будем присылать новые истории, темы из клубов и новости сайта."],
    button: "Подтвердить подписку",
    small: "Ссылка действует 7 дней. Если вы не подписывались, ничего не делайте: без подтверждения мы больше не напишем.",
    why: "Это служебное письмо: оно пришло один раз, в ответ на запрос на сайте."
  },
  en: {
    subject: "Confirm your JoJo ING subscription",
    preview: "One step left: press the button in this letter.",
    title: "One step left",
    text: ["Someone, hopefully you, entered this address in the subscription form on jojoing.com. Confirm it, and once a month we will send you new stories, club discussions and news from the site."],
    button: "Confirm my subscription",
    small: "The link works for 7 days. If you did not subscribe, do nothing: without your confirmation we will not write again.",
    why: "This is a one-time service letter, sent in reply to a request on the site."
  },
  he: {
    subject: "אשרו את ההרשמה לניוזלטר של JoJo ING",
    preview: "נשאר צעד אחד: לחצו על הכפתור שבמכתב.",
    title: "נשאר צעד אחד",
    text: ["מישהו, ואנחנו מקווים שזה אתם, הזין את הכתובת הזאת בטופס ההרשמה ב־jojoing.com. אשרו אותה, ופעם בחודש נשלח לכם סיפורים חדשים, דיונים מהמועדונים וחדשות מהאתר."],
    button: "אישור ההרשמה",
    small: "הקישור תקף ל־7 ימים. אם לא נרשמתם, אין צורך לעשות דבר: בלי אישור לא נכתוב לכם שוב.",
    why: "זהו מכתב שירות חד־פעמי שנשלח בתגובה לבקשה באתר."
  },
  uk: {
    subject: "Підтвердьте підписку на JoJo ING",
    preview: "Залишився один крок: натисніть кнопку в листі.",
    title: "Залишився один крок",
    text: ["Хтось, сподіваємося, що ви, вказав цю адресу у формі підписки на jojoing.com. Підтвердьте її, і раз на місяць ми надсилатимемо нові історії, теми з клубів і новини сайту."],
    button: "Підтвердити підписку",
    small: "Посилання діє 7 днів. Якщо ви не підписувалися, нічого не робіть: без підтвердження ми більше не напишемо.",
    why: "Це службовий лист: він надійшов один раз, у відповідь на запит на сайті."
  }
};

const WELCOME = {
  ru: {
    subject: "Добро пожаловать в JoJo ING",
    preview: "С чего начать: история, карта мира и клубы.",
    title: "Добро пожаловать",
    text: ["Подписка подтверждена. Письма приходят раз в месяц, иногда чуть чаще, если на сайте случилось что-то важное, например конкурс.", "А пока вот с чего можно начать:"],
    items: [
      ["«Обезьянья лапа» У. У. Джекобса", "Три желания, и каждое исполняется не так, как хотелось.", "/story-the-monkeys-paw.html"],
      ["Карта мира", "Истории разложены по местам на карте. Читайте и собирайте печати в паспорт путешественника.", "/map.html?lang=ru"],
      ["Клубы", "Клубы по интересам: спросить совета, поспорить о мифах, показать черновик.", "/clubs.html?lang=ru"]
    ],
    after: "Пишете сами? Пришлите свою историю: её прочитает модератор, и она появится на сайте под вашим именем.",
    button: "Открыть истории", href: "/stories.html?lang=ru"
  },
  en: {
    subject: "Welcome to JoJo ING",
    preview: "Where to start: a story, the world map and the clubs.",
    title: "Welcome",
    text: ["Your subscription is confirmed. We write once a month, and now and then a little more often when something big happens on the site, such as a contest.", "Meanwhile, here is where you can start:"],
    items: [
      ["“The Monkey's Paw” by W. W. Jacobs", "Three wishes, and none of them comes true the way you would like.", "/story-the-monkeys-paw-en.html"],
      ["The world map", "Every story has its place on the map. Read them and collect stamps in your traveller's passport.", "/map.html?lang=en"],
      ["The clubs", "Clubs for every taste: ask for advice, argue about myths, show a draft.", "/clubs.html?lang=en"]
    ],
    after: "Do you write? Send us your story: a moderator will read it, and it will appear on the site under your name.",
    button: "Open the stories", href: "/stories.html?lang=en"
  },
  he: {
    subject: "ברוכים הבאים ל־JoJo ING",
    preview: "מאיפה להתחיל: סיפור, מפת העולם והמועדונים.",
    title: "ברוכים הבאים",
    text: ["ההרשמה אושרה. אנחנו כותבים פעם בחודש, ולפעמים קצת יותר אם קורה באתר משהו חשוב, למשל תחרות.", "בינתיים, הנה מאיפה אפשר להתחיל:"],
    items: [
      ["«כף הקוף» מאת ו״ו ג׳ייקובס", "שלוש משאלות, ואף אחת מהן לא מתגשמת כמו שרוצים.", "/story-the-monkeys-paw-he.html"],
      ["מפת העולם", "לכל סיפור יש מקום על המפה. קראו ואספו חותמות בדרכון המטיילים.", "/map.html?lang=he"],
      ["המועדונים", "מועדונים לכל טעם: לבקש עצה, להתווכח על מיתוסים, להראות טיוטה.", "/clubs.html?lang=he"]
    ],
    after: "כותבים בעצמכם? שלחו לנו סיפור: המנהל יקרא אותו, והוא יופיע באתר בשמכם.",
    button: "לפתוח את הסיפורים", href: "/stories.html?lang=he"
  },
  uk: {
    subject: "Ласкаво просимо до JoJo ING",
    preview: "З чого почати: історія, мапа світу та клуби.",
    title: "Ласкаво просимо",
    text: ["Підписку підтверджено. Листи надходять раз на місяць, інколи трохи частіше, якщо на сайті сталося щось важливе, наприклад конкурс.", "А поки ось із чого можна почати:"],
    items: [
      ["«Мавпяча лапа» В. В. Джейкобса", "Три бажання, і кожне здійснюється не так, як хотілося.", "/story-the-monkeys-paw-uk.html"],
      ["Мапа світу", "Історії розкладено по місцях на мапі. Читайте та збирайте печатки в паспорт мандрівника.", "/map.html?lang=uk"],
      ["Клуби", "Клуби за інтересами: спитати поради, посперечатися про міфи, показати чернетку.", "/clubs.html?lang=uk"]
    ],
    after: "Пишете самі? Надішліть свою історію: її прочитає модератор, і вона з’явиться на сайті під вашим ім’ям.",
    button: "Відкрити історії", href: "/stories.html?lang=uk"
  }
};

const FONT = "font-family:Georgia,'Times New Roman',serif;";
const SANS = "font-family:Arial,Helvetica,sans-serif;";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const abs = (url) => (url.startsWith("/") ? SITE + url : url);
const isolate = (s, lang) => (lang === "he" ? s.replace(/(JoJo ING|jojoing\.com)/g, '<span dir="ltr">$1</span>') : s);

/* A letter: { lang, subject, preview, banner?, blocks, why, leave? }. Blocks:
   { h }, { p }, { small }, { button, href }, { card: { title, text, href, image?, by? } }.
   Tables and inline styles, because that is what mail programs understand. */
function letterHTML(letter) {
  const { lang, blocks } = letter;
  const dir = lang === "he" ? "rtl" : "ltr";
  const side = lang === "he" ? "right" : "left";
  const foot = FOOT[lang];
  const text = (s) => isolate(esc(s), lang);
  const row = (html, pad) => `<tr><td align="${side}" style="padding:${pad || "0 32px 16px"};text-align:${side};${SANS}font-size:16px;line-height:1.6;color:#2a2238;">${html}</td></tr>`;
  const body = blocks.map((b) => {
    if (b.h) return row(`<h1 style="margin:0;${FONT}font-size:28px;line-height:1.25;font-weight:bold;color:#2a2238;">${text(b.h)}</h1>`, "32px 32px 12px");
    if (b.h2) return row(`<h2 style="margin:0;${FONT}font-size:21px;line-height:1.3;font-weight:bold;color:#2a2238;">${text(b.h2)}</h2>`, "16px 32px 8px");
    if (b.p) return row(text(b.p));
    if (b.small) return row(`<span style="font-size:14px;color:#665869;">${text(b.small)}</span>`);
    if (b.button) return row(`<a href="${esc(abs(b.href))}" style="display:inline-block;background:#4e3563;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:10px;">${text(b.button)}</a>`, "8px 32px 24px");
    if (b.card) {
      const c = b.card, href = esc(abs(c.href));
      return row(
        (c.image ? `<a href="${href}"><img src="${esc(abs(c.image))}" alt="" width="536" style="display:block;width:100%;height:auto;border:0;border-radius:10px;margin:0 0 12px;"></a>` : "") +
        `<a href="${href}" style="${FONT}font-size:19px;font-weight:bold;color:#4e3563;">${text(c.title)}</a>` +
        (c.by ? `<br><span style="font-size:14px;color:#665869;">${text(c.by)}</span>` : "") +
        `<br>${text(c.text)}`, "0 32px 20px");
    }
    return "";
  }).join("\n");
  const banner = letter.banner
    ? `<tr><td><img src="${esc(abs(letter.banner))}" alt="" width="600" style="display:block;width:100%;height:auto;border:0;"></td></tr>`
    : `<tr><td align="${side}" style="background:#211a2e;padding:20px 32px;text-align:${side};${FONT}font-size:24px;font-weight:bold;color:#f4ead9;"><span dir="ltr">JoJo <span style="color:#e9b98a;">ING</span></span></td></tr>`;
  const leave = letter.leave ? `<a href="${letter.leave.startsWith("{{") ? letter.leave : esc(letter.leave)}" style="color:#665869;">${esc(foot.leave)}</a> &nbsp;·&nbsp; ` : "";
  return `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(letter.subject)}</title></head>
<body style="margin:0;padding:0;background:#f2eaed;" dir="${dir}">
<div style="display:none;max-height:0;overflow:hidden;">${esc(letter.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="${dir}" style="background:#f2eaed;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" dir="${dir}" style="width:100%;max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;">
${banner}
${body}
<tr><td align="${side}" style="padding:20px 32px 28px;text-align:${side};border-top:1px solid #e4d8dc;${SANS}font-size:13px;line-height:1.6;color:#665869;">${text(letter.why || foot.why)}<br>${text(foot.from)} <a href="mailto:${SENDER.email}" style="color:#665869;">${SENDER.email}</a><br>${leave}<a href="${SITE}/privacy.html?lang=${lang}" style="color:#665869;">${esc(foot.privacy)}</a></td></tr>
</table></td></tr></table>
</body>
</html>`;
}

/* The same letter as plain text, for mail programs that show no HTML. */
function letterText(letter) {
  const foot = FOOT[letter.lang];
  const lines = letter.blocks.map((b) =>
    b.button ? b.button + ": " + abs(b.href)
      : b.card ? [b.card.title, b.card.by, b.card.text, abs(b.card.href)].filter(Boolean).join("\n")
        : b.h || b.h2 || b.p || b.small);
  lines.push("—", letter.why || foot.why, foot.from + " " + SENDER.email);
  if (letter.leave) lines.push(foot.leave + ": " + letter.leave);
  return lines.join("\n\n");
}

function confirmLetter(lang, link) {
  const c = CONFIRM[lang];
  return { lang, subject: c.subject, preview: c.preview, why: c.why,
    blocks: [{ h: c.title }, ...c.text.map((p) => ({ p })), { button: c.button, href: link }, { small: c.small }] };
}

function welcomeLetter(lang, leave) {
  const w = WELCOME[lang];
  return { lang, subject: w.subject, preview: w.preview, leave, banner: "/images/contest.jpg",
    blocks: [{ h: w.title }, ...w.text.map((p) => ({ p })),
      ...w.items.map(([title, text, href]) => ({ card: { title, text, href } })),
      { p: w.after }, { button: w.button, href: w.href }] };
}

/* ---------- Signed links ---------- */

const bytes = (s) => new TextEncoder().encode(s);
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function signingKey(env) {
  return crypto.subtle.importKey("raw", bytes("jojoing newsletter links:" + env.BREVO_API_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function makeToken(env, data) {
  const body = b64(bytes(JSON.stringify(data)));
  return body + "." + b64(await crypto.subtle.sign("HMAC", await signingKey(env), bytes(body)));
}

/* What the link carries, or null if it was changed, is for another action or has expired. */
async function readToken(env, token, action) {
  try {
    const [body, sig] = String(token).split(".");
    if (!(await crypto.subtle.verify("HMAC", await signingKey(env), unb64(sig), bytes(body)))) return null;
    const data = JSON.parse(new TextDecoder().decode(unb64(body)));
    if (data.a !== action || !LANGS.includes(data.l) || (data.x && data.x < Date.now())) return null;
    return data;
  } catch { return null; }
}

/* ---------- Is it a reader? Firebase App Check ---------- */

let jwks = null, jwksAt = 0;

async function fromReader(token) {
  try {
    const [head, body, sig] = String(token).split(".");
    const header = JSON.parse(new TextDecoder().decode(unb64(head)));
    const claims = JSON.parse(new TextDecoder().decode(unb64(body)));
    if (header.alg !== "RS256" || header.typ !== "JWT") return false;
    if (claims.iss !== "https://firebaseappcheck.googleapis.com/" + FIREBASE_PROJECT) return false;
    if (![].concat(claims.aud).includes("projects/" + FIREBASE_PROJECT) || claims.sub !== FIREBASE_APP) return false;
    if (!(claims.exp * 1000 > Date.now())) return false;
    if (!jwks || Date.now() - jwksAt > 6 * 3600e3) {
      const r = await fetch(APPCHECK_KEYS);
      if (!r.ok) return false;
      jwks = (await r.json()).keys;
      jwksAt = Date.now();
    }
    const jwk = jwks.find((k) => k.kid === header.kid);
    if (!jwk) return false;
    const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e }, alg, false, ["verify"]);
    return await crypto.subtle.verify(alg, key, unb64(sig), bytes(head + "." + body));
  } catch { return false; }
}

/* ---------- Brevo ---------- */

async function brevo(key, method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { "api-key": key, accept: "application/json", "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  if (!r.ok) {
    const e = new Error("Brevo " + method + " " + path.split("?")[0].replace(/[^/]*(@|%40)[^/]*/, "…") + ": " + r.status + " " + text.slice(0, 200));
    e.status = r.status;
    throw e;
  }
  return text ? JSON.parse(text) : {};
}

/* { ru: id, en: id, he: id, uk: id }; the folder and the lists are created if they are not there yet. */
async function findLists(key) {
  const found = (await brevo(key, "GET", "/contacts/lists?limit=50&offset=0")).lists || [];
  const ids = {};
  let folder = null;
  for (const lang of LANGS) {
    const list = found.find((l) => l.name === listName(lang));
    if (list) { ids[lang] = list.id; continue; }
    if (!folder) {
      const folders = (await brevo(key, "GET", "/contacts/folders?limit=50&offset=0")).folders || [];
      folder = folders.find((f) => f.name === FOLDER) || await brevo(key, "POST", "/contacts/folders", { name: FOLDER });
    }
    ids[lang] = (await brevo(key, "POST", "/contacts/lists", { name: listName(lang), folderId: folder.id })).id;
  }
  return ids;
}

let lists = null;

function send(env, to, letter, tag) {
  return brevo(env.BREVO_API_KEY, "POST", "/smtp/email", {
    sender: SENDER, replyTo: SENDER, to: [{ email: to }], subject: letter.subject,
    htmlContent: letterHTML(letter), textContent: letterText(letter), tags: [tag]
  });
}

/* ---------- Requests ---------- */

const answer = (status, data) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});

async function subscribe(env, body) {
  const email = String(body.email || "").trim().toLowerCase();
  const lang = LANGS.includes(body.lang) ? body.lang : "en";
  if (email.length > 254 || !/^[^\s@<>"',;:]+@[^\s@<>"',;:]+\.[^\s@<>"',;:.]{2,}$/.test(email)) return answer(400, { error: "email" });
  if (body.website) return answer(200, { ok: true }); // the field only bots fill in
  if (!(await fromReader(body.check))) return answer(403, { error: "bot" });
  // The same address again within a few minutes: the first letter is on its way.
  const hash = b64(await crypto.subtle.digest("SHA-256", bytes(email)));
  const sent = new Request(SITE + "/api/newsletter/sent/" + hash);
  if (await caches.default.match(sent)) return answer(200, { ok: true });
  const token = await makeToken(env, { a: "confirm", e: email, l: lang, x: Date.now() + CONFIRM_DAYS * 86400e3 });
  await send(env, email, confirmLetter(lang, `/newsletter.html?lang=${lang}&confirm=${token}`), "confirm");
  await caches.default.put(sent, new Response("1", { headers: { "cache-control": "max-age=" + COOLDOWN } }));
  return answer(200, { ok: true });
}

async function confirm(env, body) {
  const data = await readToken(env, body.token, "confirm");
  if (!data) return answer(400, { error: "link" });
  const key = env.BREVO_API_KEY, who = "/contacts/" + encodeURIComponent(data.e);
  if (!lists) lists = await findLists(key);
  const before = await brevo(key, "GET", who).catch((e) => { if (e.status === 404) return null; throw e; });
  const already = !!before && !before.emailBlacklisted && (before.listIds || []).includes(lists[data.l]);
  if (already) return answer(200, { ok: true, lang: data.l }); // the link opened twice: one welcome letter is enough
  // Someone who left earlier and has now confirmed again wants the letters back.
  try {
    await brevo(key, "POST", "/contacts", { email: data.e, listIds: [lists[data.l]], updateEnabled: true, emailBlacklisted: false });
  } catch (e) { lists = null; throw e; } // a list may have been deleted in Brevo: look them up again next time
  // One language per reader, or each letter would come twice.
  const others = LANGS.filter((l) => l !== data.l).map((l) => lists[l]).filter((id) => before && (before.listIds || []).includes(id));
  if (others.length) await brevo(key, "PUT", who, { unlinkListIds: others });
  const leave = await makeToken(env, { a: "leave", e: data.e, l: data.l });
  // The reader is subscribed by now, so a welcome letter that fails to leave is not their problem.
  await send(env, data.e, welcomeLetter(data.l, `${SITE}/newsletter.html?lang=${data.l}&leave=${leave}`), "welcome").catch((e) => console.error(e.message));
  return answer(200, { ok: true, lang: data.l });
}

async function leave(env, body) {
  const data = await readToken(env, body.token, "leave");
  if (!data) return answer(400, { error: "link" });
  await brevo(env.BREVO_API_KEY, "DELETE", "/contacts/" + encodeURIComponent(data.e)).catch((e) => { if (e.status !== 404) throw e; });
  return answer(200, { ok: true });
}

export default {
  async fetch(request, env) {
    if (request.method === "GET") return answer(200, { ok: true, ready: !!env.BREVO_API_KEY });
    if (request.method !== "POST") return answer(405, { error: "method" });
    if (request.headers.get("origin") !== SITE) return answer(403, { error: "origin" });
    if (!env.BREVO_API_KEY) return answer(503, { error: "setup" });
    let body;
    try {
      const raw = await request.text();
      if (raw.length > 8000) return answer(413, { error: "size" });
      body = JSON.parse(raw) || {};
    } catch { return answer(400, { error: "json" }); }
    try {
      if (body.action === "subscribe") return await subscribe(env, body);
      if (body.action === "confirm") return await confirm(env, body);
      if (body.action === "leave") return await leave(env, body);
      return answer(400, { error: "action" });
    } catch (e) {
      console.error(e.message); // Workers & Pages → this Worker → Logs
      return answer(502, { error: "mail" });
    }
  },
  // For tools/newsletter/build.mjs and the tests; Cloudflare ignores it.
  kit: { SENDER, LANGS, brevo, findLists, letterHTML, letterText, confirmLetter, welcomeLetter }
};
