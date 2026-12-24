Тесты сайта jojoing.com
=======================

Что здесь
---------
  rules.test.mjs      437 проверок правил Firestore (firestore.rules):
                      кто что может читать, создавать, менять и удалять.
  comments.e2e.mjs    41 браузерная проверка: регистрация, подтверждение
                      email, комментарии, ответы, лайки, модерация,
                      жалобы на комментарии, телефон и тёмная тема.
  tales.e2e.mjs       35 браузерных проверок историй читателей: отправка,
                      предпросмотр, очередь модератора, публикация, правки,
                      уведомления автору, каталог историй одним документом,
                      жалобы на истории, раздел «Жалобы читателей», иврит,
                      место истории на карте мира, паспорт путешественника
                      и редактор карты для команды.
  people.e2e.mjs      30 браузерных проверок: значки ролей у имён
                      (администратор, модератор, писатель, читатель),
                      страница профиля, показ печатей паспорта, панель
                      «Пользователи» для команды, значок хранителя,
                      страница поддержки и страница F.A.Q.
  topics.e2e.mjs      13 браузерных проверок тем в клубах и колокольчика:
                      новая тема, ответы, счётчик и порядок тем, уведомления
                      об ответах (колокольчик), правка и удаление темы,
                      закрепление и скрытие модератором, телефон.
  xss.e2e.mjs         проверка, что комментарий со злонамеренным id
                      не может выполнить чужой скрипт.
                      Ссылки в комментариях: только http/https,
                      rel="nofollow ugc", чужие сайты в новой вкладке.
  checks/i18n-check.cjs   переводы на всех страницах (ru/en/he/uk).
  checks/theme-check.cjs  тема сохраняется, CSP ничего не блокирует.
  checks/appcheck-check.cjs  App Check: токен уходит с запросами к базе,
                      в подвале и на странице конфиденциальности есть
                      строка о reCAPTCHA, сайт работает, если reCAPTCHA
                      заблокирована. Google при этом не вызывается.
  checks/build-check.cjs  сборка страниц историй: проходит App Check по
                      токену, а если истории не прочитались —
                      останавливается, чтобы их страницы не пропали.
  checks/fonts-check.cjs  шрифты: все страницы (ru и he) берут шрифты
                      из папки fonts/ сайта, к Google Fonts запросов нет,
                      CSP ничего не блокирует.
  checks/headers-check.cjs  заголовки безопасности на настоящем сайте
                      (HSTS, nosniff, frame-ancestors и др., их задаёт
                      Cloudflare — см. cloudflare/security-headers.md)
                      и долгий кэш шрифтов, стилей и скриптов
                      (cloudflare/cache.md).
                      Обращается к jojoing.com, поэтому не входит в
                      npm run checks: запускать вручную npm run check:headers
  serve.cjs, copy-rules.cjs, firebase.json, package.json — служебные файлы.

Тесты работают только с эмуляторами Firebase на вашем компьютере
(проект demo-jojo). Настоящая база и настоящие аккаунты НЕ затрагиваются.


Куда положить
-------------
Папку tests положите внутрь папки сайта (рядом с index.html и
firestore.rules):

  jojokerfights.github.io/
    index.html
    firestore.rules
    js/ css/ ...
    tests/            <- эта папка

Если папка лежит в другом месте, укажите путь к сайту в переменной SITE
  Linux и macOS:        SITE=/home/me/sites/jojo npm test
  Windows PowerShell:   $env:SITE="C:\sites\jojo"; npm test


Что нужно установить (один раз)
-------------------------------
  1. Node.js 20 или новее: https://nodejs.org
  2. Java 25 или новее (для эмулятора Firestore), например Temurin:
     https://adoptium.net
  3. В папке tests выполнить:
       npm install
       npx playwright install chromium

После npm install появится папка node_modules (около 500 МБ). Её не
нужно хранить или добавлять в git — она скачивается заново командой
npm install.


Как запускать (в папке tests)
-----------------------------
  npm test               все тесты по очереди (около 10–15 минут)
  npm run test:rules     только правила Firestore (около минуты)
  npm run test:comments  только комментарии
  npm run test:tales     только истории читателей
  npm run test:topics    только темы в клубах и колокольчик
  npm run test:xss       только проверка XSS
  npm run check:i18n     переводы
  npm run check:theme    тема и CSP
  npm run check:appcheck App Check
  npm run check:fonts    шрифты со своего домена
  npm run check:build    сборка страниц историй
  npm run checks         все пять проверок выше
  npm run check:headers  заголовки безопасности на jojoing.com (вручную)

В конце каждого набора печатается строка вида «36 passed, 0 failed».
Если что-то не прошло, перед итогом будет строка FAIL с названием
проверки и причиной. Снимки экрана сохраняются в tests/shots.

На GitHub все наборы запускаются сами на каждом PR
(.github/workflows/tests.yml): во вкладке PR «Checks» видно семь
строк — rules, comments, tales, people, topics, xss, checks. Если какая-то красная,
откройте её: там тот же вывод, что и при запуске у себя, а снимки
экрана лежат в разделе Artifacts внизу страницы запуска.

Когда запускать у себя: после изменения firestore.rules (обязательно
test:rules — до публикации правил в консоли Firebase) и после изменения
js-файлов или страниц.


Версия Firebase
---------------
Сайт загружает Firebase с gstatic.com, версия указана в js/community.js
(строка const SDK = "https://www.gstatic.com/firebasejs/<версия>/").
Тесты подставляют те же файлы из node_modules, поэтому версия "firebase"
в tests/package.json должна быть такой же. Если они разойдутся (например,
Dependabot обновит только tests/), браузерные тесты сразу остановятся с
сообщением об этом: поменяйте версию и в js/community.js.

После обновления Playwright (новая версия в package.json) выполните
npm install и затем ещё раз: npx playwright install chromium


Если не запускается
-------------------
  - «port taken» / «Port 8080 is not open»: остался запущенный эмулятор
    или другая программа заняла порт 8080, 9099 или 8765. Закройте её
    или перезагрузите компьютер.
  - «Could not spawn java» / ошибка про версию Java: установите Java 25+.
  - «Executable doesn't exist ... chromium»: выполните
    npx playwright install chromium
  - Если сайт поменялся (новые тексты кнопок и т. п.), браузерные тесты
    могут ждать старый текст — тогда тест нужно поправить, а не сайт.
