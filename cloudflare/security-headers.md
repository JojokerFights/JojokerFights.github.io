# HTTP-заголовки безопасности для jojoing.com (Cloudflare)

GitHub Pages не позволяет задавать свои заголовки, поэтому их добавляет
Cloudflare. Код не нужен: всё делается в панели Cloudflare, зона jojoing.com.
Проверка после настройки (в папке tests): `npm run check:headers`.

## 1. HTTPS и HSTS

SSL/TLS → Edge Certificates:

- **Always Use HTTPS** — On.
- **HTTP Strict Transport Security (HSTS)** → Enable HSTS:
  - Max Age: **1 month** для начала; через месяц без проблем — **12 months**.
  - Apply HSTS policy to subdomains (includeSubDomains): **Off**, пока нет
    уверенности, что ВСЕ поддомены jojoing.com работают по HTTPS.
  - Preload: **Off**. Включать только вместе с 12 months и includeSubDomains,
    и только если вы готовы, что сайт навсегда будет только на HTTPS.
  - No-Sniff Header: **On** (это и есть `X-Content-Type-Options: nosniff`).

Осторожно: HSTS нельзя быстро отменить — браузеры помнят его до конца Max Age.
Поэтому сначала короткий срок.

## 2. Остальные заголовки — одно правило

Rules → Overview → Create rule → **Response Header Transform Rule**.

- Rule name: `Security headers`
- If incoming requests match… → **Custom filter expression** → Edit expression:

  ```
  (http.host eq "jojoing.com" or http.host eq "www.jojoing.com") and not starts_with(http.request.uri.path, "/__/")
  ```

  Адреса `/__/…` — служебные страницы входа Firebase (их отдаёт Worker из
  `auth-proxy-worker.js`); у них свои заголовки, наши к ним не добавляем.

- Then… → Modify response header → **Set static** — по строке на заголовок:

  | Header name | Value |
  |---|---|
  | `Content-Security-Policy` | `frame-ancestors 'self'` |
  | `X-Frame-Options` | `SAMEORIGIN` |
  | `Referrer-Policy` | `strict-origin-when-cross-origin` |
  | `Permissions-Policy` | `camera=(), microphone=(self), geolocation=(), payment=(), usb=()` |

- Deploy.

`microphone=(self)` нужен голосовым сообщениям и озвучке историй (`cloudflare/voice.md`): микрофон
доступен только страницам самого сайта и только после разрешения читателя.

### Почему в заголовке CSP только frame-ancestors

Основная политика CSP остаётся в `<meta http-equiv="Content-Security-Policy">`
на каждой странице. Если у страницы две политики (заголовок и meta), браузер
соблюдает обе сразу. Поэтому заголовок добавляет только то, что meta не умеет —
`frame-ancestors` (запрет встраивать сайт в чужие страницы, защита от
clickjacking), — и не повторяет остальное. Так не нужно держать одинаковую
политику в двух местах: правки CSP по-прежнему делаются только в HTML, и
тесты их проверяют. `X-Frame-Options` — то же самое для старых браузеров.

### Чего здесь нет и почему

- `Cross-Origin-Opener-Policy` — ломает окно входа через Google
  (signInWithPopup общается со своим всплывающим окном).
- `Cross-Origin-Embedder-Policy` — заблокировала бы reCAPTCHA и Firebase.
