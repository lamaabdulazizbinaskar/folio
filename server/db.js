// Storage layer.
//
// One small async interface (all / get / run) over two engines:
//   - SQLite (default)  -> zero-setup local development and tests
//   - Postgres          -> used in production when DATABASE_URL is set
//
// All SQL in the app is written once, with `?` placeholders and portable
// types (TEXT ids, ISO-8601 TEXT timestamps, INTEGER version), so the same
// queries run on both engines. The Postgres adapter rewrites `?` to `$1..$n`.

import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id            TEXT PRIMARY KEY,
     email         TEXT NOT NULL UNIQUE,
     name          TEXT NOT NULL,
     password_hash TEXT NOT NULL,
     created_at    TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS documents (
     id         TEXT PRIMARY KEY,
     owner_id   TEXT NOT NULL REFERENCES users(id),
     title      TEXT NOT NULL,
     content    TEXT NOT NULL,
     version    INTEGER NOT NULL,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     updated_by TEXT REFERENCES users(id)
   )`,
  `CREATE TABLE IF NOT EXISTS document_shares (
     document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
     user_id     TEXT NOT NULL REFERENCES users(id),
     role        TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
     created_at  TEXT NOT NULL,
     PRIMARY KEY (document_id, user_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_shares_user ON document_shares(user_id)`,
];

function sqliteAdapter(file) {
  // Imported lazily so a Postgres-only deployment never loads the native module.
  return import('better-sqlite3').then(({ default: Database }) => {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    const db = new Database(file);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    return {
      kind: 'sqlite',
      async all(sql, params = []) { return db.prepare(sql).all(...params); },
      async get(sql, params = []) { return db.prepare(sql).get(...params); },
      async run(sql, params = []) { return { changes: db.prepare(sql).run(...params).changes }; },
      async exec(sql) { db.exec(sql); },
      async close() { db.close(); },
    };
  });
}

function toPgPlaceholders(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

function pgAdapter(pool) {
  return {
    kind: 'postgres',
    async all(sql, params = []) { return (await pool.query(toPgPlaceholders(sql), params)).rows; },
    async get(sql, params = []) { return (await pool.query(toPgPlaceholders(sql), params)).rows[0]; },
    async run(sql, params = []) { return { changes: (await pool.query(toPgPlaceholders(sql), params)).rowCount }; },
    async exec(sql) { await pool.query(sql); },
    async close() { await pool.end(); },
  };
}

/**
 * Open the database and make sure the schema exists.
 * @param {object} opts
 * @param {string} [opts.databaseUrl] postgres://... to use Postgres
 * @param {string} [opts.sqliteFile]  path to the SQLite file (or ':memory:')
 * @param {object} [opts.pgPool]      an existing pg Pool (used by tests)
 */
export async function openDb({ databaseUrl, sqliteFile = './data/folio.db', pgPool } = {}) {
  let db;
  if (pgPool) {
    db = pgAdapter(pgPool);
  } else if (databaseUrl && /^postgres(ql)?:\/\//.test(databaseUrl)) {
    const { default: pg } = await import('pg');
    db = pgAdapter(new pg.Pool({ connectionString: databaseUrl, max: 5 }));
  } else {
    db = await sqliteAdapter(sqliteFile);
  }
  for (const statement of SCHEMA) await db.exec(statement);
  return db;
}
