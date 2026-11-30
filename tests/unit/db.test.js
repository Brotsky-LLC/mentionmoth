import { describe, expect, test } from 'bun:test';
const db = require('../../lib/db');

describe('hosted Postgres URLs', () => {
  test('recognizes Neon and PgBouncer pooled URLs', () => {
    expect(db.isPooled('postgres://u:p@ep-cool-1234-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require')).toBe(true);
    expect(db.isPooled('postgres://u:p@host:6543/db?pgbouncer=true')).toBe(true);
    expect(db.isPooled('postgres://u:p@ep-cool-1234.us-east-1.aws.neon.tech/neondb?sslmode=require')).toBe(false);
    expect(db.isPooled('postgres://mentionmoth:mentionmoth@127.0.0.1:5433/mentionmoth')).toBe(false);
  });
});

describe('migrations', () => {
  test('the database default time zone is UTC after migrating', async () => {
    await db.init();
    const c = await db.directClient();
    try {
      const { rows } = await c.query("SELECT setconfig FROM pg_db_role_setting s JOIN pg_database d ON d.oid = s.setdatabase WHERE d.datname = current_database()");
      expect(rows.map((r) => r.setconfig.join(',')).join(',')).toContain('TimeZone=UTC');
    } finally { await c.end(); }
  });
});

describe('stale runs', () => {
  test('runs left running past the limit are marked interrupted, recent ones are left alone', async () => {
    const { markStale } = require('../../lib/schema');
    const p = await db.prepare(`INSERT INTO projects (name) VALUES ('Stale Co')`).run();
    const pid = p.lastInsertRowid;
    const old = (await db.prepare(`INSERT INTO runs (project_id, status, created_at) VALUES (?, 'running', now() - interval '30 minutes')`).run(pid)).lastInsertRowid;
    const fresh = (await db.prepare(`INSERT INTO runs (project_id, status) VALUES (?, 'running')`).run(pid)).lastInsertRowid;
    const q = (await db.prepare(`INSERT INTO questions (project_id, text) VALUES (?, 'q?')`).run(pid)).lastInsertRowid;
    await db.prepare(`INSERT INTO responses (run_id, project_id, question_id, model_id, status) VALUES (?, ?, ?, 'm', 'pending')`).run(old, pid, q);
    expect(await markStale(db, 15)).toBe(1);
    expect((await db.prepare('SELECT status FROM runs WHERE id=?').get(old)).status).toBe('interrupted');
    expect((await db.prepare('SELECT status FROM runs WHERE id=?').get(fresh)).status).toBe('running');
    expect((await db.prepare('SELECT status FROM responses WHERE run_id=?').get(old)).status).toBe('error');
    // the interrupted answer counts as a failed answer, so the run list and "Retry failed" agree
    const counts = await db.prepare('SELECT completed, failed FROM runs WHERE id=?').get(old);
    expect(counts).toEqual({ completed: 1, failed: 1 });
  });
});
