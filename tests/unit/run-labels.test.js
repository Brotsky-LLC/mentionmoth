import { expect, test } from 'bun:test';
const { db, makeProject, makeQuestion } = require('./helpers');
const { competitorTrend, competitorProfile, heatmap, cost } = require('../../lib/reports');
const { runNumberLabel, runReference } = require('../../lib/runLabels');

test('display labels never substitute an opaque ID for a missing run number', () => {
  expect(runNumberLabel(3)).toBe('#3');
  expect(runReference(3, 'Latest run')).toBe('Latest run #3');
  for (const missing of [null, undefined, 'run_Dc8h7AJU', '3', NaN, 0, 2.1]) {
    expect(runNumberLabel(missing)).toBe('—');
    expect(runReference(missing, 'Latest run')).toBe('Latest run');
  }
});

test('report rows carry the persisted per-project number independently of links and filters', async () => {
  const p = await makeProject({ competitor_terms: JSON.stringify([{ name: 'TrackTik', terms: ['TrackTik'] }]) });
  const q = await makeQuestion(p);
  const other = await makeProject();
  await db.prepare("INSERT INTO runs (project_id, status, number) VALUES (?, 'done', 7)").run(other);
  const older = (await db.prepare("INSERT INTO runs (project_id, status, number, web_search) VALUES (?, 'done', 4, 0)").run(p)).lastInsertRowid;
  const newer = (await db.prepare("INSERT INTO runs (project_id, status, number, web_search) VALUES (?, 'done', 7, 1)").run(p)).lastInsertRowid;
  for (const run of [older, newer]) {
    await db.prepare("INSERT INTO responses (run_id, project_id, question_id, model_id, status) VALUES (?,?,?,'test/report-number','ok')").run(run, p, q);
  }
  for (const report of [competitorTrend, heatmap]) {
    const { runs } = await report(p, { web: 'on', models: ['test/report-number'] });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ id: newer, number: 7, web_search: 1 });
  }
  const profile = await competitorProfile(p, 'TrackTik', { web: 'on', models: ['test/report-number'] });
  expect(profile.trend).toHaveLength(1);
  expect(profile.trend[0]).toMatchObject({ id: newer, number: 7 });
  expect((await cost(p)).byRun.map(({ id, number }) => [id, number])).toEqual([[newer, 7], [older, 4]]);
});
