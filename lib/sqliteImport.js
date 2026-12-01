// One-time import of the old SQLite database (data/tracker.db) into Postgres.
// Runs automatically on startup when Postgres has no projects yet and the SQLite file exists;
// also available as `npm run db:import-sqlite [path] [--force]`. The SQLite file is never modified.
const fs = require('node:fs');
const path = require('node:path');
const { validOrgId } = require('./projectOwnership');

// Parents before children, so foreign keys hold.
const TABLES = ['settings', 'tracked_models', 'catalog_seen', 'projects', 'questions', 'runs', 'responses',
  'insights', 'actions', 'action_notes', 'notifications', 'feedback'];
const DEFAULT_PATH = path.join(__dirname, '..', 'data', 'tracker.db');
const BATCH = 500;

async function pgColumns(db, table) {
  return (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=?`, [table])).rows.map((r) => r.column_name);
}

/** {table: {column: referenced table}} for every single-column foreign key. */
async function foreignKeys(db) {
  const rows = (await db.query(`SELECT c.conrelid::regclass::text tbl, a.attname col, c.confrelid::regclass::text ref
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1`)).rows;
  const out = {};
  for (const r of rows) (out[r.tbl] ||= {})[r.col] = r.ref;
  (out.questions ||= {}).parent_id ||= 'questions'; // variants point at their parent question (no constraint)
  return out;
}

/** Copy every table. Returns {table: rowCount}. */
async function importSqlite(db, file = DEFAULT_PATH, { force = false, log = () => {}, organizationId = process.env.SQLITE_IMPORT_ORGANIZATION_ID } = {}) {
  if (!fs.existsSync(/*turbopackIgnore: true*/ file)) throw new Error(`No SQLite database at ${file}`);
  const { DatabaseSync } = require('node:sqlite');
  const src = new DatabaseSync(file, { readOnly: true });
  try {
    const existing = (await db.prepare('SELECT COUNT(*) n FROM projects').get()).n;
    if (existing && !force) throw new Error(`Postgres already has ${existing} project(s). Use --force to replace everything.`);

    const counts = {};
    await db.tx(async () => {
      const hasProjects = src.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='projects'").get()
        && src.prepare("SELECT 1 FROM projects LIMIT 1").get();
      if (hasProjects && (!validOrgId(organizationId)
        || !await db.prepare('SELECT id FROM owned_organizations WHERE id=? FOR KEY SHARE').get(organizationId))) {
        throw new Error('Set SQLITE_IMPORT_ORGANIZATION_ID to an existing MentionMoth organization before importing projects.');
      }
      if (force) await db.exec(`TRUNCATE ${TABLES.join(', ')}, legacy_ids RESTART IDENTITY CASCADE`);
      const have = new Set(src.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all().map((t) => t.name));
      // SQLite ids were integers; here most tables have prefixed text ids (prj_…). New ids are generated on insert and
      // every foreign key is rewritten through the old→new map, which is also kept in legacy_ids for old links.
      const prefixed = new Set((await db.prepare('SELECT table_name FROM id_prefixes').all()).map((r) => r.table_name));
      const fks = await foreignKeys(db);
      const idMap = {}; // table -> Map(oldId -> newId)
      const mapFk = (table, col, v) => {
        const target = fks[table]?.[col];
        if (v == null || !target || !prefixed.has(target)) return v;
        return idMap[target]?.get(Number(v)) ?? null;
      };
      for (const table of TABLES) {
        if (!have.has(table)) { counts[table] = 0; continue; }
        const srcCols = src.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
        const dst = new Set(await pgColumns(db, table));
        const cols = srcCols.filter((c) => dst.has(c) && (table !== 'projects' || c !== 'owned_organization_id'));
        const fix = (row, c) => (row[c] === '' && /(_at|first_seen)$/.test(c) ? null : row[c]);
        if (prefixed.has(table) && cols.includes('id')) {
          const rows = src.prepare(`SELECT ${cols.join(',')} FROM ${table} ORDER BY id`).all();
          const insCols = cols.filter((c) => c !== 'id');
          if (table === 'projects') insCols.push('owned_organization_id');
          const map = (idMap[table] = new Map());
          const selfRefs = insCols.filter((c) => fks[table]?.[c] === table);
          for (const row of rows) {
            const vals = insCols.map((c) => c === 'owned_organization_id' && table === 'projects' ? organizationId
              : (selfRefs.includes(c) ? null : mapFk(table, c, fix(row, c))));
            const r = await db.prepare(`INSERT INTO ${table} (${insCols.join(',')}) VALUES (${insCols.map(() => '?').join(',')}) RETURNING id`).get(...vals);
            map.set(Number(row.id), r.id);
            await db.prepare('INSERT INTO legacy_ids (table_name, old_id, new_id) VALUES (?,?,?) ON CONFLICT DO NOTHING').run(table, Number(row.id), r.id);
          }
          for (const c of selfRefs) for (const row of rows) {
            if (row[c] != null) await db.prepare(`UPDATE ${table} SET ${c}=? WHERE id=?`).run(map.get(Number(row[c])) ?? null, map.get(Number(row.id)));
          }
          counts[table] = rows.length;
        } else {
          const rows = src.prepare(`SELECT ${cols.join(',')} FROM ${table}`).all();
          for (let i = 0; i < rows.length; i += BATCH) {
            const chunk = rows.slice(i, i + BATCH);
            const values = chunk.map(() => `(${cols.map(() => '?').join(',')})`).join(',');
            const params = chunk.flatMap((row) => cols.map((c) => mapFk(table, c, fix(row, c))));
            await db.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${values} ON CONFLICT DO NOTHING`, params);
          }
          counts[table] = rows.length;
        }
        log(`  ${table}: ${counts[table]}`);
      }
      // ids stored inside text: insight refs and in-app notification links
      await db.exec(`UPDATE insights i SET ref = l.new_id FROM legacy_ids l
        WHERE i.ref ~ '^[0-9]+$' AND l.old_id = i.ref::integer
          AND l.table_name = CASE WHEN i.kind = 'run_summary' THEN 'runs' ELSE 'questions' END
          AND i.kind IN ('variants', 'brief', 'why_not_us', 'run_summary')`);
      await db.exec(`UPDATE notifications SET link = legacy_link(link) WHERE link ~ '[0-9]'`);
      await db.setSetting('sqlite_imported_at', new Date().toISOString());
      await db.setSetting('sqlite_imported_from', file);
    });
    return counts;
  } finally { src.close(); }
}

/** Startup hook: import once if Postgres is empty and an old SQLite file is present. */
async function autoImport(db, file = process.env.SQLITE_PATH || DEFAULT_PATH) {
  if (!process.env.SQLITE_IMPORT_ORGANIZATION_ID || !fs.existsSync(/*turbopackIgnore: true*/ file)) return null;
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
