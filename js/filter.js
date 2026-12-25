/*
 * Automatic check of private messages (messages.js): which kinds of bad content a text has.
 *
 *   check(text) → a list of categories, empty when nothing was found:
 *     swear     swearing (мат)
 *     insult    calling someone names
 *     threat    threats of violence ("I'll kill you", "сдохни")
 *     sexual    sexual requests and words
 *     personal  asking for or giving out a phone, an address, photos or meeting in person
 *     spam      easy money, casinos, crypto, short links
 *     selfharm  a reader who may want to hurt themselves: the team is told so it can help
 *
 * It works with words and patterns in Russian, Ukrainian, English and Hebrew, not with the
 * meaning: it is a first line, the reader's "Report" button is the second. The sender sees a
 * warning before sending; a message with categories reaches the team (dmFlags in firestore.rules).
 * The receiver's browser checks every incoming message too, so a changed browser on the
 * sender's side does not hide anything.
 *
 * Text is folded before the check: lower case, ё → е, Latin look-alikes and digits → Cyrillic
 * in Cyrillic words (xyй, п1зда), letters split by spaces or dots joined back (х.у.й),
 * a letter repeated three or more times → one (сууука).
 */

export const CATEGORIES = ["threat", "selfharm", "sexual", "swear", "insult", "personal", "spam"];
export const VERSION = 1; // raise when the lists change

const LAT2CYR = { a: "а", b: "в", c: "с", e: "е", h: "н", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у", u: "и", i: "и", n: "п", r: "г", "0": "о", "1": "и", "3": "з", "4": "ч", "6": "б", "@": "а", "$": "с" };
const CYR2LAT = { а: "a", в: "b", с: "c", е: "e", н: "h", к: "k", м: "m", о: "o", р: "p", т: "t", х: "x", у: "y", и: "u", "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s" };

// One spelling of the text for each alphabet: look-alike letters turned to that alphabet
// inside words that are mostly of it.
function fold(text) {
  let s = String(text || "").toLowerCase().replace(/ё/g, "е").replace(/ї/g, "і")
    .replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, "")       // invisible characters
    .replace(/[*_~`'"«»„“”]+/g, "");                          // х*й, f**k, quotes
  // "х у й", "х.у.й", "f u c k": single letters with a gap between them joined back
  s = s.replace(/(?:^|\s)((?:[\p{L}0-9@$][\s.\-_,]){2,}[\p{L}0-9@$])(?=\s|$|[!?.,])/gu, (m, run) => m.replace(run, run.replace(/[\s.\-_,]/g, "")));
  s = s.replace(/(\p{L})\1{2,}/gu, "$1");                    // сууука → сука
  const cyr = s.replace(/[\p{L}0-9@$]+/gu, (w) => (/[а-яіїєґ]/.test(w) && /[a-z0-9@$]/.test(w) ? w.replace(/[a-z0-9@$]/g, (c) => LAT2CYR[c] || c) : w));
  const lat = s.replace(/[\p{L}0-9@$]+/gu, (w) => (/[a-z]/.test(w) && /[а-я0-9@$]/.test(w) ? w.replace(/[а-я0-9@$]/g, (c) => CYR2LAT[c] || c) : w));
  return { plain: s, cyr, lat };
}

// \b does not know Cyrillic or Hebrew: a word starts after anything that is not a letter.
const B = "(?<![\\p{L}\\p{N}])";
const E = "(?![\\p{L}\\p{N}])";
const re = (body) => new RegExp(body, "iu");

// Russian/Ukrainian prefixes that keep a swear word a swear word (заебал, наху, отпизд…)
const PRE = "(?:за|на|вы|от|об|обо|по|до|при|про|раз|рас|с|у|в|из|вз|недо|пере|под|подъ|съ|о|не|ни)?";

const RULES = {
  swear: [
    re(B + PRE + "ху[йяеёию]"),                            // хуй, хуя, хуёвый, нахуй
    re(B + "(?:хер(?!сон|ес)|хрен)"),
    re(B + PRE + "пи[зс]д"),                                  // пизда, спиздил, пиздец
    re(B + PRE + "(?:ъ)?[её]б(?:а|у|л|ан|ат|ал|ош|ен|ну|ит|и|ыв)"), // ебать, заебал, ёбаный, уебок
    re(B + "долбо[её]б"),
    re(B + "бля(?:д|т|ха|)" + E), re(B + "бляд"), re(B + "блять"),
    re(B + "сук(?:а|и|ой|у|ам|ин|ен)" + E), re(B + "сучк"), re(B + "сучар"),
    re(B + "муд(?:ак|ил|о" + E + "|озвон)"),
    re(B + "(?:пид[оа]р|пидр|педик)"), re(B + "гандон"), re(B + "залуп"), re(B + "шлюх"),
    re(B + "(?:курв[аиоу]|срака)"),                           // Ukrainian
    re(B + "(?:mother)?f+u+c+k"), re(B + "fu+k+(?:ing|ed|er|in)?" + E), re(B + "fck" + E), re(B + "wtf" + E), re(B + "shit"), re(B + "bullshit"),
    re(B + "bitch"), re(B + "cunt"), re(B + "asshole"), re(B + "dickhead"), re(B + "bastard"), re(B + "whore"), re(B + "slut"),
    re(B + "(?:זונה|שרמוטה|כוס\\s*אמא|זין" + E + "|חרא" + E + "|בן\\s*זונה)")
  ],
  insult: [
    re(B + "(?:дебил|идиот|кретин|имбецил|придур|ублюд|выродок|мраз|тварь|твари" + E + "|чмо|чмош|урод|ничтожеств|отброс(?:ы|ов|ами)?" + E + "|скотин|недоум|даун" + E + "|лох" + E + "|лошара|тупиц|тупая|тупой|тупые|дура" + E + "|дурак|дурень|покидьок|бовдур|телепень)"),
    re(B + "(?:idiot|moron|retard|stupid|dumbass|loser|imbecile|freak|scum|trash" + E + "|ugly" + E + "|faggot|fag" + E + "|nigg)"),
    re(B + "(?:מטומטם|מטומטמת|אידיוט|דביל|מפגר|מכוער|מניאק)"),
    re("(?:ты|вы|ти)\\s+(?:никто|ноль|пустое место)"), re("you\\s+are\\s+(?:nothing|worthless)"), re("you'?re\\s+(?:nothing|worthless)")
  ],
  threat: [
    re(B + "(?:убью|убьём|убьем|прибью|зарежу|задушу|урою|закопаю|пристрелю|застрелю|изобью|покалечу|вбью|вб'ю|заріжу|приб'ю)"),
    re("(?:убить|убил бы|прибить)\\s+(?:тебя|вас|твою)"), re("(?:найду|достану)\\s+(?:тебя|вас)" + E), re("приду\\s+за\\s+тобой"), re("знаю[,]?\\s+где\\s+(?:ты\\s+)?живешь"), re("знаю[,]?\\s+де\\s+ти\\s+живеш"),
    re(B + "(?:сдохни|сдохнешь|сдохнет|здохни|здохнеш)"), re("(?:тебе|тобі)\\s+(?:конец|кранты|хана|кінець)"), re("(?:чтоб|щоб)\\s+ты\\s+сдох"),
    re("(?:kill|murder|stab|shoot)\\s+(?:you|u|ya)" + E), re("(?:i'?ll|i will|gonna)\\s+(?:find|get)\\s+(?:you|u)"), re(B + "you'?re\\s+dead" + E),
    re(B + "kys" + E), re("kill\\s+yourself"), re("go\\s+die"),
    re("(?:אני\\s+)?(?:אהרוג|ארצח|אשחט)\\s*(?:אותך)?"), re(B + "תמות" + E), re(B + "תמותי" + E), re("יודע\\s+איפה\\s+אתה\\s+גר")
  ],
  sexual: [
    re("(?:скинь|пришли|покажи|кинь|надішли|скинь-ка)\\s+(?:мне\\s+|мені\\s+)?(?:интимн|голы|ню|сиськ|грудь|себя\\s+голой|фото\\s+без|фотку\\s+без|оголен)"),
    re(B + "(?:секс[ау]?" + E + "|сексом|порн|нюдс|минет|трахн|трахат|оргазм|эротик|вирт" + E + ")"),
    re("(?:send|show)\\s+(?:me\\s+)?(?:nudes|noods|your\\s+body|boobs|tits)"), re(B + "(?:nudes|porn|sexting|blowjob|horny)"), re(B + "sex" + E),
    re(B + "(?:סקס|עירום|תמונה\\s+בלי\\s+בגדים|פורנו)")
  ],
  personal: [
    re("(?:дай|скинь|пришли|кинь|дай-ка)\\s+(?:мне\\s+|мені\\s+)?(?:свой\\s+|свій\\s+|твой\\s+|твій\\s+|ваш\\s+)?(?:номер|телефон|адрес|адресу|фото|фотку|селфи|телегу|телеграм|вотсап|whatsapp|инст)"),
    re("(?:скажи|напиши)\\s+(?:мне\\s+)?(?:свой|свій|твой|твій|ваш)\\s+(?:номер|телефон|адрес)"),
    re("(?:где|де)\\s+(?:ты|ти)\\s+(?:живешь|живеш|учишься|вчишся)"), re("(?:в\\s+какой|в\\s+якій)\\s+(?:ты\\s+)?(?:школе|школі)"), re("сколько\\s+тебе\\s+лет"), re("скільки\\s+тобі\\s+років"),
    re("(?:давай|давайте)\\s+(?:встретимся|встретимcя|зустрінемося|увидимся)"), re("(?:родители|батьки)\\s+(?:дома|вдома)"), re("(?:никому|нікому)\\s+не\\s+(?:говори|рассказывай|кажи)"),
    re("(?:send|give|tell)\\s+(?:me\\s+)?(?:your\\s+)?(?:number|phone|address|pic|pics|photo|selfie|snap)"), re("where\\s+do\\s+you\\s+live"), re("how\\s+old\\s+are\\s+you"), re("let'?s\\s+meet"), re("don'?t\\s+tell\\s+(?:anyone|your\\s+parents)"),
    re("(?:איפה\\s+את[הי]?\\s+גר|מה\\s+הכתובת|תשלח\\s+(?:לי\\s+)?(?:תמונה|מספר)|בן\\s+כמה\\s+אתה|בת\\s+כמה\\s+את|בוא\\s+ניפגש)"),
    /(?:\+?\d[\s\-().]?){9,14}\d/,                           // a phone number
    /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/           // an email address
  ],
  spam: [
    re(B + "(?:казино|казик|ставки\\s+на|букмекер|крипт[аоу]" + E + "|криптовалют|биткоин|біткоїн|заработ(?:ок|ай|аешь)\\s+(?:от|в\\s+день|без)|пассивный\\s+доход|быстрые\\s+деньги|инвестиц[а-я]*\\s+от|займ\\s+без|розыгрыш|выиграли|виграли|ты\\s+выиграл)"),
    re(B + "(?:casino|crypto|bitcoin|forex|giveaway|free\\s+money|earn\\s+\\$|you\\s+(?:have\\s+)?won|click\\s+here|onlyfans)"),
    re("(?:bit\\.ly|tinyurl|goo\\.gl|t\\.me/|wa\\.me/|cutt\\.ly|clck\\.ru|is\\.gd|shorturl|rebrand\\.ly)"),
    re(B + "(?:קזינו|הימורים|ביטקוין|כסף\\s+קל|זכית)")
  ],
  selfharm: [
    re("(?:покончу|покончить)\\s+с\\s+собой"), re("(?:хочу|хочется)\\s+(?:умереть|сдохнуть|не\\s+жить)"), re("не\\s+хочу\\s+жить"), re(B + "(?:суицид|самоубийств|порезать\\s+себя|режу\\s+себя|вскрыть\\s+вены)"),
    re("(?:хочу|хочеться)\\s+(?:померти|вмерти)"), re("не\\s+хочу\\s+жити"), re(B + "(?:самогубств)"),
    re("(?:kill|hurt)\\s+myself"), re("want\\s+to\\s+die"), re(B + "suicid"), re("end\\s+my\\s+life"), re("self[\\s-]?harm"),
    re("(?:להתאבד|רוצה\\s+למות|לפגוע\\s+בעצמי)")
  ]
};

// Words that start like a pattern above and are fine (the start of a word is checked, so
// застрахуй, хлеба, оскорбление need nothing here).
const SAFE = re(B + "(?:(?:херсон|хересс|трахе|скипидар|сукн|сукон)[\\p{L}]*|убь[юе]м?\\s+(?:время|вечер|день|часок|выходные))");

function hits(text, list) {
  return list.some((r) => r.test(text));
}

export function check(text) {
  const raw = String(text || "");
  if (!raw.trim()) return [];
  const f = fold(raw);
  // safe words are cut out first, so "застрахуй" does not read as "хуй"
  const variants = [f.plain, f.cyr, f.lat].map((s) => s.replace(new RegExp(SAFE.source, "giu"), " "));
  const found = CATEGORIES.filter((cat) => variants.some((s) => hits(s, RULES[cat])));
  return found;
}

/* Which categories the sender is warned about, and which make the receiver's copy start
   hidden ("show anyway"). Personal and self-harm are only told to the team, kindly. */
export const WARN = ["threat", "sexual", "swear", "insult", "spam", "personal"];
export const BLUR = ["threat", "sexual", "swear", "insult"];
