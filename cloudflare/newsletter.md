# Рассылка: настройка

Как это работает: форма на сайте отправляет адрес воркеру Cloudflare
(`newsletter-worker.js`, адрес `jojoing.com/api/newsletter`). Воркер проверяет
через App Check, что это не бот, и шлёт через Brevo письмо со ссылкой. Адрес
попадает в список только после перехода по ней, затем приходит приветствие.
Ежемесячные письма отправляет человек из Brevo.

Почему Brevo, а не MailerLite: на бесплатном тарифе MailerLite (декабрь 2026)
250 подписчиков, 3 формы, а письмо подтверждения менять нельзя, то есть его не
перевести. У Brevo бесплатно до 100 000 адресов и 300 писем в день, всё вместе:
подтверждения, приветствия и рассылка. Внизу писем стоит «Sent with Brevo».

## 1. Почта news@jojoing.com

Cloudflare → jojoing.com → **Email** → **Email Routing** → Routing rules →
**Create address**: `news` → ваш обычный ящик. Проверьте: напишите на
news@jojoing.com с другого адреса.

## 2. Brevo

1. Аккаунт на https://www.brevo.com, тариф Free. Brevo может спросить, что вы
   рассылаете: новости сайта фэнтези-историй тем, кто подписался на сайте с
   подтверждением адреса.
2. Settings → **Senders, Domains & Dedicated IPs** → Domains → добавить
   `jojoing.com`. Если Brevo предложит войти в Cloudflare, записи добавятся
   сами. Если вручную: Cloudflare → DNS → Records, скопировать записи из Brevo;
   у CNAME **выключить** оранжевое облачко (Proxy status: DNS only). Запись
   DMARC (`_dmarc`) должна быть одна: если она уже есть, вторую не добавлять.
3. Там же → Senders → добавить `JoJo ING`, `news@jojoing.com`. Без активного отправителя
   письма подписки уходят, а черновики рассылок не создаются («Sender is invalid»).
4. Settings → **SMTP & API** → API Keys → создать ключ `jojoing-worker`.
   Ключ показывают один раз. Никому его не присылать, в том числе в чат.

## 3. Воркер в Cloudflare

1. Workers & Pages → Create → Worker, имя `jojoing-newsletter`, Deploy.
2. Edit code: удалить всё, вставить `newsletter-worker.js`, Deploy.
3. Settings → Variables and Secrets → Add: тип **Secret**, имя
   `BREVO_API_KEY`, значение — ключ из Brevo. Deploy.
4. Settings → Domains & Routes → Add → Route: зона `jojoing.com`, адрес
   `jojoing.com/api/newsletter*`.

Проверка: https://jojoing.com/api/newsletter отвечает `{"ok":true,"ready":true}`.
`"ready":false` — нет ключа; страница 404 — нет маршрута.

## 4. Сайт

`js/config.js` → `newsletter: "/api/newsletter"`. Выкладывать после шага 3:
пока воркера нет, форма отвечает ошибкой. Пустая строка убирает подписку с сайта.

После выкладки подпишитесь сами. Письма нет: Brevo → Transactional → Logs и
Cloudflare → воркер → Logs. Ошибка `401 … unrecognised IP address`: Brevo →
Settings → Security → Authorized IPs → Deactivate for API (у воркера и GitHub нет
постоянного адреса).

## 5. Письма раз в месяц

Тексты: `tools/newsletter/letters.mjs`. Один раз добавить ключ и в GitHub:
Settings → Secrets and variables → Actions → New repository secret,
`BREVO_API_KEY` (лучше второй ключ Brevo, `jojoing-github`).

Дальше каждый раз: GitHub → Actions → **Newsletter drafts** → Run workflow →
имя письма. В Brevo → Campaigns появятся черновики, по одному на язык.
Проверить, отправить себе пробное, нажать Send. Само ничего не отправляется.
Язык без подписчиков пропускается: Brevo не создаёт рассылку на пустой список. Когда
подписчики появятся, запустить ещё раз: добавятся только недостающие языки. Чтобы
пересоздать черновик с новым текстом, сначала удалить старый в Brevo.

| Имя | Письмо | Когда |
|---|---|---|
| `2027-01` | первое: конкурс и три истории | начало января 2027 |
| `contest-last-days` | последние дни приёма | 27–29 января |
| `contest-results` | итоги (заполнить) | 10 февраля |
| `month` | шаблон ежемесячного (заполнить) | раз в месяц |
| `announcement` | важная новость (заполнить) | по случаю |
| `book` | книга, с пометкой «Реклама» | по желанию |
| `still-here` | тем, кто полгода не открывал | раз в полгода |
| `policy` | изменились правила (заполнить) | по случаю |

Пока в письме есть пропуски `[[…]]`, черновик не создаётся. `still-here` перед
отправкой направить на сегмент «не открывали 6 месяцев», а не на весь список.

Страница отписки Brevo по умолчанию на английском. Свою для каждого языка можно
сделать в Settings → Campaigns → Unsubscribe pages, а её номер (24 знака из
адреса) вписать в `LEAVE_PAGES` в `tools/newsletter/build.mjs`.

**Реклама.** Закон Израиля требует в рекламном письме слово «реклама», имя, адрес
и контакт отправителя и способ отказаться. Поэтому в обычные письма не ставить
продажу книги и просьбы о деньгах, а отдельное письмо о книге помечено. Почтового
адреса в подвале нет: перед отправкой `book` решить, какой указать.

## 6. Письма аккаунта (Firebase через Brevo)

Подтверждение почты, сброс пароля и смену адреса составляет Firebase на языке
сайта, а отправляет Brevo. Код сайта для этого не меняется.

1. Brevo → Settings → **SMTP & API** → вкладка **SMTP** → Generate a new SMTP key:
   имя `jojoing-firebase`, вариант Standard, без срока действия. Скопировать ключ
   и SMTP login с той же вкладки. Это не ключ API от воркера.
2. Firebase Console → Authentication → **Templates** → **SMTP settings** → Enable:

| Поле | Значение |
|---|---|
| Sender address | `news@jojoing.com` |
| SMTP server host | `smtp-relay.brevo.com` |
| Port | `587` |
| Username | SMTP login из Brevo |
| Password | SMTP-ключ |
| Security mode | STARTTLS |

3. Templates → карандаш: Sender name `JoJo ING`, Reply-to `news@jojoing.com`;
   Action URL оставить стандартным: 28.12.2026 консоль не приняла
   `https://jojoing.com/__/auth/action` («An error occurred updating action URL»). Project settings → General →
   Public-facing name: `JoJo ING`. Тексты писем не менять: готовые Firebase переводит сам.
4. Проверка: сбросить пароль на сайте и зарегистрировать новый адрес. Письма видны
   в Brevo → Transactional → Logs.

Что помнить:

- 300 писем в день общие с рассылкой. Сверх лимита Brevo ставит в очередь до 1000
  служебных писем, остальные теряются. Большую рассылку не слать в день наплыва.
- Brevo отключает SMTP-ключ, если 90 дней не было ни одного письма.
- Brevo подменяет ссылки в письмах на свои, для учёта переходов. На бесплатном тарифе
  выключателя нет, можно попросить поддержку.
- `535` в проверке: вставлен ключ API вместо SMTP или неверный login. Письма не уходят
  из-за IP: Brevo → Settings → Security → Authorized IPs → Deactivate for SMTP.
- Откат: выключить Enable в SMTP settings, и письма снова шлёт Firebase.
