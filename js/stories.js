/*
 * Classic stories in the public domain. One entry per story, text in every site language.
 * Cards, search, sorting and the reading page are all built from this list.
 *   id:      number; story.html#story-<id> opens it too. Never reuse an id: comments and likes are kept by it.
 *   slug:    its own page, story-<slug>.html (-en / -he / -uk for the other languages); built at deploy by tools/build-pages.mjs
 *   genre:   epic | fairy | dark | myth
 *   tags, warns: what it is about and what to warn the reader of, ids from TAGS and WARNS in js/main.js
 *   date:    date added to the site, YYYY-MM-DD
 *   minutes: reading time of the full story
 *   likes:   starting count until the real ones load
 *   source:  original author and year, translator, public-domain note
 * The full texts are in js/story-texts.js, which only the reading page (story.html) loads.
 */
window.JOJO_STORIES = [
  {
    "id": 101,
    "slug": "masque-of-the-red-death",
    "genre": "dark",
    "tags": ["mystery"],
    "warns": ["horror"],
    "date": "2026-12-09",
    "ru": {
      "title": "Маска Красной смерти",
      "author": "Эдгар Аллан По",
      "text": "Принц Просперо запирается от чумы в аббатстве и устраивает бал-маскарад. В полночь среди гостей появляется маска, которую никто не звал.",
      "source": "Эдгар Аллан По, «The Masque of the Red Death», 1842. Перевод К. Д. Бальмонта, 1901. Общественное достояние."
    },
    "en": {
      "title": "The Masque of the Red Death",
      "author": "Edgar Allan Poe",
      "text": "Prince Prospero shuts himself away from the plague and throws a masked ball. At midnight a guest arrives whom no one invited.",
      "source": "Edgar Allan Poe, 1842; text of the 1850 edition. Public domain."
    },
    "he": {
      "title": "מסכת המוות האדום",
      "author": "אדגר אלן פו",
      "text": "הנסיך פרוספרו מסתגר מפני המגפה במנזר ועורך נשף מסכות. בחצות מופיע בין האורחים מישהו שאיש לא הזמין.",
      "source": "אדגר אלן פו, 1842. תרגום לעברית: JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Маска Червоної смерті",
      "author": "Едгар Аллан По",
      "text": "Принц Просперо замикається від чуми в абатстві й влаштовує бал-маскарад. Опівночі серед гостей з’являється маска, якої ніхто не кликав.",
      "source": "Едгар Аллан По, «The Masque of the Red Death», 1842. Переклад українською: JoJo ING. Оригінал у суспільному надбанні."
    },
    "minutes": 11,
    "likes": 0
  },
  {
    "id": 102,
    "slug": "the-monkeys-paw",
    "genre": "dark",
    "tags": ["magic", "mystery"],
    "warns": ["horror", "death"],
    "date": "2026-12-08",
    "ru": {
      "title": "Обезьянья лапа",
      "author": "Уильям Уаймарк Джейкобс",
      "text": "Старый сержант привозит из Индии сушёную обезьянью лапу, которая исполняет три желания. Семья Уайтов загадывает всего двести фунтов.",
      "source": "У. У. Джейкобс, «The Monkey's Paw», 1902. Перевод на русский: JoJo ING. Оригинал в общественном достоянии."
    },
    "en": {
      "title": "The Monkey's Paw",
      "author": "W. W. Jacobs",
      "text": "An old sergeant brings home from India a dried monkey's paw that grants three wishes. The Whites wish for just two hundred pounds.",
      "source": "W. W. Jacobs, 1902, from “The Lady of the Barge”. Public domain."
    },
    "he": {
      "title": "כף הקוף",
      "author": "ו. ו. ג'ייקובס",
      "text": "רב־סמל זקן מביא מהודו כף קוף מיובשת שמגשימה שלוש משאלות. משפחת וייט מבקשת רק מאתיים לירות.",
      "source": "ו. ו. ג'ייקובס, 1902. תרגום לעברית: JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Мавпяча лапа",
      "author": "Вільям Ваймарк Джейкобс",
      "text": "Старий сержант привозить з Індії висушену мавпячу лапу, що виконує три бажання. Родина Вайтів загадує всього двісті фунтів.",
      "source": "В. В. Джейкобс, «The Monkey's Paw», 1902. Переклад українською: JoJo ING. Оригінал у суспільному надбанні."
    },
    "minutes": 18,
    "likes": 0
  },
  {
    "id": 103,
    "slug": "vasilisa-the-beautiful",
    "genre": "fairy",
    "tags": ["magic"],
    "date": "2026-12-07",
    "ru": {
      "title": "Василиса Прекрасная",
      "author": "Русская народная сказка",
      "text": "Мачеха посылает Василису за огнём к Бабе-яге. С собой у девочки только куколка, которую оставила ей мать.",
      "source": "Русская народная сказка из сборника А. Н. Афанасьева «Народные русские сказки» (1855–1863). Общественное достояние."
    },
    "en": {
      "title": "Vasilisa the Beautiful",
      "author": "Russian folk tale",
      "text": "Her stepmother sends Vasilisa to Baba Yaga for fire. All she has with her is the little doll her mother left her.",
      "source": "Russian folk tale from A. N. Afanasyev's collection (1855–1863). English translation: JoJo ING. The original is in the public domain."
    },
    "he": {
      "title": "וסיליסה היפה",
      "author": "אגדת עם רוסית",
      "text": "האם החורגת שולחת את וסיליסה להביא אש מבאבא יאגה. כל מה שיש לה הוא הבובה הקטנה שהשאירה לה אמה.",
      "source": "אגדת עם רוסית מאוסף של א. נ. אפנסייב (1855–1863). תרגום לעברית: JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Василиса Прекрасна",
      "author": "Російська народна казка",
      "text": "Мачуха посилає Василису по вогонь до Баби-яги. З собою в дівчинки лише лялечка, яку залишила їй мати.",
      "source": "Російська народна казка зі збірки О. М. Афанасьєва «Народні російські казки» (1855–1863). Переклад українською: JoJo ING. Оригінал у суспільному надбанні."
    },
    "minutes": 14,
    "likes": 0
  },
  {
    "id": 104,
    "slug": "the-shadow",
    "genre": "fairy",
    "tags": ["mystery", "wisdom"],
    "date": "2026-12-06",
    "ru": {
      "title": "Тень",
      "author": "Ганс Христиан Андерсен",
      "text": "Учёный в шутку отпускает свою тень заглянуть в загадочный дом напротив. Через много лет она возвращается к нему человеком.",
      "source": "Г. Х. Андерсен, «Skyggen», 1847. Перевод А. и П. Ганзен (с небольшой правкой). Общественное достояние."
    },
    "en": {
      "title": "The Shadow",
      "author": "Hans Christian Andersen",
      "text": "A scholar jokingly sends his shadow into the mysterious house across the street. Years later it comes back to him as a man.",
      "source": "Hans Christian Andersen, 1847. Translated by H. P. Paull (1872), lightly edited. Public domain."
    },
    "he": {
      "title": "הצל",
      "author": "הנס כריסטיאן אנדרסן",
      "text": "מלומד שולח בצחוק את הצל שלו להציץ בבית המסתורי ממול. אחרי שנים רבות הצל חוזר אליו כבן אדם.",
      "source": "הנס כריסטיאן אנדרסן, 1847. תרגום לעברית: JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Тінь",
      "author": "Ганс Крістіан Андерсен",
      "text": "Учений жартома відпускає свою тінь зазирнути до загадкового будинку навпроти. Через багато років вона повертається до нього людиною.",
      "source": "Г. К. Андерсен, «Skyggen», 1847. Переклад українською: JoJo ING. Оригінал у суспільному надбанні."
    },
    "minutes": 23,
    "likes": 0
  },
  {
    "id": 105,
    "slug": "orpheus-and-eurydice",
    "genre": "myth",
    "tags": ["gods", "road", "love"],
    "warns": ["violence", "death"],
    "date": "2026-12-05",
    "ru": {
      "title": "Орфей и Эвридика",
      "author": "Древнегреческий миф",
      "text": "Певец спускается в царство мёртвых за погибшей женой. Аид отпускает её с одним условием: не оглядываться до самого выхода.",
      "source": "Древнегреческий миф. Пересказ JoJo ING по «Метаморфозам» Овидия (книги X–XI). Источник в общественном достоянии."
    },
    "en": {
      "title": "Orpheus and Eurydice",
      "author": "Greek myth",
      "text": "A singer goes down into the land of the dead to bring back his wife. Hades lets her go on one condition: do not look back.",
      "source": "Greek myth, retold by JoJo ING after Ovid's Metamorphoses, books X–XI. The source is in the public domain."
    },
    "he": {
      "title": "אורפיאוס ואאורידיקה",
      "author": "מיתוס יווני",
      "text": "משורר יורד אל ממלכת המתים כדי להחזיר את אשתו. האדס משחרר אותה בתנאי אחד: לא להביט לאחור.",
      "source": "מיתוס יווני. עיבוד של JoJo ING על פי ה'מטמורפוזות' של אובידיוס (ספרים י–יא). המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Орфей і Еврідіка",
      "author": "Давньогрецький міф",
      "text": "Співець спускається до царства мертвих по загиблу дружину. Аїд відпускає її з однією умовою: не озиратися до самого виходу.",
      "source": "Давньогрецький міф. Переказ JoJo ING за «Метаморфозами» Овідія (книги X–XI). Джерело в суспільному надбанні."
    },
    "minutes": 4,
    "likes": 0
  },
  {
    "id": 106,
    "slug": "golem-of-prague",
    "genre": "myth",
    "tags": ["magic", "monsters"],
    "date": "2026-12-04",
    "ru": {
      "title": "Пражский голем",
      "author": "Еврейская легенда",
      "text": "Чтобы защитить общину от погромов, раввин Лёв лепит из речной глины великана и оживляет его тайным Именем.",
      "source": "Пражская еврейская легенда о Махарале (XVI век, записана в XIX веке). Пересказ JoJo ING. Легенда в общественном достоянии."
    },
    "en": {
      "title": "The Golem of Prague",
      "author": "Jewish legend",
      "text": "To shield his community from the mob, Rabbi Loew shapes a giant out of river clay and wakes him with a secret Name.",
      "source": "Jewish legend of the Maharal of Prague (16th century, written down in the 19th). Retold by JoJo ING. The legend is in the public domain."
    },
    "he": {
      "title": "הגולם מפראג",
      "author": "אגדה יהודית",
      "text": "כדי להגן על הקהילה מפני פורעים, המהר\"ל יוצר ענק מחומר הנהר ומחיה אותו בשם המפורש.",
      "source": "אגדה יהודית על המהר\"ל מפראג (המאה ה־16, נרשמה במאה ה־19). עיבוד של JoJo ING. האגדה בנחלת הכלל."
    },
    "uk": {
      "title": "Празький голем",
      "author": "Єврейська легенда",
      "text": "Щоб захистити громаду від погромів, рабин Лев ліпить із річкової глини велетня й оживляє його таємним Ім’ям.",
      "source": "Празька єврейська легенда про Магараля (XVI століття, записана в XIX столітті). Переказ JoJo ING. Легенда в суспільному надбанні."
    },
    "minutes": 4,
    "likes": 0
  },
  {
    "id": 107,
    "slug": "ilya-muromets",
    "genre": "epic",
    "tags": ["monsters", "heroes", "battle"],
    "date": "2026-12-03",
    "ru": {
      "title": "Илья Муромец и Соловей-разбойник",
      "author": "Русская былина",
      "text": "Илья едет в Киев прямоезжей дорогой, где тридцать лет никто не ездил: на семи дубах там сидит Соловей-разбойник, и от его свиста падают замертво.",
      "source": "Русская былина (записи XIX века). Пересказ JoJo ING. Былина в общественном достоянии."
    },
    "en": {
      "title": "Ilya Muromets and Nightingale the Robber",
      "author": "Russian bylina",
      "text": "Ilya rides to Kiev by the straight road no one has dared for thirty years: Nightingale the Robber sits there in seven oaks, and his whistle kills.",
      "source": "Russian epic song (bylina), recorded in the 19th century. Retold by JoJo ING. The bylina is in the public domain."
    },
    "he": {
      "title": "איליה מורומץ וזמיר השודד",
      "author": "בילינה רוסית",
      "text": "איליה רוכב לקייב בדרך הישרה שאיש לא העז ללכת בה שלושים שנה: על שבעה אלונים יושב שם זמיר השודד, ושריקתו הורגת.",
      "source": "שיר גבורה רוסי (בילינה), נרשם במאה ה־19. עיבוד של JoJo ING. הבילינה בנחלת הכלל."
    },
    "uk": {
      "title": "Ілля Муромець і Соловей-розбійник",
      "author": "Билина",
      "text": "Ілля їде до Києва прямою дорогою, якою тридцять років ніхто не їздив: на семи дубах там сидить Соловей-розбійник, і від його свисту падають замертво.",
      "source": "Билина київського циклу (записи XIX століття). Переказ JoJo ING. Билина в суспільному надбанні."
    },
    "minutes": 4,
    "likes": 0
  },
  {
    "id": 108,
    "slug": "sword-in-the-stone",
    "genre": "epic",
    "tags": ["magic", "heroes"],
    "date": "2026-12-02",
    "ru": {
      "title": "Меч в камне",
      "author": "Томас Мэлори",
      "text": "Королевство осталось без короля, а у церкви в Лондоне появился меч, вонзённый в наковальню. Вытащить его не может ни один лорд.",
      "source": "По книге Томаса Мэлори «Смерть Артура» (1485), книга I. Пересказ JoJo ING. Источник в общественном достоянии."
    },
    "en": {
      "title": "The Sword in the Stone",
      "author": "Sir Thomas Malory",
      "text": "The kingdom has no king, and outside a London church a sword appears, thrust into an anvil. No lord can pull it out.",
      "source": "After Sir Thomas Malory, Le Morte d'Arthur (1485), Book I. Retold by JoJo ING; the inscription is quoted from Malory. The source is in the public domain."
    },
    "he": {
      "title": "החרב שבאבן",
      "author": "תומס מלורי",
      "text": "הממלכה נשארה בלי מלך, וליד כנסייה בלונדון מופיעה חרב נעוצה בסדן. אף אציל לא מצליח לשלוף אותה.",
      "source": "על פי 'מות ארתור' של תומס מלורי (1485), ספר א'. עיבוד של JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Меч у камені",
      "author": "Томас Мелорі",
      "text": "Королівство лишилося без короля, а біля церкви в Лондоні з’явився меч, устромлений у ковадло. Витягти його не може жоден лорд.",
      "source": "За книгою Томаса Мелорі «Смерть Артура» (1485), книга I. Переказ JoJo ING. Джерело в суспільному надбанні."
    },
    "minutes": 5,
    "likes": 0
  },
  {
    "id": 109,
    "slug": "yuki-onna",
    "genre": "dark",
    "tags": ["ghosts", "love", "winter"],
    "date": "2026-12-27",
    "ru": {
      "title": "Снежная женщина",
      "author": "Лафкадио Хирн",
      "text": "Метель загнала двух дровосеков в хижину у реки. Ночью туда вошла женщина в белом и взяла с младшего одно обещание.",
      "source": "По рассказу Лафкадио Хирна «Yuki-Onna» из книги «Kwaidan» (1904). Пересказ JoJo ING. Источник в общественном достоянии."
    },
    "en": {
      "title": "The Woman of the Snow",
      "author": "Lafcadio Hearn",
      "text": "A snowstorm drives two woodcutters into a hut by the river. At night a woman in white comes in, and the younger one has to make her a promise.",
      "source": "After Lafcadio Hearn, “Yuki-Onna”, from Kwaidan (1904). Retold by JoJo ING. The source is in the public domain."
    },
    "he": {
      "title": "אשת השלג",
      "author": "לפקדיו הרן",
      "text": "סופת שלג מביאה שני חוטבי עצים לבקתה שליד הנהר. בלילה נכנסת אישה בלבן ומזהירה את הצעיר לשמור סוד.",
      "source": "על פי 'Yuki-Onna' של לפקדיו הרן, מתוך הספר 'Kwaidan' (1904). עיבוד של JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Снігова жінка",
      "author": "Лафкадіо Гірн",
      "text": "Хуртовина загнала двох дроворубів до хижі біля річки. Уночі туди ввійшла жінка в білому й наказала молодшому мовчати.",
      "source": "За оповіданням Лафкадіо Гірна «Yuki-Onna» з книги «Kwaidan» (1904). Переказ JoJo ING. Джерело в суспільному надбанні."
    },
    "minutes": 4,
    "likes": 0
  },
  {
    "id": 110,
    "slug": "snow-maiden",
    "genre": "fairy",
    "tags": ["winter"],
    "date": "2026-12-27",
    "ru": {
      "title": "Снегурочка",
      "author": "Русская народная сказка",
      "text": "Старик со старухой слепили из снега девочку, и она ожила. Но зима кончается, и солнце греет всё сильнее.",
      "source": "Русская народная сказка (записи XIX века). Пересказ JoJo ING. Источник в общественном достоянии."
    },
    "en": {
      "title": "The Snow Maiden",
      "author": "Russian folk tale",
      "text": "An old couple make a girl out of snow, and she comes to life. But winter is ending, and the sun grows warmer.",
      "source": "Russian folk tale, written down in the 19th century. Retold by JoJo ING. The source is in the public domain."
    },
    "he": {
      "title": "נערת השלג",
      "author": "אגדת עם רוסית",
      "text": "זקן וזקנה בונים ילדה משלג, והיא מתעוררת לחיים. אבל החורף נגמר, והשמש הולכת ומתחממת.",
      "source": "אגדת עם רוסית, נרשמה במאה ה־19. עיבוד של JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Снігуронька",
      "author": "Російська народна казка",
      "text": "Дід із бабою зліпили зі снігу дівчинку, і вона ожила. Але зима минає, і сонце гріє дедалі дужче.",
      "source": "Російська народна казка (записи XIX століття). Переказ JoJo ING. Джерело в суспільному надбанні."
    },
    "minutes": 4,
    "likes": 0
  },
  {
    "id": 111,
    "slug": "beowulf-and-grendel",
    "genre": "epic",
    "tags": ["monsters", "heroes", "battle"],
    "warns": ["violence"],
    "date": "2026-12-27",
    "ru": {
      "title": "Беовульф и Грендель",
      "author": "Древнеанглийский эпос",
      "text": "Двенадцать зим чудовище из болот приходит ночью в чертог короля данов. Беовульф ждёт его там без меча и щита.",
      "source": "По древнеанглийской поэме «Беовульф» (рукопись около 1000 года). Пересказ JoJo ING. Источник в общественном достоянии."
    },
    "en": {
      "title": "Beowulf and Grendel",
      "author": "Old English epic",
      "text": "For twelve winters a monster from the fens has come by night to the hall of the Danish king. Beowulf waits for it there without sword or shield.",
      "source": "After the Old English poem Beowulf (manuscript of about the year 1000). Retold by JoJo ING. The source is in the public domain."
    },
    "he": {
      "title": "ביאוולף וגרנדל",
      "author": "אפוס אנגלי עתיק",
      "text": "שנים־עשר חורפים באה מפלצת מן הביצות בלילות להיכלו של מלך הדנים. ביאוולף מחכה לה שם בלי חרב ובלי מגן.",
      "source": "על פי הפואמה האנגלית העתיקה 'ביאוולף' (כתב יד משנת 1000 לערך). עיבוד של JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Беовульф і Ґрендель",
      "author": "Давньоанглійський епос",
      "text": "Дванадцять зим чудовисько з боліт приходить уночі до чертога короля данів. Беовульф чекає на нього там без меча й щита.",
      "source": "За давньоанглійською поемою «Беовульф» (рукопис близько 1000 року). Переказ JoJo ING. Джерело в суспільному надбанні."
    },
    "minutes": 4,
    "likes": 0
  },
  {
    "id": 112,
    "slug": "solomon-and-ashmedai",
    "genre": "myth",
    "tags": ["magic", "wisdom"],
    "date": "2026-12-27",
    "ru": {
      "title": "Царь Соломон и Ашмедай",
      "author": "Еврейская легенда",
      "text": "Чтобы построить Храм, Соломон берёт в плен царя демонов. А потом снимает с него цепь и отдаёт ему свой перстень.",
      "source": "Еврейская легенда из Вавилонского Талмуда (Гитин 68). Пересказ JoJo ING. Источник в общественном достоянии."
    },
    "en": {
      "title": "King Solomon and Ashmedai",
      "author": "Jewish legend",
      "text": "To build the Temple, Solomon takes the king of the demons captive. Then he takes off the chain and hands him his ring.",
      "source": "Jewish legend from the Babylonian Talmud (Gittin 68). Retold by JoJo ING. The source is in the public domain."
    },
    "he": {
      "title": "שלמה המלך ואשמדאי",
      "author": "אגדה יהודית",
      "text": "כדי לבנות את בית המקדש לוכד שלמה את מלך השדים. ואז הוא מסיר ממנו את השלשלת ונותן לו את טבעתו.",
      "source": "אגדה יהודית מן התלמוד הבבלי (גיטין ס\"ח). עיבוד של JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Цар Соломон і Ашмедай",
      "author": "Єврейська легенда",
      "text": "Щоб збудувати Храм, Соломон бере в полон царя демонів. А потім знімає з нього ланцюг і віддає йому свій перстень.",
      "source": "Єврейська легенда з Вавилонського Талмуду (Гітін 68). Переказ JoJo ING. Джерело в суспільному надбанні."
    },
    "minutes": 5,
    "likes": 0
  },
  {
    "id": 113,
    "slug": "bluebeard",
    "genre": "dark",
    "tags": ["mystery"],
    "warns": ["violence", "horror"],
    "date": "2026-12-27",
    "ru": {
      "title": "Синяя Борода",
      "author": "Шарль Перро",
      "text": "Богач оставляет молодой жене ключи от всего дома и запрещает открывать только одну маленькую комнату.",
      "source": "По сказке Шарля Перро «La Barbe bleue» (1697). Пересказ JoJo ING. Источник в общественном достоянии."
    },
    "en": {
      "title": "Bluebeard",
      "author": "Charles Perrault",
      "text": "A rich man leaves his young wife the keys to the whole house and forbids her to open just one small room.",
      "source": "After Charles Perrault, “La Barbe bleue” (1697). Retold by JoJo ING. The source is in the public domain."
    },
    "he": {
      "title": "כחול־הזקן",
      "author": "שארל פרו",
      "text": "עשיר אחד משאיר לאשתו הצעירה את המפתחות לכל הבית, ואוסר עליה לפתוח רק חדר קטן אחד.",
      "source": "על פי 'La Barbe bleue' של שארל פרו (1697). עיבוד של JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Синя Борода",
      "author": "Шарль Перро",
      "text": "Багатій лишає молодій дружині ключі від усього дому й забороняє відчиняти тільки одну маленьку кімнату.",
      "source": "За казкою Шарля Перро «La Barbe bleue» (1697). Переказ JoJo ING. Джерело в суспільному надбанні."
    },
    "minutes": 5,
    "likes": 0
  },
  {
    "id": 114,
    "slug": "kotyhoroshko",
    "genre": "fairy",
    "tags": ["dragons", "heroes", "battle"],
    "date": "2026-12-27",
    "ru": {
      "title": "Котигорошко",
      "author": "Украинская народная сказка",
      "text": "Шестеро братьев не одолели змея. Седьмой родился из горошины и велит кузнецу ковать булаву потяжелее.",
      "source": "Украинская народная сказка (записи XIX века). Пересказ JoJo ING. Источник в общественном достоянии."
    },
    "en": {
      "title": "Kotyhoroshko, or Roll-a-Pea",
      "author": "Ukrainian folk tale",
      "text": "Six brothers could not beat the dragon. The seventh was born from a pea, and he asks the smith for a heavier mace.",
      "source": "Ukrainian folk tale, written down in the 19th century. Retold by JoJo ING. The source is in the public domain."
    },
    "he": {
      "title": "קוטיהורושקו, הנער מן האפון",
      "author": "אגדת עם אוקראינית",
      "text": "שישה אחים לא גברו על הדרקון. השביעי נולד מאפון, והוא מבקש מן הנפח אלה חזקה יותר.",
      "source": "אגדת עם אוקראינית, נרשמה במאה ה־19. עיבוד של JoJo ING. המקור בנחלת הכלל."
    },
    "uk": {
      "title": "Котигорошко",
      "author": "Українська народна казка",
      "text": "Шестеро братів не здолали змія. Сьомий народився з горошини й просить коваля скувати міцнішу булаву.",
      "source": "Українська народна казка (записи XIX століття). Переказ JoJo ING. Джерело в суспільному надбанні."
    },
    "minutes": 4,
    "likes": 0
  }
];
