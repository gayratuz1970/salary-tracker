# Finance Tracker

Учёт личных финансов на Node.js (Express), Turso (libSQL) и чистом JS/HTML/CSS с регистрацией и авторизацией пользователей.

## Ссылки

- **Демо на Vercel:** https://fast-pearl-2z45y43.tmp.now
- **Репозиторий GitHub:** https://github.com/gayratuz1970/salary-tracker

## Переменные окружения

Скопируйте `.env.example` в `.env` и задайте параметры подключения к Turso:

```env
TURSO_DATABASE_URL=libsql://<ваша-бд>.turso.io
TURSO_AUTH_TOKEN=<ваш-токен>
PORT=3000
```

Для работы на Vercel добавьте `TURSO_DATABASE_URL` и `TURSO_AUTH_TOKEN` в **Project Settings → Environment Variables**.

## Локальный запуск

```bash
npm install
npm start
```
