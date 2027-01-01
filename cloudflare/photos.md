# Фото профилей: настройка

Как это работает: браузер читателя вырезает из фото квадрат 320 × 320 и
отправляет его воркеру Cloudflare (`photos-worker.js`, адрес
`jojoing.com/api/photos`). Воркер проверяет App Check, вход на сайт и
подтверждённый email, стирает из файла всё, кроме самой картинки, и кладёт его в
закрытый бакет R2. Пока модератор не одобрит фото (`add.html#photos`), его видят
только автор и команда. Решения лежат в Firestore, `photos/{uid}`.

Секретов у воркера нет: кто модератор, он спрашивает у Firestore с токеном
самого человека.

## 1. Бакет R2

Cloudflare → **R2 Object Storage** → включить → **Create bucket**, имя
`jojoing-photos`. Публичный доступ (Public Development URL, Custom Domains) не включать.

Бесплатно каждый месяц: 10 ГБ, 1 млн записей и 10 млн чтений
(https://developers.cloudflare.com/r2/pricing/). Одно фото занимает 20–50 КБ.

## 2. Воркер

1. Workers & Pages → Create → Worker, имя `jojoing-photos`, Deploy.
2. Edit code: удалить всё, вставить `photos-worker.js`, Deploy.
3. Вкладка **Bindings** → Add binding → **R2 bucket**: Variable name `PHOTOS`
   (большими буквами), бакет `jojoing-photos`. Сохранить и выложить (Deploy).
4. Settings → Domains & Routes → Add → Route: зона `jojoing.com`, адрес
   `jojoing.com/api/photos*`.

Проверка: https://jojoing.com/api/photos отвечает `{"ok":true,"ready":true}`.
`"ready":false` — нет привязки `PHOTOS`; страница 404 — нет маршрута.

## 3. Сайт

1. `js/config.js` → `photos: "/api/photos"`. Выкладывать после шага 2: пока воркера
   нет, отправка фото отвечает ошибкой. Пустая строка убирает загрузку с сайта.
2. Сразу после выкладки опубликовать `firestore.rules` в Firebase Console.
3. Проверить самому: загрузить фото, одобрить его в «Фото на проверку», открыть свой профиль.

Если что-то не так: Cloudflare → воркер → Logs. `Firestore admins: 403` — Firestore не
принял токен App Check или входа. `keys: …` — не открылись ключи Google.

## Что помнить

- После правки `photos-worker.js` вставить его в Cloudflare заново.
- У Workers Free 100 000 запросов в день на все воркеры; показ одного фото — один запрос,
  дальше сутки оно берётся из кэша браузера.
- Убранное фото удаляется из R2 сразу, но в браузере того, кто его уже видел, копия может лежать
  до суток.
- Фото из Google лежит у Google и появляется без проверки. Модератор может убрать и его: тогда этот
  читатель больше не сможет поставить фото из Google.
