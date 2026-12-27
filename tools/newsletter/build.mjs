// Makes the newsletter's letters (letters.mjs) in every language.
//
//   node tools/newsletter/build.mjs <folder>            every letter as HTML, to look at
//   BREVO_API_KEY=… node tools/newsletter/build.mjs --draft <letter>
//       puts one letter into Brevo as draft campaigns, one per language. It never
//       sends anything: check the drafts in Brevo and press Send there. Languages
//       without subscribers are skipped; run it again and only the missing ones are made.
//
// From a phone: GitHub → Actions → "Newsletter drafts" → Run workflow.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LETTERS } from "./letters.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");

// The layout is the Worker's own, so that every letter looks the same.
const worker = fs.readFileSync(path.join(ROOT, "cloudflare/newsletter-worker.js"), "utf8");
const { kit } = (await import("data:text/javascript;base64," + Buffer.from(worker).toString("base64"))).default;

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/stories.js"), "utf8"), sandbox);
const STORIES = sandbox.window.JOJO_STORIES;

const AD = { ru: "Реклама", en: "Advertisement", he: "פרסומת", uk: "Реклама" };

/* The page in Brevo that opens from "Unsubscribe", by language (Settings → Campaigns →
   Unsubscribe pages). Empty: Brevo's standard page. */
const LEAVE_PAGES = { ru: "", en: "", he: "", uk: "" };

function letter(name, lang) {
  const source = LETTERS[name], own = source[lang];
  const blocks = own.blocks.map((b) => {
    if (b.story) {
      const story = STORIES.find((s) => s.slug === b.story);
      if (!story) throw new Error(name + ": no story " + b.story);
      return { card: { title: story[lang].title, by: story[lang].author, text: story[lang].text,
        href: "/story-" + story.slug + (lang === "ru" ? "" : "-" + lang) + ".html", image: "/images/covers/story-" + story.id + ".png" } };
    }
    return b.href ? { ...b, href: b.href.replace("{lang}", lang) } : b;
  });
  return { lang, subject: (source.ad ? AD[lang] + ": " : "") + own.subject, preview: own.preview, banner: source.banner, blocks, leave: "{{ unsubscribe }}" };
}

const langsOf = (name) => kit.LANGS.filter((lang) => LETTERS[name][lang]);
const unfilled = (l) => JSON.stringify([l.subject, l.preview, l.blocks]).match(/\[\[.*?\]\]/g) || [];

export async function drafts(name) {
  if (!LETTERS[name]) throw new Error("No letter \"" + name + "\". There are: " + Object.keys(LETTERS).join(", "));
  const key = process.env.BREVO_API_KEY;
  if (!key) throw new Error("BREVO_API_KEY is empty: add it in GitHub → Settings → Secrets and variables → Actions");
  const letters = langsOf(name).map((lang) => letter(name, lang));
  for (const l of letters) {
    const gaps = unfilled(l);
    if (gaps.length) throw new Error("Letter \"" + name + "\" (" + l.lang + ") still has blanks: " + gaps.join(" "));
  }
  const lists = await kit.findLists(key);
  const old = (await kit.brevo(key, "GET", "/emailCampaigns?limit=100&excludeHtmlContent=true")).campaigns || [];
  for (const l of letters) {
    const title = "JoJo ING " + name + " · " + l.lang.toUpperCase(), page = LEAVE_PAGES[l.lang];
    // Run again (a language was skipped, a run failed): no second copy that could be sent twice.
    const twin = old.find((c) => c.name === title);
    if (twin) { console.log(l.lang.toUpperCase() + ": already in Brevo, campaign " + twin.id + " (" + twin.status + ")"); continue; }
    try {
      const made = await kit.brevo(key, "POST", "/emailCampaigns", {
        name: title, subject: l.subject, sender: kit.SENDER, replyTo: kit.SENDER.email,
        htmlContent: kit.letterHTML(l), recipients: { listIds: [lists[l.lang]] },
        ...(page ? { unsubscriptionPageId: page } : {})
      });
      console.log(l.lang.toUpperCase() + ": draft made, campaign " + made.id + ", “" + l.subject + "”");
    } catch (e) {
      // Brevo makes no campaign for an empty list.
      if (!/no contacts associated/i.test(e.message)) throw e;
      console.log(l.lang.toUpperCase() + ": skipped, no subscribers in this language yet");
    }
  }
  console.log("Nothing has been sent. Open Brevo → Campaigns, look at each draft and send it.");
}

/* Every letter as a file, the Worker's own two included; returns the list for the tests. */
export function build(folder) {
  fs.mkdirSync(folder, { recursive: true });
  const out = [];
  const put = (name, title, l) => {
    const file = name + "-" + l.lang + ".html";
    fs.writeFileSync(path.join(folder, file), kit.letterHTML(l));
    out.push({ name, title, file, letter: l });
  };
  for (const lang of kit.LANGS) put("confirm", "Подтверждение подписки", kit.confirmLetter(lang, "/newsletter.html?lang=" + lang + "&confirm=example"));
  for (const lang of kit.LANGS) put("welcome", "Приветствие", kit.welcomeLetter(lang, "https://jojoing.com/newsletter.html?lang=" + lang + "&leave=example"));
  for (const name of Object.keys(LETTERS)) for (const lang of langsOf(name)) put(name, LETTERS[name].title, letter(name, lang));
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [first, second] = process.argv.slice(2);
  try {
    if (first === "--draft") await drafts(second);
    else if (first) console.log(build(first).length + " letters in " + first);
    else throw new Error("Usage: node tools/newsletter/build.mjs <folder> | --draft <letter>");
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
