// Postgres storage (node-postgres). Connection: DATABASE_URL, default = the docker-compose database.
//
// The API mirrors the old node:sqlite one so call sites only gained `await`:
//   await db.prepare(sql).get(...args) / .all(...args) / .run(...args) → { changes, lastInsertRowid }
// `?` placeholders are converted to $1..$n. INSERTs get `RETURNING *` so lastInsertRowid works.
// Timestamps are timestamptz in the DB but come back as 'YYYY-MM-DD HH:MM:SS' UTC strings (what the app always used),
// and COUNT/SUM bigints come back as JS numbers.
const { AsyncLocalStorage } = require('node:async_hooks');
const pg = require('pg');

const DATABASE_URL = process.env.DATABASE_URL || 'postgres://mentionmoth:mentionmoth@127.0.0.1:5433/mentionmoth';
// Hosted Postgres (Neon on Vercel) gives a pooled URL (PgBouncer, transaction mode) plus a direct one.
// The pooler rejects startup `options` and can't hold session advisory locks, so migrations use the direct URL.
const DIRECT_URL = process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING || DATABASE_URL;
const isPooled = (url) => /-pooler\./.test(url) || /pgbouncer=true/.test(url);
/** Session settings for a direct connection; pooled connections rely on the database default (set to UTC by migration 2). */
const sessionOptions = (url) => (isPooled(url) ? {} : { options: '-c timezone=UTC' });

const pad = (n) => String(n).padStart(2, '0');
const fmtTs = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
const types = {
  getTypeParser(oid, format) {
    if (oid === 1184 || oid === 1114) return (v) => (v == null ? v : fmtTs(new Date(oid === 1114 ? `${v.replace(' ', 'T')}Z` : v)));
    if (oid === 20) return (v) => (v == null ? v : Number(v));      // int8 (COUNT, SUM of ints)
    if (oid === 1700) return (v) => (v == null ? v : Number(v));    // numeric (AVG, ROUND)
    return pg.types.getTypeParser(oid, format);
  },
};

// One pool per process, even when several Next.js bundles load this module or it hot-reloads.
const pool = (globalThis.__mmPool ||= (() => {
  const p = new pg.Pool({ connectionString: DATABASE_URL, max: Number(process.env.PG_POOL_MAX || (process.env.VERCEL ? 3 : 10)), types, ...sessionOptions(DATABASE_URL) });
  p.on('error', (e) => console.error('[db] idle client error:', e.message));
  return p;
})());

// Inside db.tx(), queries from the same async call chain use the transaction's client.
const txStore = (globalThis.__mmTx ||= new AsyncLocalStorage());
const runner = () => txStore.getStore() || pool;

/** `?` → `$n`, skipping quoted strings. */
function toPg(sql) {
  let n = 0, out = '', q = null;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (q) { out += c; if (c === q) q = null; continue; }
    if (c === "'" || c === '"') { q = c; out += c; continue; }
    out += c === '?' ? `$${++n}` : c;
  }
  return out;
}
const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

async function query(sql, params = []) {
  try {
    return await runner().query(toPg(sql), params.map(norm));
  } catch (e) {
    e.message = `${e.message}\n  SQL: ${sql.replace(/\s+/g, ' ').slice(0, 300)}`;
    throw e;
  }
}

function prepare(sql) {
  const isInsert = /^\s*INSERT\b/i.test(sql) && !/\bRETURNING\b/i.test(sql);
  return {
    get: async (...args) => (await query(sql, args)).rows[0],
    all: async (...args) => (await query(sql, args)).rows,
    run: async (...args) => {
      const r = await query(isInsert ? `${sql} RETURNING *` : sql, args);
      return { changes: r.rowCount, lastInsertRowid: r.rows?.[0]?.id ?? null };
    },
  };
}

/** New id for an id from before migration 10 (numbers), or the id unchanged. */
async function currentId(table, id) {
  if (id == null || !/^\d+$/.test(String(id))) return id;
  const r = (await pool.query('SELECT new_id FROM legacy_ids WHERE table_name=$1 AND old_id=$2', [table, Number(id)]).catch(() => ({ rows: [] }))).rows[0];
  return r ? r.new_id : id;
}

const db = {
  currentId,
  pool,
  url: DATABASE_URL,
  directUrl: DIRECT_URL,
  /** A standalone client on the direct (unpooled) connection, for migrations. Caller must end() it. */
  directClient: async () => { const c = new pg.Client({ connectionString: DIRECT_URL, types, ...sessionOptions(DIRECT_URL) }); await c.connect(); return c; },
  isPooled,
  prepare,
  query,
  exec: (sql) => runner().query(sql),
  /** Run fn inside a transaction; nested calls join the outer one. */
  async tx(fn) {
    if (txStore.getStore()) return fn();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const out = await txStore.run(client, fn);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally { client.release(); }
  },
  getSetting: async (key) => (await prepare('SELECT value FROM settings WHERE key=?').get(key))?.value ?? null,
  setSetting: async (key, value) => {
    if (value == null || value === '') await prepare('DELETE FROM settings WHERE key=?').run(key);
    else await prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT (key) DO UPDATE SET value=excluded.value, updated_at=now()`).run(key, String(value));
  },
  json: (s, fallback) => { try { return s == null || s === '' ? fallback : JSON.parse(s); } catch { return fallback; } },
  notify: (projectId, level, title, body = '', link = '') =>
    prepare('INSERT INTO notifications (project_id, level, title, body, link) VALUES (?,?,?,?,?)').run(projectId, level, title, body, link),
  init: () => require('./schema').migrate(db),
  close: async () => { await pool.end(); if (globalThis.__mmPool === pool) delete globalThis.__mmPool; },
};

module.exports = db;
