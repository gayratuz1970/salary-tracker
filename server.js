const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const {
  db,
  databaseUrl,
  isLocalFile,
  DEFAULT_CATEGORIES,
  runInTransaction,
  seedDefaultCategoriesForUser,
  initDb
} = require('./db');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SESSION_COOKIE = 'ft_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

app.use(express.json({ limit: '2mb' }));

app.use('/api', async (_req, _res, next) => {
  try {
    await initDb();
    next();
  } catch (err) {
    next(err);
  }
});

// Отдаём только клиентские файлы, без доступа к db.js / server.js / data/
const PUBLIC_FILES = new Set([
  '/',
  '/index.html',
  '/transactions.html',
  '/analytics.html',
  '/styles.css',
  '/app.js'
]);

app.get(Array.from(PUBLIC_FILES), (req, res) => {
  const file = req.path === '/' ? 'index.html' : req.path.slice(1);
  res.sendFile(path.join(__dirname, file));
});

/* ================= Валидация ================= */

function isValidType(type) {
  return type === 'income' || type === 'expense';
}

function validateAmount(value) {
  const num = Number(value);
  if (value === '' || value === null || value === undefined || Number.isNaN(num)) {
    return { error: 'Введите сумму' };
  }
  if (!Number.isFinite(num) || num <= 0) {
    return { error: 'Сумма должна быть больше 0' };
  }
  return { value: Math.round(num * 100) / 100 };
}

function validateDate(value) {
  if (!value || typeof value !== 'string') {
    return { error: 'Укажите дату' };
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return { error: 'Некорректный формат даты' };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dateObj = new Date(year, month - 1, day);
  if (
    dateObj.getFullYear() !== year ||
    dateObj.getMonth() !== month - 1 ||
    dateObj.getDate() !== day
  ) {
    return { error: 'Некорректная дата' };
  }
  return { value };
}

function validateTransactionPayload(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Некорректное тело запроса' };
  }
  if (!isValidType(body.type)) {
    return { error: 'Некорректный тип транзакции' };
  }

  const amountRes = validateAmount(body.amount);
  if (amountRes.error) return { error: amountRes.error };

  const category = typeof body.category === 'string' ? body.category.trim() : '';
  if (!category || category.length > 40) {
    return { error: 'Выберите корректную категорию' };
  }

  const dateRes = validateDate(body.date);
  if (dateRes.error) return { error: dateRes.error };

  const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 100) : '';

  return {
    data: {
      type: body.type,
      amount: amountRes.value,
      category,
      date: dateRes.value,
      comment
    }
  };
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function setSessionCookie(res, sessionId) {
  res.cookie(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS
  });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/'
  });
}

async function createSession(userId) {
  const id = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  await db.execute({
    sql: 'INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
    args: [id, userId, expiresAt, now]
  });
  return id;
}

async function getSessionUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies[SESSION_COOKIE];
  if (!sessionId) return null;

  const { rows } = await db.execute({
    sql: `SELECT u.id, u.email, u.name, s.expires_at
          FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.id = ?`,
    args: [sessionId]
  });

  const row = rows[0];
  if (!row) return null;

  if (Number(row.expires_at) <= Date.now()) {
    await db.execute({ sql: 'DELETE FROM sessions WHERE id = ?', args: [sessionId] });
    return null;
  }

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    sessionId
  };
}

async function requireAuth(req, res, next) {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }
  req.user = user;
  next();
}

function validateAuthEmail(rawEmail) {
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  if (!email || email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Введите корректный email' };
  }
  return { value: email };
}

function mapTransactionRow(row) {
  return {
    id: row.id,
    type: row.type,
    amount: Number(row.amount),
    category: row.category,
    date: row.date,
    comment: row.comment,
    createdAt: Number(row.created_at)
  };
}

async function getAllCategories(userId) {
  const { rows } = await db.execute({
    sql: 'SELECT type, name FROM categories WHERE user_id = ? ORDER BY id ASC',
    args: [userId]
  });
  const result = { income: [], expense: [] };
  for (const row of rows) {
    if (result[row.type]) {
      result[row.type].push(row.name);
    }
  }
  return result;
}

async function getAllTransactions(userId) {
  const { rows } = await db.execute({
    sql: 'SELECT id, type, amount, category, date, comment, created_at FROM transactions WHERE user_id = ? ORDER BY date DESC, created_at DESC',
    args: [userId]
  });
  return rows.map(mapTransactionRow);
}

/* ================= API: Health ================= */

app.get('/api/health', async (_req, res) => {
  await db.execute('SELECT 1');
  res.json({ ok: true, database: isLocalFile ? 'local' : 'turso' });
});

/* ================= API: Авторизация ================= */

app.get('/api/auth/me', async (req, res) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.json({ user: null });
  }
  res.json({ user: { id: user.id, email: user.email, name: user.name } });
});

app.post('/api/auth/register', async (req, res) => {
  const { name: rawName, email: rawEmail, password } = req.body || {};
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name || name.length > 60) {
    return res.status(400).json({ error: 'Введите имя (до 60 символов)' });
  }

  const emailRes = validateAuthEmail(rawEmail);
  if (emailRes.error) {
    return res.status(400).json({ error: emailRes.error });
  }

  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    return res.status(400).json({ error: 'Пароль должен содержать от 6 до 128 символов' });
  }

  const existing = await db.execute({
    sql: 'SELECT id FROM users WHERE email = ?',
    args: [emailRes.value]
  });
  if (existing.rows.length > 0) {
    return res.status(409).json({ error: 'Пользователь с таким email уже существует' });
  }

  const userId = crypto.randomUUID();
  const passwordHash = hashPassword(password);
  const createdAt = Date.now();

  await runInTransaction(async (tx) => {
    await tx.execute({
      sql: 'INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
      args: [userId, emailRes.value, name, passwordHash, createdAt]
    });
    await seedDefaultCategoriesForUser(userId, tx);
  });

  const sessionId = await createSession(userId);
  setSessionCookie(res, sessionId);

  res.status(201).json({
    user: { id: userId, email: emailRes.value, name }
  });
});

app.post('/api/auth/login', async (req, res) => {
  const { email: rawEmail, password } = req.body || {};
  const emailRes = validateAuthEmail(rawEmail);
  if (emailRes.error || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Введите email и пароль' });
  }

  const { rows } = await db.execute({
    sql: 'SELECT id, email, name, password_hash FROM users WHERE email = ?',
    args: [emailRes.value]
  });
  const user = rows[0];

  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Неверный email или пароль' });
  }

  const sessionId = await createSession(user.id);
  setSessionCookie(res, sessionId);

  res.json({
    user: { id: user.id, email: user.email, name: user.name }
  });
});

app.post('/api/auth/logout', async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies[SESSION_COOKIE];
  if (sessionId) {
    await db.execute({ sql: 'DELETE FROM sessions WHERE id = ?', args: [sessionId] });
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

/* ================= API: Транзакции ================= */

app.get('/api/transactions', requireAuth, async (req, res) => {
  res.json({ transactions: await getAllTransactions(req.user.id) });
});

app.post('/api/transactions', requireAuth, async (req, res) => {
  const parsed = validateTransactionPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }

  const { type, amount, category, date, comment } = parsed.data;
  const id = crypto.randomUUID();
  const createdAt = Date.now();

  await db.execute({
    sql: 'INSERT INTO transactions (id, user_id, type, amount, category, date, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    args: [id, req.user.id, type, amount, category, date, comment, createdAt]
  });

  res.status(201).json({
    transaction: { id, type, amount, category, date, comment, createdAt }
  });
});

app.put('/api/transactions/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const existingRes = await db.execute({
    sql: 'SELECT id, created_at FROM transactions WHERE id = ? AND user_id = ?',
    args: [id, req.user.id]
  });
  const existing = existingRes.rows[0];
  if (!existing) {
    return res.status(404).json({ error: 'Транзакция не найдена' });
  }

  const parsed = validateTransactionPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }

  const { type, amount, category, date, comment } = parsed.data;
  await db.execute({
    sql: 'UPDATE transactions SET type = ?, amount = ?, category = ?, date = ?, comment = ? WHERE id = ? AND user_id = ?',
    args: [type, amount, category, date, comment, id, req.user.id]
  });

  res.json({
    transaction: {
      id,
      type,
      amount,
      category,
      date,
      comment,
      createdAt: Number(existing.created_at)
    }
  });
});

app.delete('/api/transactions/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const info = await db.execute({
    sql: 'DELETE FROM transactions WHERE id = ? AND user_id = ?',
    args: [id, req.user.id]
  });
  if (info.rowsAffected === 0) {
    return res.status(404).json({ error: 'Транзакция не найдена' });
  }
  res.json({ ok: true });
});

/* ================= API: Категории ================= */

app.get('/api/categories', requireAuth, async (req, res) => {
  res.json({ categories: await getAllCategories(req.user.id) });
});

app.post('/api/categories', requireAuth, async (req, res) => {
  const { type, name: rawName } = req.body || {};
  if (!isValidType(type)) {
    return res.status(400).json({ error: 'Некорректный тип категории' });
  }
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name) {
    return res.status(400).json({ error: 'Введите название категории' });
  }
  if (name.length > 40) {
    return res.status(400).json({ error: 'Название категории не должно превышать 40 символов' });
  }

  const existing = await db.execute({
    sql: 'SELECT name FROM categories WHERE user_id = ? AND type = ?',
    args: [req.user.id, type]
  });
  const exists = existing.rows.some((row) => row.name.toLowerCase() === name.toLowerCase());
  if (exists) {
    return res.status(409).json({ error: 'Такая категория уже существует' });
  }

  await db.execute({
    sql: 'INSERT INTO categories (user_id, type, name) VALUES (?, ?, ?)',
    args: [req.user.id, type, name]
  });
  res.status(201).json({ categories: await getAllCategories(req.user.id) });
});

app.put('/api/categories', requireAuth, async (req, res) => {
  const { type, oldName, newName: rawNewName } = req.body || {};
  if (!isValidType(type) || typeof oldName !== 'string' || !oldName.trim()) {
    return res.status(400).json({ error: 'Некорректные параметры переименования' });
  }

  const newName = typeof rawNewName === 'string' ? rawNewName.trim() : '';
  if (!newName) {
    return res.status(400).json({ error: 'Название категории не может быть пустым' });
  }
  if (newName.length > 40) {
    return res.status(400).json({ error: 'Название категории не должно превышать 40 символов' });
  }

  const listRes = await db.execute({
    sql: 'SELECT name FROM categories WHERE user_id = ? AND type = ?',
    args: [req.user.id, type]
  });
  const list = listRes.rows;
  if (!list.some((row) => row.name === oldName)) {
    return res.status(404).json({ error: 'Категория не найдена' });
  }

  if (oldName !== newName) {
    const duplicate = list.some(
      (row) => row.name !== oldName && row.name.toLowerCase() === newName.toLowerCase()
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Категория с таким названием уже существует' });
    }

    await runInTransaction(async (tx) => {
      await tx.execute({
        sql: 'UPDATE categories SET name = ? WHERE user_id = ? AND type = ? AND name = ?',
        args: [newName, req.user.id, type, oldName]
      });
      await tx.execute({
        sql: 'UPDATE transactions SET category = ? WHERE user_id = ? AND type = ? AND category = ?',
        args: [newName, req.user.id, type, oldName]
      });
    });
  }

  res.json({ categories: await getAllCategories(req.user.id) });
});

app.delete('/api/categories', requireAuth, async (req, res) => {
  const { type, name } = req.body || {};
  if (!isValidType(type) || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Некорректные параметры удаления' });
  }

  const linked = await db.execute({
    sql: 'SELECT 1 FROM transactions WHERE user_id = ? AND type = ? AND category = ? LIMIT 1',
    args: [req.user.id, type, name]
  });
  if (linked.rows.length > 0) {
    return res.status(409).json({ error: 'Нельзя удалить: есть связанные транзакции' });
  }

  const info = await db.execute({
    sql: 'DELETE FROM categories WHERE user_id = ? AND type = ? AND name = ?',
    args: [req.user.id, type, name]
  });
  if (info.rowsAffected === 0) {
    return res.status(404).json({ error: 'Категория не найдена' });
  }

  res.json({ categories: await getAllCategories(req.user.id) });
});

/* ================= API: Экспорт / Импорт / Сброс ================= */

app.get('/api/export', requireAuth, async (req, res) => {
  res.json({
    exportedAt: new Date().toISOString(),
    version: 1,
    categories: await getAllCategories(req.user.id),
    transactions: await getAllTransactions(req.user.id)
  });
});

app.post('/api/import', requireAuth, async (req, res) => {
  const parsed = req.body;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.transactions)) {
    return res.status(400).json({ error: 'Файл не содержит список транзакций' });
  }

  const validTransactions = [];
  for (const tx of parsed.transactions) {
    const check = validateTransactionPayload(tx);
    if (check.error) {
      return res.status(400).json({ error: `Некорректная транзакция: ${check.error}` });
    }
    validTransactions.push({
      id: typeof tx.id === 'string' && tx.id.trim() ? tx.id.trim() : crypto.randomUUID(),
      ...check.data,
      createdAt:
        typeof tx.createdAt === 'number' && Number.isFinite(tx.createdAt)
          ? tx.createdAt
          : Date.now()
    });
  }

  const hasCategories =
    parsed.categories &&
    typeof parsed.categories === 'object' &&
    Array.isArray(parsed.categories.income) &&
    Array.isArray(parsed.categories.expense);

  const nextCategories = hasCategories
    ? {
        income: Array.from(
          new Set(
            parsed.categories.income
              .filter((c) => typeof c === 'string')
              .map((c) => c.trim())
              .filter(Boolean)
          )
        ),
        expense: Array.from(
          new Set(
            parsed.categories.expense
              .filter((c) => typeof c === 'string')
              .map((c) => c.trim())
              .filter(Boolean)
          )
        )
      }
    : {
        income: [...DEFAULT_CATEGORIES.income],
        expense: [...DEFAULT_CATEGORIES.expense]
      };

  await runInTransaction(async (tx) => {
    await tx.execute({ sql: 'DELETE FROM transactions WHERE user_id = ?', args: [req.user.id] });
    await tx.execute({ sql: 'DELETE FROM categories WHERE user_id = ?', args: [req.user.id] });

    for (const type of ['income', 'expense']) {
      for (const name of nextCategories[type]) {
        await tx.execute({
          sql: 'INSERT OR IGNORE INTO categories (user_id, type, name) VALUES (?, ?, ?)',
          args: [req.user.id, type, name]
        });
      }
    }

    for (const item of validTransactions) {
      await tx.execute({
        sql: 'INSERT INTO transactions (id, user_id, type, amount, category, date, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        args: [item.id, req.user.id, item.type, item.amount, item.category, item.date, item.comment, item.createdAt]
      });
    }
  });

  res.json({
    categories: await getAllCategories(req.user.id),
    transactions: await getAllTransactions(req.user.id)
  });
});

app.post('/api/reset', requireAuth, async (req, res) => {
  await runInTransaction(async (tx) => {
    await tx.execute({ sql: 'DELETE FROM transactions WHERE user_id = ?', args: [req.user.id] });
    await tx.execute({ sql: 'DELETE FROM categories WHERE user_id = ?', args: [req.user.id] });
    await seedDefaultCategoriesForUser(req.user.id, tx);
  });

  res.json({
    categories: await getAllCategories(req.user.id),
    transactions: []
  });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

async function startServer() {
  await initDb();
  return new Promise((resolve) => {
    const server = app.listen(PORT, () => {
      const target = isLocalFile ? `local (${databaseUrl})` : 'Turso';
      console.log(`Finance Tracker server running at http://localhost:${PORT} [DB: ${target}]`);
      resolve(server);
    });
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

app.startServer = startServer;

module.exports = app;
