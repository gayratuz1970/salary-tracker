require('dotenv/config');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { createClient: createWebClient } = require('@libsql/client/web');

const DEFAULT_CATEGORIES = {
  income: ['Зарплата', 'Подработка', 'Премия', 'Подарки', 'Инвестиции', 'Прочее'],
  expense: [
    'Подписки',
    'Коммуналка',
    'Продукты',
    'Аренда',
    'Транспорт',
    'Здоровье',
    'Развлечения',
    'Одежда',
    'Прочее'
  ]
};

const DATA_DIR = path.join(__dirname, 'data');
const LOCAL_DB_PATH = path.join(DATA_DIR, 'finance.db');
const DEFAULT_LOCAL_URL = `file:${LOCAL_DB_PATH.replace(/\\/g, '/')}`;

const configuredUrl = process.env.TURSO_DATABASE_URL?.trim() || '';
const databaseUrl = configuredUrl || (process.env.VERCEL ? '' : DEFAULT_LOCAL_URL);
const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
const isLocalFile = databaseUrl.startsWith('file:');

let clientInstance = null;

function getClient() {
  if (clientInstance) return clientInstance;

  if (!databaseUrl) {
    throw new Error(
      'База данных не настроена: добавьте TURSO_DATABASE_URL и TURSO_AUTH_TOKEN в Environment Variables проекта на Vercel.'
    );
  }

  if (isLocalFile) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const dynamicRequire = createRequire(__filename);
    const { createClient: createNodeClient } = dynamicRequire('@libsql/' + 'client');
    clientInstance = createNodeClient({ url: databaseUrl, authToken });
  } else {
    clientInstance = createWebClient({ url: databaseUrl, authToken });
  }

  return clientInstance;
}

const db = {
  execute(...args) {
    return getClient().execute(...args);
  },
  transaction(...args) {
    return getClient().transaction(...args);
  }
};

async function runInTransaction(fn) {
  const tx = await db.transaction('write');
  try {
    const result = await fn(tx);
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

async function seedDefaultCategoriesForUser(userId, executor = db) {
  for (const type of ['income', 'expense']) {
    for (const name of DEFAULT_CATEGORIES[type]) {
      await executor.execute({
        sql: 'INSERT OR IGNORE INTO categories (user_id, type, name) VALUES (?, ?, ?)',
        args: [userId, type, name]
      });
    }
  }
}

async function hasColumn(tableName, columnName) {
  const res = await db.execute(`PRAGMA table_info(${tableName})`);
  return res.rows.some((row) => row.name === columnName);
}

async function migrateExistingTables() {
  const catInfo = await db.execute('PRAGMA table_info(categories)');
  if (catInfo.rows.length > 0 && !(await hasColumn('categories', 'user_id'))) {
    await db.execute('DROP TABLE categories');
  }

  const txInfo = await db.execute('PRAGMA table_info(transactions)');
  if (txInfo.rows.length > 0 && !(await hasColumn('transactions', 'user_id'))) {
    await db.execute("ALTER TABLE transactions ADD COLUMN user_id TEXT NOT NULL DEFAULT ''");
  }
}

let initPromise = null;

async function initDb() {
  if (!initPromise) {
    initPromise = (async () => {
      getClient();
      if (isLocalFile) {
        await db.execute('PRAGMA journal_mode = WAL');
      }
      await db.execute('PRAGMA foreign_keys = ON');

      await db.execute(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          expires_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        )
      `);

      await migrateExistingTables();

      await db.execute(`
        CREATE TABLE IF NOT EXISTS categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
          name TEXT NOT NULL,
          UNIQUE(user_id, type, name)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS transactions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
          amount REAL NOT NULL CHECK (amount > 0),
          category TEXT NOT NULL,
          date TEXT NOT NULL,
          comment TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL
        )
      `);

      await db.execute(
        'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id)'
      );
      await db.execute(
        'CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions (user_id, date DESC, created_at DESC)'
      );
      await db.execute(
        'CREATE INDEX IF NOT EXISTS idx_transactions_user_type_category ON transactions (user_id, type, category)'
      );
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

module.exports = {
  db,
  databaseUrl,
  isLocalFile,
  DEFAULT_CATEGORIES,
  runInTransaction,
  seedDefaultCategoriesForUser,
  initDb
};
