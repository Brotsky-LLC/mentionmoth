import { expect, test } from 'bun:test';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { db } = require('./helpers');
const { execFileSync } = require('node:child_process');
const { Client } = require('pg');

test('importing an old SQLite file gives prefixed ids and rewires every reference', async () => {
  const { Database } = require('bun:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-sqlite-'));
  const file = path.join(dir, 'old.db');
  const s = new Database(file, { create: true });
  s.exec(`CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, target_domain TEXT);
    CREATE TABLE questions (id INTEGER PRIMARY KEY, project_id INTEGER, text TEXT, parent_id INTEGER);
    CREATE TABLE runs (id INTEGER PRIMARY KEY, project_id INTEGER, total INTEGER);
    CREATE TABLE responses (id INTEGER PRIMARY KEY, run_id INTEGER, project_id INTEGER, question_id INTEGER, model_id TEXT, status TEXT);
    CREATE TABLE notifications (id INTEGER PRIMARY KEY, project_id INTEGER, kind TEXT, title TEXT, link TEXT);
    INSERT INTO projects VALUES (7,'Old Co','old.test');
    INSERT INTO questions VALUES (11,7,'parent?',NULL),(12,7,'child?',11);
    INSERT INTO runs VALUES (5,7,1);
    INSERT INTO responses VALUES (40,5,7,12,'a/b','ok');
    INSERT INTO notifications VALUES (1,7,'run','Done','#/p/7/runs/5');`);
  s.close();

  // The importer targets Node's SQLite runtime. Give its subprocess a private database
  // so the forced import cannot truncate the shared Bun fixture.
  const dbName = `aqt_sqlite_${process.pid}_${Date.now()}`;
  const url = new URL(db.url);
  url.pathname = `/${dbName}`;
  const admin = new Client({ connectionString: db.url });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${dbName}`);
    const raw = execFileSync('node', ['-e', `
      const db = require('./lib/db');
      (async () => {
        try {
          await db.init();
          const organizationId = '20ceb94b-95a5-42d0-88be-ad627e468697';
          await db.prepare("INSERT INTO owned_organizations(id,name,slug) VALUES (?,'SQLite fixture','sqlite-fixture')").run(organizationId);
          await require('./lib/sqliteImport').importSqlite(db, process.argv[1], { force: true, organizationId });
          const p = await db.prepare('SELECT id,owned_organization_id FROM projects').get();
          const questions = await db.prepare('SELECT id,parent_id,project_id FROM questions ORDER BY seq').all();
          const run = await db.prepare('SELECT id FROM runs').get();
          const a = await db.prepare('SELECT run_id,question_id,project_id FROM responses').get();
          const notification = await db.prepare('SELECT link FROM notifications').get();
          console.log(JSON.stringify({ p, questions, run, a, notification, legacy: await db.currentId('responses', 40) }));
        } finally { await db.close(); }
      })().catch((e) => { console.error(e); process.exitCode = 1; });
    `, file], { cwd: path.join(__dirname, '../..'), env: { ...process.env, DATABASE_URL: url.toString(), DATABASE_URL_UNPOOLED: url.toString() }, encoding: 'utf8' });
    const { p, questions: [parent, child], run, a, notification, legacy } = JSON.parse(raw);
    expect(p.owned_organization_id).toBe('20ceb94b-95a5-42d0-88be-ad627e468697');
    expect(p.id).toMatch(/^prj_[A-Za-z0-9]{8}$/);
    expect(child.parent_id).toBe(parent.id);
    expect(child.project_id).toBe(p.id);
    expect(a).toEqual({ run_id: run.id, question_id: child.id, project_id: p.id });
    expect(notification.link).toBe(`#/p/${p.id}/runs/${run.id}`);
    expect(legacy).toBeTruthy();
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
