# Qadam — информатика 1–11 классов и ҰБТ в Telegram

Telegram Mini App + бот на Telegram Serverless. Русский и казахский язык.

## Что внутри
- `webapp/` — само приложение (выкладывается на Vercel как статика).
- `api/ask.js` — помощник Пикс (Gemini) на Vercel. Нужны переменные `BOT_TOKEN` и `GEMINI_API_KEY`.
- `tgcloud/` — бот для Telegram Serverless (вставляется в BotFather → Serverless; см. `tgcloud/`).
- `content.py`, `curriculum.py`, `ubt.py` — тексты уроков; `webapp_server.py` собирает из них `webapp/content.js`.
- `branding/` — логотип (`qadam-logo.svg`, PNG 1024 для аватара бота).

## Новое по сравнению с первой версией
- **Блиц** — 60 секунд на максимум вопросов; серия из 5 верных добавляет 3 секунды, ошибка отнимает 5. Рекорд хранится в Telegram Cloud Storage.
- **Цель недели** — календарь активности по дням и настраиваемая цель (3/4/5/7 дней).
- **Поделиться** — результат Блица и пройденный урок можно отправить другу.

## Запуск
1. Vercel: новый проект из этого репозитория (Output Directory = `webapp`), переменные `BOT_TOKEN`, `GEMINI_API_KEY`.
2. В `webapp/config.js` впишите `bot: "username_бота"` (без @) для кнопки «Поделиться».
3. В `tgcloud/lib/ui.js` проверьте `APP` — адрес вашего сайта на Vercel.
4. BotFather: создайте бота, включите Serverless и вставьте файлы из `tgcloud/` (schema.js не нужен).

Иконки: Streamline Plump (CC BY 4.0).
