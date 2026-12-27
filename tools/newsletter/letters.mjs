/* The newsletter's letters, in every site language. build.mjs turns them into
 * HTML and into drafts in Brevo. A letter without a language is not made for it.
 *
 *   subject, preview: the line in the inbox and the grey text after it
 *   blocks: { h } title, { h2 } subtitle, { p } paragraph, { small } small print,
 *     { button, href }, { story: "<slug>" } a classic from js/stories.js with its
 *     cover, { card: { title, by, text, href, image } } anything else, such as a
 *     reader's story (image: /images/covers/<genre>-<number>.png)
 *   href: "{lang}" in it becomes the letter's language
 *   ad: true for a letter that sells something: "Advertisement" goes before the
 *     subject, as Israeli law asks
 *   [[…]]: to be filled in; build.mjs makes no draft while one is left
 */
export const LETTERS = {
  /* ---- The first monthly letter: early January 2027 ---- */
  "2027-01": {
    title: "Первое письмо, начало января 2027",
    banner: "/images/contest.jpg",
    ru: {
      subject: "Зимняя легенда: расскажите, что случилось на перевале",
      preview: "Конкурс историй до 31 января и три сказки для долгого вечера.",
      blocks: [
        { h: "Письмо из замка. Январь" },
        { p: "Это первое письмо JoJo ING. Раз в месяц мы будем рассказывать, что появилось на сайте и что стоит прочитать." },
        { h2: "Конкурс «Зимняя легенда»" },
        { p: "Узкая тропа между снежных вершин. Кто прошёл её, назад уже не вернулся прежним. Придумайте, что случилось на Северном перевале, и пришлите свою историю до 31 января. Участие бесплатное, писать можно на русском, английском, иврите или украинском." },
        { p: "Победителей будет двое: одного выберут читатели лайками, другого команда сайта. Их истории месяц будут стоять на главной странице." },
        { button: "Написать историю", href: "/contest.html?lang={lang}" },
        { h2: "Что почитать зимним вечером" },
        { story: "the-shadow" }, { story: "vasilisa-the-beautiful" }, { story: "masque-of-the-red-death" },
        { h2: "Что нового на сайте" },
        { p: "Теперь можно писать друг другу личные сообщения: откройте профиль читателя и нажмите «Написать сообщение». А истории разложены по карте мира, и за каждое прочитанное место в паспорте путешественника появляется печать." },
        { p: "Есть чем поделиться или на что пожаловаться? Просто ответьте на это письмо." }
      ]
    },
    en: {
      subject: "The Winter Legend: tell us what happened at the pass",
      preview: "A story contest until January 31 and three tales for a long evening.",
      blocks: [
        { h: "A letter from the castle. January" },
        { p: "This is the first letter from JoJo ING. Once a month we will tell you what is new on the site and what is worth reading." },
        { h2: "The Winter Legend contest" },
        { p: "A narrow path between snowy peaks. No one who crossed it came back the same. Imagine what happened at the Northern Pass and send us your story by January 31. Taking part is free, and you can write in English, Russian, Hebrew or Ukrainian." },
        { p: "There will be two winners: one chosen by readers' likes, the other by the site's team. Their stories will spend a month on the home page." },
        { button: "Write a story", href: "/contest.html?lang={lang}" },
        { h2: "For a long winter evening" },
        { story: "the-shadow" }, { story: "vasilisa-the-beautiful" }, { story: "masque-of-the-red-death" },
        { h2: "New on the site" },
        { p: "You can now write private messages to each other: open a reader's profile and press “Send a message”. And every story has its place on the world map: read it and get a stamp in your traveller's passport." },
        { p: "Something to share or to complain about? Just reply to this letter." }
      ]
    },
    he: {
      subject: "אגדת חורף: ספרו לנו מה קרה במעבר הצפוני",
      preview: "תחרות סיפורים עד 31 בינואר ושלוש אגדות לערב ארוך.",
      blocks: [
        { h: "מכתב מהטירה. ינואר" },
        { p: "זה המכתב הראשון של JoJo ING. פעם בחודש נספר לכם מה חדש באתר ומה כדאי לקרוא." },
        { h2: "תחרות «אגדת חורף»" },
        { p: "שביל צר בין פסגות מושלגות. מי שעבר בו לא חזר אותו אדם. דמיינו מה קרה במעבר הצפוני ושלחו לנו את הסיפור שלכם עד 31 בינואר. ההשתתפות חינם, ואפשר לכתוב בעברית, באנגלית, ברוסית או באוקראינית." },
        { p: "יהיו שני זוכים: באחד יבחרו הקוראים בלייקים, ובשני צוות האתר. הסיפורים שלהם יופיעו חודש שלם בעמוד הבית." },
        { button: "לכתוב סיפור", href: "/contest.html?lang={lang}" },
        { h2: "לערב חורף ארוך" },
        { story: "the-shadow" }, { story: "vasilisa-the-beautiful" }, { story: "masque-of-the-red-death" },
        { h2: "חדש באתר" },
        { p: "עכשיו אפשר לשלוח זה לזה הודעות פרטיות: פתחו פרופיל של קורא ולחצו על «שליחת הודעה». ולכל סיפור יש מקום על מפת העולם: קראו אותו וקבלו חותמת בדרכון המטיילים." },
        { p: "יש לכם מה לשתף, או על מה להתלונן? פשוט השיבו למכתב הזה." }
      ]
    },
    uk: {
      subject: "Зимова легенда: розкажіть, що сталося на перевалі",
      preview: "Конкурс історій до 31 січня і три казки для довгого вечора.",
      blocks: [
        { h: "Лист із замку. Січень" },
        { p: "Це перший лист JoJo ING. Раз на місяць ми розповідатимемо, що з’явилося на сайті й що варто прочитати." },
        { h2: "Конкурс «Зимова легенда»" },
        { p: "Вузька стежка між засніженими вершинами. Хто пройшов нею, вже не повернувся колишнім. Вигадайте, що сталося на Північному перевалі, і надішліть свою історію до 31 січня. Участь безкоштовна, писати можна українською, англійською, івритом або російською." },
        { p: "Переможців буде двоє: одного оберуть читачі лайками, другого — команда сайту. Їхні історії місяць стоятимуть на головній сторінці." },
        { button: "Написати історію", href: "/contest.html?lang={lang}" },
        { h2: "Що почитати зимового вечора" },
        { story: "the-shadow" }, { story: "vasilisa-the-beautiful" }, { story: "masque-of-the-red-death" },
        { h2: "Що нового на сайті" },
        { p: "Тепер можна писати одне одному особисті повідомлення: відкрийте профіль читача й натисніть «Написати повідомлення». А історії розкладено по мапі світу, і за кожне прочитане місце в паспорті мандрівника з’являється печатка." },
        { p: "Маєте чим поділитися чи на що поскаржитися? Просто дайте відповідь на цей лист." }
      ]
    }
  },

  /* ---- The contest: a reminder about January 27–29 ---- */
  "contest-last-days": {
    title: "Конкурс: последние дни, 27–29 января",
    banner: "/images/contest.jpg",
    ru: {
      subject: "До конца приёма историй осталось несколько дней",
      preview: "«Зимняя легенда» принимает истории до 31 января, 23:59 по Иерусалиму.",
      blocks: [
        { h: "Перевал скоро закроется" },
        { p: "Приём историй на конкурс «Зимняя легенда» заканчивается 31 января в 23:59 по Иерусалиму. Если черновик лежит и ждёт, сейчас самое время его закончить." },
        { p: "Хватит и одной страницы: от 1 000 знаков с пробелами. Место «Северный перевал» уже будет выбрано в форме." },
        { button: "Прислать историю", href: "/contest.html?lang={lang}" },
        { p: "Не пишете? Прочитайте истории конкурса и поставьте лайк той, что понравилась: до 7 февраля лайки решают, кто станет выбором читателей." }
      ]
    },
    en: {
      subject: "A few days left to send your story",
      preview: "The Winter Legend takes stories until January 31, 23:59 Jerusalem time.",
      blocks: [
        { h: "The pass is about to close" },
        { p: "The Winter Legend contest stops taking stories on January 31 at 23:59 Jerusalem time. If you have a draft waiting, now is the time to finish it." },
        { p: "One page is enough: from 1,000 characters with spaces. The Northern Pass will already be chosen in the form." },
        { button: "Send your story", href: "/contest.html?lang={lang}" },
        { p: "Not a writer? Read the contest stories and like the one you enjoyed: until February 7, likes decide the readers' choice." }
      ]
    },
    he: {
      subject: "נשארו כמה ימים לשלוח סיפור",
      preview: "«אגדת חורף» מקבלת סיפורים עד 31 בינואר, 23:59 שעון ירושלים.",
      blocks: [
        { h: "המעבר עומד להיסגר" },
        { p: "שליחת הסיפורים לתחרות «אגדת חורף» מסתיימת ב־31 בינואר בשעה 23:59, שעון ירושלים. אם מחכה לכם טיוטה, זה הזמן לסיים אותה." },
        { p: "מספיק עמוד אחד: החל מ־1,000 תווים כולל רווחים. המעבר הצפוני כבר יהיה מסומן בטופס." },
        { button: "לשלוח סיפור", href: "/contest.html?lang={lang}" },
        { p: "לא כותבים? קראו את סיפורי התחרות ותנו לייק לסיפור שאהבתם: עד 7 בפברואר הלייקים קובעים מי יהיה בחירת הקוראים." }
      ]
    },
    uk: {
      subject: "До кінця прийому історій лишилося кілька днів",
      preview: "«Зимова легенда» приймає історії до 31 січня, 23:59 за Єрусалимом.",
      blocks: [
        { h: "Перевал скоро зачиниться" },
        { p: "Прийом історій на конкурс «Зимова легенда» закінчується 31 січня о 23:59 за Єрусалимом. Якщо чернетка лежить і чекає, саме час її закінчити." },
        { p: "Досить і однієї сторінки: від 1 000 знаків із пробілами. Місце «Північний перевал» уже буде вибрано у формі." },
        { button: "Надіслати історію", href: "/contest.html?lang={lang}" },
        { p: "Не пишете? Прочитайте історії конкурсу й поставте лайк тій, що сподобалася: до 7 лютого лайки вирішують, хто стане вибором читачів." }
      ]
    }
  },

  /* ---- The contest: results, February 10 ---- */
  "contest-results": {
    title: "Конкурс: итоги, 10 февраля",
    banner: "/images/contest.jpg",
    ru: {
      subject: "Итоги «Зимней легенды»",
      preview: "Две истории, которые вернулись с перевала.",
      blocks: [
        { h: "Итоги «Зимней легенды»" },
        { p: "Спасибо всем, кто прошёл через Северный перевал: тем, кто писал, и тем, кто читал и голосовал." },
        { h2: "Выбор читателей" },
        { card: { title: "[[название]]", by: "[[автор]]", text: "[[одно-два предложения об истории]]", href: "[[ссылка]]" } },
        { h2: "Выбор редакции" },
        { card: { title: "[[название]]", by: "[[автор]]", text: "[[почему выбрали эту историю]]", href: "[[ссылка]]" } },
        { p: "Обе истории месяц будут стоять на главной странице." },
        { button: "Все истории конкурса", href: "/contest.html?lang={lang}" }
      ]
    },
    en: {
      subject: "The Winter Legend: the results",
      preview: "Two stories that came back from the pass.",
      blocks: [
        { h: "The Winter Legend: the results" },
        { p: "Thank you to everyone who crossed the Northern Pass: to those who wrote and to those who read and voted." },
        { h2: "Readers' choice" },
        { card: { title: "[[title]]", by: "[[author]]", text: "[[a sentence or two about the story]]", href: "[[link]]" } },
        { h2: "Editors' choice" },
        { card: { title: "[[title]]", by: "[[author]]", text: "[[why we chose it]]", href: "[[link]]" } },
        { p: "Both stories will spend a month on the home page." },
        { button: "All the contest stories", href: "/contest.html?lang={lang}" }
      ]
    },
    he: {
      subject: "אגדת חורף: התוצאות",
      preview: "שני סיפורים שחזרו מהמעבר הצפוני.",
      blocks: [
        { h: "אגדת חורף: התוצאות" },
        { p: "תודה לכל מי שעבר במעבר הצפוני: למי שכתב, ולמי שקרא והצביע." },
        { h2: "בחירת הקוראים" },
        { card: { title: "[[שם הסיפור]]", by: "[[כותב/ת]]", text: "[[משפט או שניים על הסיפור]]", href: "[[קישור]]" } },
        { h2: "בחירת המערכת" },
        { card: { title: "[[שם הסיפור]]", by: "[[כותב/ת]]", text: "[[למה בחרנו בו]]", href: "[[קישור]]" } },
        { p: "שני הסיפורים יופיעו חודש שלם בעמוד הבית." },
        { button: "כל סיפורי התחרות", href: "/contest.html?lang={lang}" }
      ]
    },
    uk: {
      subject: "Підсумки «Зимової легенди»",
      preview: "Дві історії, що повернулися з перевалу.",
      blocks: [
        { h: "Підсумки «Зимової легенди»" },
        { p: "Дякуємо всім, хто пройшов Північний перевал: тим, хто писав, і тим, хто читав і голосував." },
        { h2: "Вибір читачів" },
        { card: { title: "[[назва]]", by: "[[автор]]", text: "[[одне-два речення про історію]]", href: "[[посилання]]" } },
        { h2: "Вибір редакції" },
        { card: { title: "[[назва]]", by: "[[автор]]", text: "[[чому обрали цю історію]]", href: "[[посилання]]" } },
        { p: "Обидві історії місяць стоятимуть на головній сторінці." },
        { button: "Усі історії конкурсу", href: "/contest.html?lang={lang}" }
      ]
    }
  },

  /* ---- Every month: the pattern to copy ---- */
  "month": {
    title: "Шаблон ежемесячного письма",
    ru: {
      subject: "[[главная новость месяца одной строкой]]",
      preview: "[[о чём ещё письмо, до 90 знаков]]",
      blocks: [
        { h: "Письмо из замка. [[Месяц]]" },
        { p: "[[Два-три предложения: что случилось на сайте за месяц.]]" },
        { h2: "Новые истории" },
        { card: { title: "[[название]]", by: "[[автор]]", text: "[[о чём история, без пересказа конца]]", href: "[[ссылка]]" } },
        { card: { title: "[[название]]", by: "[[автор]]", text: "[[о чём история, без пересказа конца]]", href: "[[ссылка]]" } },
        { h2: "О чём говорят в клубах" },
        { p: "[[Тема, которую стоит открыть, и почему.]]" },
        { button: "Открыть клубы", href: "/clubs.html?lang={lang}" },
        { h2: "Что изменилось на сайте" },
        { p: "[[Одно-два изменения, которые заметит читатель.]]" },
        { p: "Есть чем поделиться? Просто ответьте на это письмо." }
      ]
    },
    en: {
      subject: "[[the month's main news in one line]]",
      preview: "[[what else is inside, up to 90 characters]]",
      blocks: [
        { h: "A letter from the castle. [[Month]]" },
        { p: "[[Two or three sentences: what happened on the site this month.]]" },
        { h2: "New stories" },
        { card: { title: "[[title]]", by: "[[author]]", text: "[[what it is about, without the ending]]", href: "[[link]]" } },
        { card: { title: "[[title]]", by: "[[author]]", text: "[[what it is about, without the ending]]", href: "[[link]]" } },
        { h2: "What the clubs are talking about" },
        { p: "[[A topic worth opening, and why.]]" },
        { button: "Open the clubs", href: "/clubs.html?lang={lang}" },
        { h2: "What has changed on the site" },
        { p: "[[One or two changes a reader will notice.]]" },
        { p: "Something to share? Just reply to this letter." }
      ]
    },
    he: {
      subject: "[[החדשה העיקרית של החודש בשורה אחת]]",
      preview: "[[מה עוד יש במכתב, עד 90 תווים]]",
      blocks: [
        { h: "מכתב מהטירה. [[חודש]]" },
        { p: "[[שניים־שלושה משפטים: מה קרה באתר החודש.]]" },
        { h2: "סיפורים חדשים" },
        { card: { title: "[[שם הסיפור]]", by: "[[כותב/ת]]", text: "[[על מה הסיפור, בלי לגלות את הסוף]]", href: "[[קישור]]" } },
        { card: { title: "[[שם הסיפור]]", by: "[[כותב/ת]]", text: "[[על מה הסיפור, בלי לגלות את הסוף]]", href: "[[קישור]]" } },
        { h2: "על מה מדברים במועדונים" },
        { p: "[[נושא שכדאי לפתוח, ולמה.]]" },
        { button: "לפתוח את המועדונים", href: "/clubs.html?lang={lang}" },
        { h2: "מה השתנה באתר" },
        { p: "[[שינוי אחד או שניים שהקוראים ירגישו בהם.]]" },
        { p: "יש לכם מה לשתף? פשוט השיבו למכתב הזה." }
      ]
    },
    uk: {
      subject: "[[головна новина місяця одним рядком]]",
      preview: "[[про що ще лист, до 90 знаків]]",
      blocks: [
        { h: "Лист із замку. [[Місяць]]" },
        { p: "[[Два-три речення: що сталося на сайті за місяць.]]" },
        { h2: "Нові історії" },
        { card: { title: "[[назва]]", by: "[[автор]]", text: "[[про що історія, без розв’язки]]", href: "[[посилання]]" } },
        { card: { title: "[[назва]]", by: "[[автор]]", text: "[[про що історія, без розв’язки]]", href: "[[посилання]]" } },
        { h2: "Про що говорять у клубах" },
        { p: "[[Тема, яку варто відкрити, і чому.]]" },
        { button: "Відкрити клуби", href: "/clubs.html?lang={lang}" },
        { h2: "Що змінилося на сайті" },
        { p: "[[Одна-дві зміни, які помітить читач.]]" },
        { p: "Маєте чим поділитися? Просто дайте відповідь на цей лист." }
      ]
    }
  },

  /* ---- Something big between the monthly letters ---- */
  "announcement": {
    title: "Важная новость сайта: новый конкурс, раздел или функция",
    ru: {
      subject: "[[что появилось, одной строкой]]",
      preview: "[[что это даёт читателю]]",
      blocks: [
        { h: "[[Что появилось]]" },
        { p: "[[Что это и зачем. Два-три предложения.]]" },
        { p: "[[Как попробовать: что открыть и что нажать.]]" },
        { button: "[[Попробовать]]", href: "[[ссылка]]" },
        { p: "Что-то не работает или можно сделать лучше? Ответьте на это письмо." }
      ]
    },
    en: {
      subject: "[[what is new, in one line]]",
      preview: "[[what a reader gets from it]]",
      blocks: [
        { h: "[[What is new]]" },
        { p: "[[What it is and why. Two or three sentences.]]" },
        { p: "[[How to try it: what to open and what to press.]]" },
        { button: "[[Try it]]", href: "[[link]]" },
        { p: "Something broken, or could be better? Reply to this letter." }
      ]
    },
    he: {
      subject: "[[מה חדש, בשורה אחת]]",
      preview: "[[מה זה נותן לקוראים]]",
      blocks: [
        { h: "[[מה חדש]]" },
        { p: "[[מה זה ולמה. שניים־שלושה משפטים.]]" },
        { p: "[[איך מנסים: מה לפתוח ועל מה ללחוץ.]]" },
        { button: "[[לנסות]]", href: "[[קישור]]" },
        { p: "משהו לא עובד, או שאפשר לשפר? השיבו למכתב הזה." }
      ]
    },
    uk: {
      subject: "[[що з’явилося, одним рядком]]",
      preview: "[[що це дає читачеві]]",
      blocks: [
        { h: "[[Що з’явилося]]" },
        { p: "[[Що це й навіщо. Два-три речення.]]" },
        { p: "[[Як спробувати: що відкрити й що натиснути.]]" },
        { button: "[[Спробувати]]", href: "[[посилання]]" },
        { p: "Щось не працює або можна зробити краще? Дайте відповідь на цей лист." }
      ]
    }
  },

  /* ---- The book in the Ko-fi shop: it sells, so it is marked as advertising. No Ukrainian edition. ---- */
  "book": {
    title: "Книга «Тень у порога» (реклама)",
    ad: true,
    ru: {
      subject: "«Тень у порога»: восемь старинных историй одной книгой",
      preview: "С рисунками и комментариями, для телефона, читалки и печати.",
      blocks: [
        { h: "«Тень у порога»" },
        { p: "Мы собрали восемь старинных историй сайта в книгу: «Тень» Андерсена, «Василиса Прекрасная», «Орфей и Эвридика», «Пражский голем», «Илья Муромец и Соловей-разбойник», «Меч в камне», «Маска Красной смерти» и «Обезьянья лапа»." },
        { p: "Внутри 14 цветных иллюстраций и комментарий к каждой истории: откуда она взялась и что в ней легко пропустить. Форматы EPUB и PDF." },
        { button: "Посмотреть книгу", href: "https://ko-fi.com/s/17544c1181" },
        { small: "Сами тексты по-прежнему можно бесплатно читать на сайте. Покупка поддерживает JoJo ING. Новые переводы, пересказы, комментарии и рисунки подготовлены с помощью ИИ." }
      ]
    },
    en: {
      subject: "The Shadow at the Door: eight classic tales in one book",
      preview: "Illustrated and annotated, for phones, e-readers and print.",
      blocks: [
        { h: "The Shadow at the Door" },
        { p: "We have gathered eight classic tales from the site into a book: Andersen's The Shadow, Vasilisa the Beautiful, Orpheus and Eurydice, The Golem of Prague, Ilya Muromets and Nightingale the Robber, The Sword in the Stone, The Masque of the Red Death and The Monkey's Paw." },
        { p: "Inside are 14 colour illustrations and a note after each story: where it came from and what is easy to miss. EPUB and PDF." },
        { button: "See the book", href: "https://ko-fi.com/s/16ba574e85" },
        { small: "The texts themselves are still free to read on the site. Buying the book supports JoJo ING. The new translations, retellings, notes and pictures were prepared with the help of AI." }
      ]
    },
    he: {
      subject: "«הצל שבפתח»: שמונה סיפורים קלאסיים בספר אחד",
      preview: "עם איורים והערות, לטלפון, לקורא אלקטרוני ולהדפסה.",
      blocks: [
        { h: "הצל שבפתח" },
        { p: "אספנו שמונה סיפורים קלאסיים מהאתר לספר אחד: «הצל» של אנדרסן, וסיליסה היפה, אורפיאוס ואאורידיקה, הגולם מפראג, איליה מורומץ וזמיר השודד, החרב שבאבן, מסכת המוות האדום וכף הקוף." },
        { p: "בספר 14 איורים צבעוניים והערה אחרי כל סיפור: מאין הגיע ומה קל להחמיץ בו. EPUB ו־PDF." },
        { button: "לראות את הספר", href: "https://ko-fi.com/s/497cf63a04" },
        { small: "את הסיפורים עצמם עדיין אפשר לקרוא בחינם באתר. הרכישה תומכת ב־JoJo ING. התרגומים החדשים, העיבודים, ההערות והאיורים הוכנו בעזרת בינה מלאכותית." }
      ]
    }
  },

  /* ---- To those who have not opened a letter for half a year ---- */
  "still-here": {
    title: "Тем, кто полгода не открывал письма",
    ru: {
      subject: "Присылать вам письма дальше?",
      preview: "Если они больше не нужны, мы не обидимся.",
      blocks: [
        { h: "Вы ещё с нами?" },
        { p: "Похоже, вы давно не открывали наши письма. Если они вам нужны, откройте любую историю по кнопке ниже, и всё останется как есть." },
        { button: "Да, присылайте", href: "/stories.html?lang={lang}" },
        { p: "Если нет, отпишитесь по ссылке внизу. Или ничего не делайте: через месяц мы сами уберём ваш адрес из списка." }
      ]
    },
    en: {
      subject: "Shall we keep writing to you?",
      preview: "If you no longer want these letters, that is fine.",
      blocks: [
        { h: "Are you still with us?" },
        { p: "It looks like you have not opened our letters for a while. If you want to keep them, open any story with the button below and nothing will change." },
        { button: "Yes, keep writing", href: "/stories.html?lang={lang}" },
        { p: "If not, unsubscribe with the link at the bottom. Or do nothing: in a month we will take your address off the list ourselves." }
      ]
    },
    he: {
      subject: "להמשיך לכתוב לכם?",
      preview: "אם המכתבים כבר לא מתאימים לכם, זה בסדר גמור.",
      blocks: [
        { h: "אתם עדיין איתנו?" },
        { p: "נראה שכבר זמן רב לא פתחתם את המכתבים שלנו. אם תרצו להמשיך לקבל אותם, פתחו סיפור כלשהו בכפתור שלמטה, והכול יישאר כמו שהוא." },
        { button: "כן, תמשיכו לכתוב", href: "/stories.html?lang={lang}" },
        { p: "אם לא, בטלו את ההרשמה בקישור שלמטה. אפשר גם לא לעשות דבר: בעוד חודש נסיר את הכתובת שלכם מהרשימה בעצמנו." }
      ]
    },
    uk: {
      subject: "Надсилати вам листи далі?",
      preview: "Якщо вони більше не потрібні, ми не образимося.",
      blocks: [
        { h: "Ви ще з нами?" },
        { p: "Схоже, ви давно не відкривали наші листи. Якщо вони вам потрібні, відкрийте будь-яку історію за кнопкою нижче, і все лишиться як є." },
        { button: "Так, надсилайте", href: "/stories.html?lang={lang}" },
        { p: "Якщо ні, відпишіться за посиланням унизу. Або нічого не робіть: за місяць ми самі приберемо вашу адресу зі списку." }
      ]
    }
  },

  /* ---- The rules or the privacy policy have changed ---- */
  "policy": {
    title: "Изменились правила или политика конфиденциальности",
    ru: {
      subject: "Мы изменили [[правила сообщества / политику конфиденциальности]]",
      preview: "Коротко о том, что стало по-другому.",
      blocks: [
        { h: "Что изменилось" },
        { p: "С [[дата]] на JoJo ING действует новая версия [[правил сообщества / политики конфиденциальности]]. Главное:" },
        { p: "[[Изменение и что оно значит для читателя.]]" },
        { button: "Прочитать целиком", href: "[[ссылка]]" },
        { p: "Если вы не согласны, можно отписаться или удалить аккаунт в профиле. Вопросы пишите в ответ на это письмо." }
      ]
    },
    en: {
      subject: "We have changed our [[community rules / privacy policy]]",
      preview: "What is different, in short.",
      blocks: [
        { h: "What has changed" },
        { p: "From [[date]], JoJo ING has a new version of its [[community rules / privacy policy]]. The main points:" },
        { p: "[[The change and what it means for a reader.]]" },
        { button: "Read it in full", href: "[[link]]" },
        { p: "If you do not agree, you can unsubscribe or delete your account in your profile. Questions? Reply to this letter." }
      ]
    },
    he: {
      subject: "עדכנו את [[כללי הקהילה / מדיניות הפרטיות]]",
      preview: "בקצרה: מה השתנה.",
      blocks: [
        { h: "מה השתנה" },
        { p: "החל מ־[[תאריך]] יש ב־JoJo ING גרסה חדשה של [[כללי הקהילה / מדיניות הפרטיות]]. עיקרי הדברים:" },
        { p: "[[השינוי ומה הוא אומר לקוראים.]]" },
        { button: "לקרוא את הכול", href: "[[קישור]]" },
        { p: "אם אינכם מסכימים, אפשר לבטל את ההרשמה או למחוק את החשבון בפרופיל. שאלות? השיבו למכתב הזה." }
      ]
    },
    uk: {
      subject: "Ми змінили [[правила спільноти / політику конфіденційності]]",
      preview: "Коротко про те, що стало інакше.",
      blocks: [
        { h: "Що змінилося" },
        { p: "Із [[дата]] на JoJo ING діє нова версія [[правил спільноти / політики конфіденційності]]. Головне:" },
        { p: "[[Зміна й що вона означає для читача.]]" },
        { button: "Прочитати повністю", href: "[[посилання]]" },
        { p: "Якщо ви не згодні, можна відписатися або видалити акаунт у профілі. Питання пишіть у відповідь на цей лист." }
      ]
    }
  }
};
