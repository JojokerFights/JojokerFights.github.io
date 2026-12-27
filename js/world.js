/*
 * The world map (map.html): its regions and places, in every site language.
 * Every story may live in one place: classics through "classics" below, readers'
 * stories through their "place" field, chosen when they send the story.
 * This is the built-in list. The team edits the map on map.html ("Edit the map"): the
 * first save copies these places to Firestore (world/places), and from then on that
 * document is the map; this list only fills in until it loads.
 *   id:     never rename or reuse it: stories and passports keep places by it.
 *           firestore.rules (placeIds) has the same ids for the time before world/places.
 *   region: forest | marsh | north | isles | middle (its genre colours the pin)
 *   x, y:   position on the map drawing (viewBox 1000 × 660)
 */
window.JOJO_WORLD = {
  regions: {
    forest: { genre: "fairy", ru: "Сказочный лес", en: "The Fairy-Tale Forest", he: "יער האגדות", uk: "Казковий ліс" },
    marsh: { genre: "dark", ru: "Чёрные топи", en: "The Black Marshes", he: "הביצות השחורות", uk: "Чорні трясовини" },
    north: { genre: "epic", ru: "Северные горы", en: "The Northern Mountains", he: "ההרים הצפוניים", uk: "Північні гори" },
    isles: { genre: "myth", ru: "Острова мифов", en: "The Isles of Myth", he: "איי המיתוסים", uk: "Острови міфів" },
    middle: { genre: null, ru: "Срединная равнина", en: "The Middle Plain", he: "המישור התיכון", uk: "Серединна рівнина" }
  },
  places: [
    { id: "hut", region: "forest", x: 200, y: 200,
      ru: { name: "Избушка в чаще", text: "Дорога за огнём ведёт сюда. Изгородь из костей, а в окнах горят чужие глаза." },
      en: { name: "The Hut in the Thicket", text: "The road for fire leads here. A fence of bones, and strange eyes burning in the windows." },
      he: { name: "הבקתה בסבך", text: "הדרך אל האש מובילה לכאן. גדר של עצמות, ועיניים זרות בוערות בחלונות." },
      uk: { name: "Хатинка в хащі", text: "Дорога по вогонь веде сюди. Огорожа з кісток, а у вікнах горять чужі очі." } },
    { id: "house", region: "forest", x: 300, y: 290,
      ru: { name: "Дом напротив", text: "Южный город, где учёный однажды отпустил свою тень заглянуть на чужой балкон." },
      en: { name: "The House Across the Street", text: "A southern town where a scholar once let his shadow peek onto a stranger's balcony." },
      he: { name: "הבית שממול", text: "עיר דרומית שבה מלומד שלח פעם את הצל שלו להציץ אל מרפסת זרה." },
      uk: { name: "Будинок навпроти", text: "Південне місто, де вчений колись відпустив свою тінь зазирнути на чужий балкон." } },
    { id: "glade", region: "forest", x: 150, y: 330,
      ru: { name: "Поляна светлячков", text: "Ночью здесь светло, как днём, а тропинки каждый раз ведут в другую сторону." },
      en: { name: "Firefly Glade", text: "At night it is bright as day here, and the paths lead somewhere new every time." },
      he: { name: "קרחת הגחליליות", text: "בלילה מואר כאן כמו ביום, והשבילים מובילים בכל פעם למקום אחר." },
      uk: { name: "Галявина світлячків", text: "Уночі тут світло, як удень, а стежки щоразу ведуть в інший бік." } },
    { id: "abbey", region: "marsh", x: 250, y: 430,
      ru: { name: "Аббатство Просперо", text: "Стены без ворот и семь залов разного цвета. Последний, чёрный, лучше не трогать." },
      en: { name: "Prospero's Abbey", text: "Walls without gates and seven halls of seven colours. Best leave the last, black one alone." },
      he: { name: "המנזר של פרוספרו", text: "חומות בלי שערים ושבעה אולמות בשבעה צבעים. את האחרון, השחור, עדיף לא לפתוח." },
      uk: { name: "Абатство Просперо", text: "Стіни без воріт і сім залів різного кольору. Останнього, чорного, краще не чіпати." } },
    { id: "marsh", region: "marsh", x: 380, y: 500,
      ru: { name: "Дом у болота", text: "Одинокий дом на краю топей. На каминной полке лежит сушёная лапа." },
      en: { name: "The House by the Marsh", text: "A lonely house at the edge of the marsh. A dried paw lies on the mantelpiece." },
      he: { name: "הבית שליד הביצה", text: "בית בודד בשולי הביצות. על מדף האח מונחת כף מיובשת." },
      uk: { name: "Дім біля болота", text: "Самотній дім на краю трясовин. На камінній полиці лежить висушена лапа." } },
    { id: "bridge", region: "marsh", x: 170, y: 470,
      ru: { name: "Гнилой мост", text: "Через топь ведёт старый мост. Говорят, он скрипит, даже когда по нему никто не идёт." },
      en: { name: "The Rotten Bridge", text: "An old bridge crosses the marsh. They say it creaks even when no one is on it." },
      he: { name: "הגשר הרקוב", text: "גשר ישן חוצה את הביצה. אומרים שהוא חורק גם כשאיש לא עובר עליו." },
      uk: { name: "Гнилий міст", text: "Через трясовину веде старий міст. Кажуть, він рипить, навіть коли ним ніхто не йде." } },
    { id: "oaks", region: "north", x: 560, y: 170,
      ru: { name: "Семь дубов", text: "Прямоезжая дорога, где тридцать лет никто не ездил. С дубов доносится свист." },
      en: { name: "The Seven Oaks", text: "The straight road no one has ridden for thirty years. A whistle comes from the oaks." },
      he: { name: "שבעת האלונים", text: "הדרך הישרה שאיש לא רכב בה שלושים שנה. מן האלונים נשמעת שריקה." },
      uk: { name: "Сім дубів", text: "Пряма дорога, якою тридцять років ніхто не їздив. З дубів долинає свист." } },
    { id: "stone", region: "north", x: 360, y: 150,
      ru: { name: "Камень с мечом", text: "Церковный двор, наковальня на камне и меч, который не вытащит ни один лорд." },
      en: { name: "The Sword in the Stone", text: "A churchyard, an anvil on a stone and a sword no lord can draw." },
      he: { name: "החרב שבאבן", text: "חצר כנסייה, סדן על אבן וחרב שאף אציל לא מצליח לשלוף." },
      uk: { name: "Камінь із мечем", text: "Церковне подвір’я, ковадло на камені й меч, якого не витягне жоден лорд." } },
    { id: "pass", region: "north", x: 455, y: 120,
      ru: { name: "Северный перевал", text: "Узкая тропа между снежных вершин. Кто прошёл её, назад уже не вернулся прежним." },
      en: { name: "The Northern Pass", text: "A narrow path between snowy peaks. No one who crossed it came back the same." },
      he: { name: "המעבר הצפוני", text: "שביל צר בין פסגות מושלגות. מי שעבר בו לא חזר אותו אדם." },
      uk: { name: "Північний перевал", text: "Вузька стежка між засніженими вершинами. Хто пройшов нею, вже не повернувся колишнім." } },
    { id: "gates", region: "isles", x: 870, y: 490,
      ru: { name: "Пещера у Врат", text: "Спуск в царство мёртвых. Обратно ведёт одна дорога, и оглядываться на ней нельзя." },
      en: { name: "The Cave at the Gates", text: "The way down to the land of the dead. One road leads back, and you must not look behind you." },
      he: { name: "המערה שליד השערים", text: "הירידה אל ממלכת המתים. דרך אחת מובילה חזרה, ואסור להביט בה לאחור." },
      uk: { name: "Печера біля Брами", text: "Спуск до царства мертвих. Назад веде одна дорога, і озиратися на ній не можна." } },
    { id: "clay", region: "isles", x: 590, y: 470,
      ru: { name: "Глиняный берег", text: "Речная глина у излучины. Говорят, из неё однажды вылепили великана." },
      en: { name: "The Clay Bank", text: "River clay at the bend. They say a giant was once shaped from it." },
      he: { name: "גדת החימר", text: "חימר הנהר בעיקול. אומרים שפעם יצרו ממנו ענק." },
      uk: { name: "Глиняний берег", text: "Річкова глина біля закруту. Кажуть, із неї колись виліпили велетня." } },
    { id: "isle", region: "isles", x: 735, y: 575,
      ru: { name: "Безымянный остров", text: "Маленький остров, которого нет на старых картах. Его имя ещё никто не придумал." },
      en: { name: "The Nameless Isle", text: "A small island missing from the old maps. No one has given it a name yet." },
      he: { name: "האי ללא שם", text: "אי קטן שאינו מופיע במפות הישנות. עוד לא נתנו לו שם." },
      uk: { name: "Безіменний острів", text: "Маленький острів, якого немає на старих мапах. Його ім’я ще ніхто не вигадав." } },
    { id: "crossroads", region: "middle", x: 395, y: 375,
      ru: { name: "Перекрёсток трёх дорог", text: "Здесь встречаются путники из всех краёв, и у каждого своя история." },
      en: { name: "The Three-Road Crossing", text: "Travellers from every land meet here, and each of them has a story." },
      he: { name: "צומת שלוש הדרכים", text: "כאן נפגשים נוסעים מכל הארצות, ולכל אחד מהם יש סיפור." },
      uk: { name: "Перехрестя трьох доріг", text: "Тут зустрічаються мандрівники з усіх країв, і кожен має свою історію." } }
  ],
  // classic story id → place
  classics: { 101: "abbey", 102: "marsh", 103: "hut", 104: "house", 105: "gates", 106: "clay", 107: "oaks", 108: "stone",
    109: "pass", 110: "glade", 111: "bridge", 112: "clay", 113: "house", 114: "oaks" }
};
