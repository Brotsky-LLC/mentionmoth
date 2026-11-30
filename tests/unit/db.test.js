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
