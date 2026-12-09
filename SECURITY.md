# Security policy / Безопасность

## Reporting a vulnerability / Как сообщить об уязвимости

**Please do not open a public issue for a security problem.**
Report it privately through GitHub:
[Security → Report a vulnerability](https://github.com/JojokerFights/JojokerFights.github.io/security/advisories/new).
Only the maintainers see the report.

**Не создавайте публичный issue об уязвимости.** Сообщите о ней закрыто
через GitHub: вкладка **Security → Report a vulnerability** (ссылка выше).
Отчёт видят только владельцы репозитория.

Please include / Что указать:

- what is affected (a page of jojoing.com, the Firestore rules, sign-in…);
  что затронуто — страница jojoing.com, правила Firestore, вход и т. п.;
- steps to reproduce and what an attacker could do;
  как воспроизвести и что может сделать злоумышленник;
- your contact, if you want to be credited / ваш контакт, если хотите, чтобы вас упомянули.

## What to expect / Что будет дальше

- We reply within **7 days** / Ответим в течение **7 дней**.
- A confirmed problem is fixed as soon as possible; serious ones (access to
  other people's data, running scripts on the site) within days. We tell you
  when the fix is live.
  Подтверждённую проблему исправим как можно скорее, серьёзную (доступ к чужим
  данным, выполнение скриптов на сайте) — в течение нескольких дней, и сообщим,
  когда исправление будет на сайте.
- If we decide it is not a vulnerability, we explain why.
  Если решим, что это не уязвимость, объясним почему.

## Scope / Что входит

- The site https://jojoing.com and this repository: pages, scripts,
  `firestore.rules`.
  Сайт https://jojoing.com и этот репозиторий: страницы, скрипты, `firestore.rules`.
- Out of scope: Google Firebase, GitHub Pages and Cloudflare themselves —
  report those to their owners; denial-of-service and spam tests against the
  live site.
  Не входят: сами сервисы Google Firebase, GitHub Pages и Cloudflare (сообщайте
  их владельцам); нагрузочные атаки и рассылка спама на работающий сайт.

Only the current version of the site (the `Jojoing.com` branch) is supported.
Поддерживается только текущая версия сайта (ветка `Jojoing.com`).

Please test with your own account and do not access, change or delete other
readers' data. / Проверяйте на своём аккаунте и не трогайте данные других читателей.
