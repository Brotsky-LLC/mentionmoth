import { describe, expect, test } from 'bun:test';
const S = require('../../src/lib/schedule.ts');
const { scheduledRunOptions, schedulerTick } = require('../../lib/automation');
const { db, makeProject } = require('./helpers');

const iso = (t) => new Date(t).toISOString();
const at = (s) => Date.parse(s);

describe('schedules in your time zone', () => {
  test('daily 9:00 Los Angeles is 17:00 UTC in winter and 16:00 UTC in summer (DST)', () => {
    const s = { freq: 'daily', hour: 9, minute: 0, tz: 'America/Los_Angeles' };
    expect(S.upcoming(s, at('2026-12-01T00:00:00Z'), 1).map(iso)).toEqual(['2026-12-01T17:00:00.000Z']);
    expect(S.upcoming(s, at('2026-07-01T00:00:00Z'), 1).map(iso)).toEqual(['2026-07-01T16:00:00.000Z']);
  });
  test('older schedules without a zone keep running in UTC, as before', () => {
    expect(S.nextRunAt({ freq: 'daily', hour: 9 }, at('2026-12-01T00:00:00Z'))).toBe('2026-12-01T09:00:00.000Z');
    expect(S.nextRunAt({ freq: 'weekly', dow: 1, hour: 9 }, at('2026-12-01T00:00:00Z'))).toBe('2026-12-07T09:00:00.000Z'); // Mon
  });
  test('every 6 hours at :15', () => {
    const s = { freq: 'hours', every: 6, minute: 15, tz: 'UTC' };
    expect(S.upcoming(s, at('2026-12-01T05:00:00Z'), 3).map(iso)).toEqual(['2026-12-01T06:15:00.000Z', '2026-12-01T12:15:00.000Z', '2026-12-01T18:15:00.000Z']);
  });
  test('weekdays skip the weekend; chosen days; monthly on the last day', () => {
    const fri = at('2026-12-04T12:00:00Z'); // Friday
    expect(S.upcoming({ freq: 'weekdays', hour: 9, tz: 'UTC' }, fri, 2).map(iso)).toEqual(['2026-12-07T09:00:00.000Z', '2026-12-08T09:00:00.000Z']);
    expect(S.upcoming({ freq: 'days', days: [2, 4], hour: 8, minute: 30, tz: 'UTC' }, fri, 2).map(iso)).toEqual(['2026-12-08T08:30:00.000Z', '2026-12-10T08:30:00.000Z']);
    expect(S.upcoming({ freq: 'monthly', dom: 0, hour: 18, tz: 'UTC' }, at('2027-02-01T00:00:00Z'), 2).map(iso)).toEqual(['2027-02-28T18:00:00.000Z', '2027-03-31T18:00:00.000Z']);
  });
  test('off, paused and no days picked never run', () => {
    for (const s of [{ freq: 'off' }, { freq: 'daily', paused: true }, { freq: 'days', days: [] }]) {
      expect(S.upcoming(s, Date.now(), 3)).toEqual([]);
      expect(S.isDue(s, null, Date.now())).toBe(false);
    }
  });
});

describe('when a scheduled run starts', () => {
  const s = { freq: 'daily', hour: 9, tz: 'UTC' };
  test('due once the time passes, not again until the next slot', () => {
    expect(S.isDue(s, null, at('2026-12-01T08:59:00Z'))).toBe(at('2026-12-01T08:59:00Z') - at('2026-11-30T09:00:00Z') <= 86400000);
    expect(S.isDue(s, '2026-11-30T09:00:05.000Z', at('2026-12-01T08:59:00Z'))).toBe(false);
    expect(S.isDue(s, '2026-11-30T09:00:05.000Z', at('2026-12-01T09:04:00Z'))).toBe(true);
    expect(S.isDue(s, '2026-12-01T09:04:00.000Z', at('2026-12-01T09:09:00Z'))).toBe(false);
  });
  test('a missed run is made up once if under a day late, never piled up', () => {
    expect(S.isDue(s, '2026-11-20T09:00:00Z', at('2026-12-01T15:00:00Z'))).toBe(true);
    expect(S.isDue({ freq: 'weekly', dow: 1, hour: 9, tz: 'UTC' }, '2026-11-23T09:00:00Z', at('2026-12-03T09:00:00Z'))).toBe(false); // Monday's slot was 2 days ago
  });
});

describe('what a scheduled run asks', () => {
  test('concurrent ticks claim a slot once and pass a unique request key for each search mode', async () => {
    const schedule = JSON.stringify({ freq: 'hours', every: 1, tz: 'UTC', web: 'both' });
    const previousCatalogCheck = await db.getSetting('catalog_checked_at');
    const active = await makeProject({ schedule });
    const archived = await makeProject({ schedule, archived_at: new Date().toISOString() });
    const starts = [];
    try {
      await db.setSetting('catalog_checked_at', new Date().toISOString());
      const start = async (id, options) => {
        starts.push({ id, ...options });
        return { runId: 1, number: 1 };
      };
      await Promise.all([schedulerTick(start), schedulerTick(start)]);
      expect(starts.filter((r) => r.id === archived)).toHaveLength(0);
      const actual = starts.filter((r) => r.id === active);
      expect(actual.map((r) => r.webSearch)).toEqual([false, true]);
      expect(actual[0].requestKey).toMatch(new RegExp(`^schedule:${active}:\\d+:0$`));
      expect(actual[1].requestKey).toBe(actual[0].requestKey.replace(/:0$/, ':1'));
    } finally {
      await db.prepare('DELETE FROM projects WHERE id IN (?,?)').run(active, archived);
      await db.setSetting('catalog_checked_at', previousCatalogCheck);
    }
  });
  test('web search "both" starts two runs; filters carry over', () => {
    const runs = scheduledRunOptions({ web: 'both', samples: 2, tags: ['pricing'], model_ids: ['a/b'], gaps_only: true });
    expect(runs.map((r) => r.webSearch)).toEqual([false, true]);
    expect(runs[0]).toMatchObject({ samples: 2, tags: ['pricing'], modelIds: ['a/b'], gapsOnly: true, trigger: 'schedule' });
    expect(scheduledRunOptions({ web: true }).map((r) => r.webSearch)).toEqual([true]);
  });
  test('describe', () => {
    expect(S.describe({ freq: 'hours', every: 4, tz: 'UTC' })).toBe('Every 4 hours (UTC)');
    expect(S.describe({ freq: 'monthly', dom: 0, hour: 18, minute: 30, tz: 'America/New_York', paused: true }, 'en-US')).toBe('Paused: Monthly on the last day at 6:30 PM (America/New_York)');
  });
});
