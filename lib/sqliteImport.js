// One-time import of the old SQLite database (data/tracker.db) into Postgres.
// Runs automatically on startup when Postgres has no projects yet and the SQLite file exists;
// also available as `npm run db:import-sqlite [path] [--force]`. The SQLite file is never modified.
const fs = require('node:fs');
const path = require('node:path');

// Parents before children, so foreign keys hold.
const TABLES = ['settings', 'tracked_models', 'catalog_seen', 'projects', 'questions', 'runs', 'responses',
  'insights', 'actions', 'action_notes', 'notifications', 'feedback'];
const DEFAULT_PATH = path.join(__dirname, '..', 'data', 'tracker.db');
const BATCH = 500;

async function pgColumns(db, table) {
  return (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=?`, [table])).rows.map((r) => r.column_name);
}

/** Copy every table. Returns {table: rowCount}. */
async function importSqlite(db, file = DEFAULT_PATH, { force = false, log = () => {} } = {}) {
  if (!fs.existsSync(/*turbopackIgnore: true*/ file)) throw new Error(`No SQLite database at ${file}`);
  const { DatabaseSync } = require('node:sqlite');
  const src = new DatabaseSync(file, { readOnly: true });
  const existing = (await db.prepare('SELECT COUNT(*) n FROM projects').get()).n;
  if (existing && !force) throw new Error(`Postgres already has ${existing} project(s). Use --force to replace everything.`);

  const counts = {};
  await db.tx(async () => {
    if (force) await db.exec(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
    const have = new Set(src.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all().map((t) => t.name));
    for (const table of TABLES) {
      if (!have.has(table)) { counts[table] = 0; continue; }
      const srcCols = src.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
      const dst = new Set(await pgColumns(db, table));
      const cols = srcCols.filter((c) => dst.has(c));
      const rows = src.prepare(`SELECT ${cols.join(',')} FROM ${table}`).all();
      for (let i = 0; i < rows.length; i += BATCH) {
        const chunk = rows.slice(i, i + BATCH);
        const values = chunk.map((_, r) => `(${cols.map((__, c) => `$${r * cols.length + c + 1}`).join(',')})`).join(',');
        const params = chunk.flatMap((row) => cols.map((c) => (row[c] === '' && /(_at|first_seen)$/.test(c) ? null : row[c])));
        await db.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${values.replace(/\$\d+/g, '?')} ON CONFLICT DO NOTHING`, params);
      }
      counts[table] = rows.length;
      log(`  ${table}: ${rows.length}`);
      // keep identity sequences ahead of the imported ids
      if (dst.has('id') && !['tracked_models', 'catalog_seen'].includes(table)) {
        await db.exec(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM ${table}), 1), (SELECT COUNT(*) > 0 FROM ${table}))`);
      }
    }
    await db.setSetting('sqlite_imported_at', new Date().toISOString());
    await db.setSetting('sqlite_imported_from', file);
  });
  src.close();
  return counts;
}

/** Startup hook: import once if Postgres is empty and an old SQLite file is present. */
async function autoImport(db, file = process.env.SQLITE_PATH || DEFAULT_PATH) {
  if (!fs.existsSync(/*turbopackIgnore: true*/ file)) return null;
  if (await db.getSetting('sqlite_imported_at')) return null;
  if ((await db.prepare('SELECT COUNT(*) n FROM projects').get()).n) return null;
  console.log(`Importing your existing data from ${file} into Postgres…`);
  const counts = await importSqlite(db, file, { log: console.log });
  console.log(`Imported ${counts.projects} project(s), ${counts.responses} answers. (The SQLite file was left as a backup.)`);
  return counts;
}

module.exports = { importSqlite, autoImport, TABLES };

if (require.main === module) {
  const db = require('./db');
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--')) || DEFAULT_PATH;
  (async () => {
    await db.init();
    const counts = await importSqlite(db, file, { force: args.includes('--force'), log: console.log });
    console.log('Done:', counts);
  })().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => db.close());
}
