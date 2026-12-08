/*
 * Sample stories. One entry per story, text in every site language.
 * Cards, search, sorting and the reading page are all built from this list.
 *   genre:   epic | fairy | dark | myth
 *   date:    publication date, YYYY-MM-DD
 *   minutes: reading time of the full story
 *   likes:   sample popularity, used by the "popular" sort
 *   body:    the opening paragraphs shown on the reading page
 */
window.JOJO_STORIES = [
  {
    id: 1, genre: "epic", date: "2026-11-30", minutes: 12, likes: 214,
    ru: {
      title: "Корона из пепла",
      author: "Алина В.",
      text: "Последняя наследница сгоревшего королевства ищет союзников среди тех, кто когда-то предал её род.",
      body: [
        "Над Арвенским трактом ещё дымились развалины сторожевых башен, когда Эйра сняла с пояса последнюю вещь, оставшуюся от отца, — железный перстень с трещиной поперёк печати. Королевства больше не было. Был перстень, старый конь и список имён, которые мать велела забыть.",
        "Первым в списке стоял барон Тесс. Двадцать лет назад он открыл врагу северные ворота и получил за это земли у реки. Теперь его замок стоял у брода, белый и самодовольный, и в окнах горел свет. Эйра долго смотрела на этот свет, прежде чем постучать.",
        "— Ты знаешь, кто я, — сказала она, когда старик вышел на крыльцо. Это был не вопрос. Барон долго молчал, а потом опустился на колено прямо в грязь. — Знаю, — ответил он. — И знаю, зачем ты пришла. Только сначала выслушай, почему я открыл ворота."
      ]
    },
    en: {
      title: "A Crown of Ashes",
      author: "Alina V.",
      text: "The last heir of a burned kingdom seeks allies among those who once betrayed her family.",
      body: [
        "Smoke still rose from the ruined watchtowers along the Arven road when Eira took the last thing her father had left her from her belt: an iron ring with a crack across the seal. The kingdom was gone. There was the ring, an old horse, and a list of names her mother had told her to forget.",
        "First on the list was Baron Tess. Twenty years ago he had opened the northern gate to the enemy and been given land by the river for it. Now his castle stood by the ford, white and smug, with light in every window. Eira watched that light for a long time before she knocked.",
        "“You know who I am,” she said when the old man came out onto the steps. It was not a question. The baron was silent for a long while, then knelt in the mud. “I know,” he said. “And I know why you've come. But first, hear why I opened the gate.”"
      ]
    },
    he: {
      title: "כתר של אפר",
      author: "אלינה ו.",
      text: "היורשת האחרונה של ממלכה שעלתה באש מחפשת בעלי ברית בין אלה שבגדו פעם במשפחתה.",
      body: [
        "מגדלי השמירה ההרוסים לאורך דרך ארוון עוד העלו עשן כשאיירה הסירה מחגורתה את הדבר האחרון שנשאר לה מאביה: טבעת ברזל עם סדק לרוחב החותם. הממלכה כבר לא הייתה. היו הטבעת, סוס זקן ורשימת שמות שאמה ציוותה עליה לשכוח.",
        "הראשון ברשימה היה הברון טס. לפני עשרים שנה הוא פתח לאויב את השער הצפוני וקיבל על כך אדמות ליד הנהר. עכשיו עמדה הטירה שלו ליד המעבר, לבנה ושבעת רצון, ובחלונות דלק אור. איירה הביטה באור הזה זמן רב לפני שדפקה בדלת.",
        "“אתה יודע מי אני,” אמרה כשהזקן יצא אל המדרגות. זו לא הייתה שאלה. הברון שתק זמן רב, ואז כרע על ברכו בבוץ. “אני יודע,” ענה. “ואני יודע למה באת. אבל קודם שמעי למה פתחתי את השער.”"
      ]
    }
  },
  {
    id: 2, genre: "fairy", date: "2026-12-04", minutes: 5, likes: 341,
    ru: {
      title: "Лис, который считал звёзды",
      author: "Марк Т.",
      text: "Сказка о лисе, который пообещал луне пересчитать все звёзды до рассвета.",
      body: [
        "Однажды лис поспорил с луной. Луна сказала, что звёзд на небе больше, чем слов во всех книгах мира, а лис рассмеялся и пообещал пересчитать их до рассвета.",
        "Он забрался на самый высокий холм, сел, обвил лапы хвостом и начал: одна над старой мельницей, две над рекой, три в ковше Большой Медведицы. К полуночи он дошёл до тысячи и сбился, потому что одна звезда упала прямо в пруд.",
        "Лис спустился к воде. Звезда лежала на дне, тёплая и совсем маленькая, и тихо светилась сквозь ряску. — Если я тебя достану, — спросил лис, — тебя считать или нет? — Считай, — ответила звезда. — Меня ещё никто не считал."
      ]
    },
    en: {
      title: "The Fox Who Counted Stars",
      author: "Mark T.",
      text: "A tale of a fox who promised the moon to count every star before dawn.",
      body: [
        "Once a fox made a bet with the moon. The moon said there were more stars in the sky than words in all the world's books, and the fox laughed and promised to count every one of them before dawn.",
        "He climbed the highest hill, sat down, wrapped his tail around his paws and began: one above the old mill, two above the river, three in the Plough. By midnight he had reached a thousand and lost count, because one star fell straight into the pond.",
        "The fox went down to the water. The star lay on the bottom, warm and very small, glowing softly through the duckweed. “If I fish you out,” the fox asked, “do I count you or not?” “Count me,” said the star. “No one has ever counted me before.”"
      ]
    },
    he: {
      title: "השועל שספר כוכבים",
      author: "מרק ט.",
      text: "מעשייה על שועל שהבטיח לירח לספור את כל הכוכבים לפני עלות השחר.",
      body: [
        "פעם אחת התערב שועל עם הירח. הירח אמר שיש בשמיים יותר כוכבים ממילים בכל ספרי העולם, והשועל צחק והבטיח לספור את כולם לפני עלות השחר.",
        "הוא טיפס על הגבעה הגבוהה ביותר, התיישב, כרך את זנבו סביב כפותיו והתחיל: אחד מעל הטחנה הישנה, שניים מעל הנהר, שלושה בעגלה הגדולה. עד חצות הגיע לאלף והתבלבל, כי כוכב אחד נפל היישר לבריכה.",
        "השועל ירד אל המים. הכוכב שכב בקרקעית, חמים וקטן מאוד, וזהר בשקט מבעד לירוקת. “אם אוציא אותך,” שאל השועל, “לספור אותך או לא?” “תספור,” ענה הכוכב. “אף אחד עוד לא ספר אותי.”"
      ]
    }
  },
  {
    id: 3, genre: "dark", date: "2026-11-21", minutes: 18, likes: 187,
    ru: {
      title: "Колокола Сумеречного ущелья",
      author: "Ирина Л.",
      text: "Каждую ночь в деревне звонят колокола, хотя звонаря похоронили сто лет назад.",
      body: [
        "В Сумеречном ущелье колокола звонят ровно в полночь. Все в деревне знают звонаря по имени — Ансельм — и все знают, где его могила: третья слева у часовни, под кривой рябиной. Её не трогали сто лет.",
        "Я приехала сюда составлять опись церковного имущества и не верила ни одному слову. В первую ночь я поднялась на колокольню с фонарём. Верёвки висели неподвижно, на ступенях лежала пыль без единого следа. Ровно в полночь колокол над моей головой качнулся.",
        "Утром трактирщица поставила передо мной кашу и сказала, не поднимая глаз: — Он звонит не для нас. Он звонит тем, кто ещё идёт по ущелью. Я спросила, кто же ходит по ущелью ночью. Она посмотрела на меня так, будто я спросила, какого цвета снег."
      ]
    },
    en: {
      title: "The Bells of Twilight Gorge",
      author: "Irina L.",
      text: "Every night the village bells ring, though the bell-ringer was buried a hundred years ago.",
      body: [
        "In Twilight Gorge the bells ring at midnight exactly. Everyone in the village knows the bell-ringer's name, Anselm, and everyone knows where his grave is: third on the left by the chapel, under the crooked rowan. No one has touched it in a hundred years.",
        "I came here to inventory the church property and didn't believe a word of it. On the first night I climbed the bell tower with a lantern. The ropes hung still; the dust on the steps showed not a single footprint. At midnight exactly, the bell above my head began to swing.",
        "In the morning the innkeeper set a bowl of porridge in front of me and said, without looking up: “He doesn't ring for us. He rings for the ones still walking through the gorge.” I asked who would walk the gorge at night. She looked at me as if I'd asked what colour snow is."
      ]
    },
    he: {
      title: "הפעמונים של ערוץ הדמדומים",
      author: "אירינה ל.",
      text: "בכל לילה מצלצלים הפעמונים בכפר, אף שהפעמונאי נקבר לפני מאה שנה.",
      body: [
        "בערוץ הדמדומים מצלצלים הפעמונים בחצות בדיוק. כל הכפר יודע את שמו של הפעמונאי, אנסלם, וכולם יודעים איפה קברו: השלישי משמאל ליד הקפלה, מתחת לחוזרר העקום. איש לא נגע בו מאה שנה.",
        "באתי לכאן כדי לערוך רשימת מצאי של רכוש הכנסייה, ולא האמנתי למילה. בלילה הראשון עליתי למגדל הפעמונים עם פנס. החבלים היו תלויים בלי תנועה, ובאבק שעל המדרגות לא נראתה אף טביעת רגל. בחצות בדיוק התנדנד הפעמון מעל ראשי.",
        "בבוקר הניחה בעלת הפונדק מולי קערת דייסה ואמרה בלי להרים עיניים: “הוא לא מצלצל בשבילנו. הוא מצלצל לאלה שעוד הולכים בערוץ.” שאלתי מי הולך בערוץ בלילה. היא הביטה בי כאילו שאלתי מה צבעו של השלג."
      ]
    }
  },
  {
    id: 4, genre: "myth", date: "2026-11-14", minutes: 8, likes: 156,
    ru: {
      title: "Песнь северного ветра",
      author: "Давид К.",
      text: "Старый миф о ветре, который влюбился в смертную ткачиху и разучился дуть.",
      body: [
        "Говорят, в те времена у северного ветра не было имени, и он дул как хотел: срывал крыши, гнал корабли на скалы, пел в печных трубах так, что дети не могли уснуть.",
        "Однажды он пролетал над деревней ткачей и увидел девушку у станка. Она ткала полотно цвета зимнего неба, и нить в её руках не рвалась, даже когда ветер дул прямо в окно. Ветер стих, чтобы посмотреть ближе, — и забыл, как снова подняться.",
        "Всю зиму на севере стояла тишина. Корабли не могли выйти в море, мельницы замерли, птицы не знали, куда лететь. Тогда старейшины пришли к ткачихе и попросили её отпустить ветер. — Я его не держу, — ответила она. — Но я спрошу, как его зовут."
      ]
    },
    en: {
      title: "Song of the North Wind",
      author: "David K.",
      text: "An old myth about the wind that fell in love with a mortal weaver and forgot how to blow.",
      body: [
        "They say that in those days the north wind had no name, and it blew however it pleased: it tore off roofs, drove ships onto the rocks and sang in the chimneys until the children could not sleep.",
        "One day it flew over a village of weavers and saw a girl at her loom. She was weaving cloth the colour of a winter sky, and the thread in her hands never broke, even when the wind blew straight through the window. The wind fell still to look closer, and forgot how to rise again.",
        "All winter the north lay silent. Ships could not put to sea, mills stood idle, birds did not know which way to fly. So the elders came to the weaver and asked her to let the wind go. “I'm not holding it,” she said. “But I will ask it its name.”"
      ]
    },
    he: {
      title: "שירת רוח הצפון",
      author: "דוד ק.",
      text: "מיתוס עתיק על הרוח שהתאהבה באורגת בת תמותה ושכחה איך לנשוב.",
      body: [
        "אומרים שבימים ההם לא היה לרוח הצפון שם, והיא נשבה כרצונה: תלשה גגות, הטיחה ספינות בסלעים ושרה בארובות עד שהילדים לא יכלו להירדם.",
        "יום אחד עפה מעל כפר של אורגים וראתה נערה ליד הנול. היא ארגה בד בצבע שמי החורף, והחוט בידיה לא נקרע, גם כשהרוח נשבה ישר לתוך החלון. הרוח נרגעה כדי להביט מקרוב, ושכחה איך מתרוממים שוב.",
        "כל החורף שררה בצפון דממה. הספינות לא יכלו לצאת לים, הטחנות עמדו, והציפורים לא ידעו לאן לעוף. אז באו זקני הכפר אל האורגת וביקשו שתשחרר את הרוח. “אני לא מחזיקה אותה,” ענתה. “אבל אשאל אותה מה שמה.”"
      ]
    }
  },
  {
    id: 5, genre: "epic", date: "2026-12-01", minutes: 15, likes: 268,
    ru: {
      title: "Последний картограф",
      author: "Сергей М.",
      text: "Карты мира исчезают одна за другой, и только старый картограф помнит, где проходили границы.",
      body: [
        "Первой исчезла карта Южных островов. Утром она висела в Большом зале Гильдии, а к полудню на пергаменте осталось только море, ровное и пустое, без единого берега.",
        "Через месяц пропали горные перевалы, потом река Ольд и все города вдоль неё. Корабли выходили из гаваней и возвращались, не найдя ни одного порта. Люди перестали понимать, куда ведут дороги.",
        "Мастер Ориэль был последним, кто помнил старые границы на память. Ему было девяносто два года, у него дрожали руки, и он не видел левым глазом. Когда к нему пришли из Гильдии, он уже сидел над чистым листом. — Принесите чернила, — сказал он. — И пусть кто-нибудь молодой держит лампу."
      ]
    },
    en: {
      title: "The Last Cartographer",
      author: "Sergei M.",
      text: "The world's maps are vanishing one by one, and only an old cartographer remembers where the borders were.",
      body: [
        "The map of the Southern Isles went first. In the morning it hung in the Guild's Great Hall; by noon the parchment showed only sea, flat and empty, without a single shore.",
        "A month later the mountain passes were gone, then the river Old and every town along it. Ships left harbour and came back without finding a port. People no longer understood where the roads led.",
        "Master Oriel was the last who knew the old borders by heart. He was ninety-two, his hands shook, and he was blind in his left eye. When the Guild came to him, he was already sitting over a blank sheet. “Bring ink,” he said. “And let someone young hold the lamp.”"
      ]
    },
    he: {
      title: "הקרטוגרף האחרון",
      author: "סרגיי מ.",
      text: "מפות העולם נעלמות אחת אחרי השנייה, ורק קרטוגרף זקן זוכר היכן עברו הגבולות.",
      body: [
        "המפה הראשונה שנעלמה הייתה מפת האיים הדרומיים. בבוקר היא עוד הייתה תלויה באולם הגדול של הגילדה, ועד הצהריים נשאר על הקלף רק ים, חלק וריק, בלי חוף אחד.",
        "כעבור חודש נעלמו מעברי ההרים, ואחריהם הנהר אולד וכל הערים שלאורכו. ספינות יצאו מהנמלים וחזרו בלי למצוא אף נמל. אנשים הפסיקו להבין לאן מובילות הדרכים.",
        "המאסטר אוריאל היה האחרון שזכר את הגבולות הישנים בעל פה. הוא היה בן תשעים ושתיים, ידיו רעדו, ובעינו השמאלית לא ראה. כשבאו אליו מהגילדה, הוא כבר ישב מול דף ריק. “הביאו דיו,” אמר. “ושמישהו צעיר יחזיק את המנורה.”"
      ]
    }
  },
  {
    id: 6, genre: "fairy", date: "2026-11-26", minutes: 6, likes: 199,
    ru: {
      title: "Чайник госпожи Тильды",
      author: "Ноа Б.",
      text: "Волшебный чайник исполняет желания — но только если гость за чаем скажет правду.",
      body: [
        "На углу Медной улицы стоит чайная, где всегда горит свет. Хозяйка, госпожа Тильда, наливает гостям чай из пузатого медного чайника и никогда не берёт денег. Она берёт правду.",
        "— Чайник исполнит одно желание, — объясняет она каждому новому гостю. — Но сначала ответьте на его вопрос. Честно. Он слышит, когда врут. Большинство смеются. Потом чайник начинает свистеть, и на боку проступают слова.",
        "В тот вечер пришёл мальчик в куртке не по размеру. Он хотел, чтобы отец вернулся домой. Чайник засвистел и спросил: «Почему ты на самом деле пришёл?» Мальчик долго смотрел в чашку, а потом сказал, что просто не хотел сидеть дома один."
      ]
    },
    en: {
      title: "Madam Tilda's Teapot",
      author: "Noa B.",
      text: "A magic teapot grants wishes — but only if the guest tells the truth over tea.",
      body: [
        "On the corner of Copper Street there is a tea house where the light is always on. Its owner, Madam Tilda, pours tea for her guests from a pot-bellied copper teapot and never takes money. She takes the truth.",
        "“The teapot will grant one wish,” she explains to every new guest. “But first, answer its question. Honestly. It can hear a lie.” Most people laugh. Then the teapot begins to whistle, and words rise on its side.",
        "That evening a boy came in, wearing a jacket too big for him. He wanted his father to come home. The teapot whistled and asked: “Why did you really come?” The boy stared into his cup for a long time, then said he just hadn't wanted to sit at home alone."
      ]
    },
    he: {
      title: "הקומקום של גברת טילדה",
      author: "נועה ב.",
      text: "קומקום קסום מגשים משאלות — אבל רק אם האורח אומר את האמת ליד התה.",
      body: [
        "בפינת רחוב הנחושת יש בית תה שהאור בו תמיד דולק. בעלת המקום, גברת טילדה, מוזגת לאורחים תה מקומקום נחושת כרסתני ולעולם לא לוקחת כסף. היא לוקחת אמת.",
        "“הקומקום יגשים משאלה אחת,” היא מסבירה לכל אורח חדש. “אבל קודם ענו על השאלה שלו. בכנות. הוא שומע כשמשקרים.” רוב האנשים צוחקים. ואז הקומקום מתחיל לשרוק, ועל דופנו מופיעות מילים.",
        "באותו ערב נכנס ילד במעיל גדול עליו. הוא רצה שאבא שלו יחזור הביתה. הקומקום שרק ושאל: “למה באמת באת?” הילד הביט בספל זמן רב, ואז אמר שהוא פשוט לא רצה לשבת בבית לבד."
      ]
    }
  }
];
