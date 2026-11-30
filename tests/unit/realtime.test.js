import { afterEach, describe, expect, test } from 'bun:test';
const crypto = require('node:crypto');
const { db, makeProject } = require('./helpers');
const realtime = require('../../lib/realtime');

const testSecret = () => `nrt_live_1${crypto.randomBytes(32).toString('base64url')}`;
afterEach(() => { delete process.env.NEON_REALTIME_URL; delete process.env.NEON_REALTIME_SECRET; });

describe('live updates (Neon Realtime)', () => {
  test('off without NEON_REALTIME_URL/SECRET: the frontend keeps polling', async () => {
    expect(await realtime.seal('projects')).toEqual({ enabled: false });
  });

  test('seals each topic as a short-lived capability for the browser', async () => {
    process.env.NEON_REALTIME_URL = 'https://ep-test.rt.example.neon.tech/';
    process.env.NEON_REALTIME_SECRET = testSecret();
    const r = await realtime.seal('project-runs', 'prj_TestTest');
    expect(r.enabled).toBe(true);
    expect(r.url).toBe('https://ep-test.rt.example.neon.tech/');
    expect(typeof r.sealed.capability).toBe('string');
    expect(r.sealed.capability).not.toContain('SELECT'); // the SQL is encrypted, not readable by the browser
    expect(r.sealed.expiresAt - Date.now()).toBeGreaterThan(30_000);
    for (const topic of Object.keys(realtime.TOPICS)) {
      const s = await realtime.seal(topic, 'prj_TestTest');
      expect(s.enabled).toBe(true);
    }
  });

  test('rejects unknown topics and id topics without a valid id', async () => {
    process.env.NEON_REALTIME_URL = 'https://ep-test.rt.example.neon.tech/';
    process.env.NEON_REALTIME_SECRET = testSecret();
    await expect(realtime.seal('users')).rejects.toThrow(/Unknown live topic/);
    await expect(realtime.seal('run', 'abc')).rejects.toThrow(/needs an id/);
    await expect(realtime.seal('run')).rejects.toThrow(/needs an id/);
  });

  test('every topic is valid SQL against the schema', async () => {
    const pid = await makeProject({ name: 'Live Co' });
    for (const [name, t] of Object.entries(realtime.TOPICS)) {
      const sql = t.sql.replace(/\$1/g, `'${pid}'`);
      await expect(db.prepare(sql).all()).resolves.toBeDefined(), name;
    }
  });
});
