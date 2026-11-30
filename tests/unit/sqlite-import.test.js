import { expect, test } from 'bun:test';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { db } = require('./helpers');
const { importSqlite } = require('../../lib/sqliteImport');

test('importing an old SQLite file gives prefixed ids and rewires every reference', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mm-sqlite-')), 'old.db');
  const s = new DatabaseSync(file);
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

  await importSqlite(db, file, { force: true });
  const p = await db.prepare('SELECT id FROM projects').get();
  expect(p.id).toMatch(/^prj_[A-Za-z0-9]{8}$/);
  const [parent, child] = await db.prepare('SELECT id, parent_id, project_id FROM questions ORDER BY seq').all();
  expect(child.parent_id).toBe(parent.id);
  expect(child.project_id).toBe(p.id);
  const run = await db.prepare('SELECT id FROM runs').get();
  const a = await db.prepare('SELECT run_id, question_id, project_id FROM responses').get();
  expect(a).toEqual({ run_id: run.id, question_id: child.id, project_id: p.id });
  expect((await db.prepare('SELECT link FROM notifications').get()).link).toBe(`#/p/${p.id}/runs/${run.id}`);
  expect(await db.currentId('responses', 40)).toBeTruthy();
});
