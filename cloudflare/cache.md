# Долгий кэш для шрифтов, стилей и скриптов (Cloudflare)

GitHub Pages отдаёт все файлы с `Cache-Control: max-age=600`: браузер хранит их
10 минут и потом спрашивает снова. Для файлов, которые не меняются, это лишние
запросы. Два правила в Cloudflare разрешают хранить их долго.
Проверка после настройки (в папке tests): `npm run check:headers`.

## Почему это безопасно

- **Стили и скрипты** подключаются с меткой версии: `css/style.css?v=1a2b3c4d`.
  При каждой публикации сайта метка меняется (`.github/workflows/static.yml`),
  и браузер скачивает новый файл. Старый кэш просто перестаёт использоваться.
- **Шрифты** (`fonts/*.woff2`) не меняются. Если когда-нибудь понадобится
  другой шрифт, файл нужно положить под **новым именем**, а не заменять старый.
- HTML-страницы правила не трогают: они по-прежнему обновляются сразу.

## Правило 1. Шрифты

Caching → **Cache Rules** → **Create rule**.

- Rule name: `Fonts: long cache`
- Custom filter expression → Edit expression:

  ```
  (http.host eq "jojoing.com" and starts_with(http.request.uri.path, "/fonts/"))
  ```

- Cache eligibility: **Eligible for cache**
- **Edge TTL** → Ignore cache-control header and use this TTL → **1 month**
- **Browser TTL** → Override origin and use this TTL → **1 year**
- Deploy.

## Правило 2. Стили и скрипты с меткой версии

Create rule ещё раз.

- Rule name: `Versioned CSS and JS: long cache`
- Expression:

  ```
  (http.host eq "jojoing.com" and (starts_with(http.request.uri.path, "/css/") or starts_with(http.request.uri.path, "/js/")) and starts_with(http.request.uri.query, "v="))
  ```

- Cache eligibility: **Eligible for cache**
- **Edge TTL** → Ignore cache-control header → **1 month**
- **Browser TTL** → Override origin → **1 year**
- **Cache key**: не менять (по умолчанию строка запроса `?v=…` входит в ключ —
  это и нужно: новая версия = новый ключ).
- Deploy.

## Если что-то пошло не так

Caching → Configuration → **Purge Everything** очищает кэш Cloudflare сразу.
Кэш в браузерах посетителей так не очистить, поэтому правило 1 применяется
только к шрифтам, а правило 2 — только к файлам с меткой версии.
