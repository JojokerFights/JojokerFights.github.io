# JoJo ING

**https://jojoing.com** — a place where fantasy readers and authors share
stories: from old fairy tales to new epics. Russian, English and Hebrew.

Сайт, где читатели и авторы фэнтези делятся историями — от старинных сказок
до новых эпосов. Языки: русский, английский, иврит.

## Что умеет сайт

- каталог историй с поиском, жанрами и языками; страница чтения;
- аккаунты (email или Google), комментарии, ответы и лайки;
- истории читателей: отправка, очередь модератора, публикация, правки,
  уведомления автору;
- модерация: жалобы на комментарии и истории, заглушка комментариев (модератор) и блокировка с причиной и сроком (владелец), раздел «Нарушители», журналы решений; бан по IP вручную в Cloudflare (cloudflare/ip-block.md);
- классика в общественном достоянии (8 историй на трёх языках) и раздел ИИ-историй с меткой «ИИ»;
- клубы по интересам со своими обсуждениями, блок «Сейчас обсуждают» на главной;
- карта мира: места историй, огоньки новых, паспорт путешественника, редактор карты для команды;
- «Поделиться» и «Понравилась?» в конце истории;
- светлая и тёмная тема, письмо справа налево для иврита.

## Как устроено

| Что | Где |
|---|---|
| Страницы | `*.html` в корне, без сборки и фреймворков |
| Стили, шрифты | `css/style.css`, `css/fonts.css`, `fonts/` (свои, без Google Fonts) |
| Скрипты | `js/main.js` (страницы, каталог), `js/community.js` (аккаунты, комментарии, лайки, модерация), `js/submit.js` (истории читателей), `js/translations.js` (переводы) |
| Настройки сервисов | `js/config.js` — Firebase, App Check, MailerLite (ключи публичные) |
| База данных | Google Firebase (Auth + Firestore); права доступа — `firestore.rules` |
| Хостинг | GitHub Pages из ветки `Jojoing.com` (`.github/workflows/static.yml`) |
| Перед сайтом | Cloudflare: HTTPS, заголовки безопасности, страницы входа — см. `cloudflare/` |
| Тесты | `tests/` — см. `tests/README.txt` |

## Запустить у себя

Нужен только любой простой веб-сервер: сайт — это обычные файлы.

```sh
git clone https://github.com/JojokerFights/JojokerFights.github.io.git
cd JojokerFights.github.io
python3 -m http.server 8000        # или: npx http-server -p 8000
```

Откройте http://localhost:8000. Открывать файлы двойным щелчком (`file://`)
нельзя: браузер не загрузит скрипты.

**Внимание: так сайт работает с настоящей базой.** Вход, комментарии и лайки
на localhost попадают на jojoing.com. Для экспериментов используйте тестовый
аккаунт или эмуляторы (ниже).

На localhost App Check работает в отладочном режиме: в консоли браузера
появится debug token. Пока в Firebase не включено принудительное App Check
(Enforce), ничего делать не нужно; после — добавьте этот токен в Firebase
Console → App Check → Apps → Manage debug tokens.

## Тесты и эмуляторы

Тесты запускают эмуляторы Firebase у вас на компьютере (проект `demo-jojo`) и
не трогают настоящую базу. Нужны Node.js 20+, Java 21+ и Chromium от Playwright:

```sh
cd tests
npm ci
npx playwright install chromium
npm test          # правила базы и браузерные тесты
npm run checks    # переводы, тема, App Check, шрифты
```

Подробности и решение проблем — в `tests/README.txt`. На GitHub те же тесты
запускаются на каждом pull request (`.github/workflows/tests.yml`).

## Как вносить изменения

1. Ветка от `Jojoing.com`, изменения, `npm test` и `npm run checks` в `tests/`.
2. Pull request в `Jojoing.com`: тесты на GitHub должны быть зелёными.
3. После слияния сайт публикуется сам за 1–2 минуты.
4. **Если менялся `firestore.rules`**, опубликуйте его вручную: Firebase Console →
   Firestore Database → Rules → вставить файл целиком → Publish. Делайте это
   сразу после публикации сайта.

## Безопасность

Об уязвимостях сообщайте закрыто — см. [SECURITY.md](SECURITY.md).
