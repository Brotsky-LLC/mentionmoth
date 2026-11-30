const { describe, test, expect } = require('bun:test');
const { db, makeProject, makeQuestion } = require('./helpers');
const { forRun, history } = require('../../lib/competitorHistory');
const { validatedAlternatives } = require('../../lib/judge');
const { dispatch } = require('../../lib/api');

const day = (daysAgo) => new Date(Date.now() - daysAgo * 86400_000).toISOString().slice(0, 10);
const modelA = 'test/comp-history-a';
const modelB = 'test/comp-history-b';
async function run(projectId, date, number) {
  return (await db.prepare("INSERT INTO runs (project_id, status, created_at, number) VALUES (?,'done',?,?)").run(projectId, date + 'T12:00:00Z', number)).lastInsertRowid;
}
async function answer({ p, q, r, model = modelA, status = 'ok', tracked = [], alternatives, tools = [], sample = 0 }) {
  const judge = alternatives === undefined && !tools.length ? null : JSON.stringify(alternatives !== undefined ? { alternatives_named: alternatives } : {});
  return (await db.prepare(`INSERT INTO responses (project_id,question_id,run_id,model_id,status,competitors,judge,tools_mentioned,judged,sample_idx,content)
    VALUES (?,?,?,?,?,?,?,?,?,?,'private raw fixture answer')`).run(p,q,r,model,status,JSON.stringify(tracked),judge,JSON.stringify(tools),judge ? 1 : 0,sample)).lastInsertRowid;
}
async function fixture() {
  await db.prepare("INSERT INTO tracked_models (id,name) VALUES (?,?),(?,?) ON CONFLICT DO NOTHING").run(modelA,'Fixture A',modelB,'Fixture B');
  const p = await makeProject({ name: 'Home Brand', target_domain: 'www.homebrand.test', brand_terms: '["HomeBrand"]',
    competitor_terms: JSON.stringify([{ name: 'Eagle Tech', terms: ['eagle.tech', 'Eagle'] }, { name: 'Never Seen', terms: [] }]) });
  const q = await makeQuestion(p);
  const earlier = await run(p, day(5), 1);
  await answer({ p, q, r: earlier, alternatives: ['eagle.tech'] });
  await answer({ p, q, r: earlier, status: 'error', alternatives: ['New Co'] });
  const later = await run(p, day(2), 2);
  const first = await answer({ p, q, r: later, tracked: ['Eagle Tech'], alternatives: ['Eagle', 'New-Co', 'New Co', 'Home Brand', 'homebrand.test'], tools: ['Citation Only'] });
  const second = await answer({ p, q, r: later, model: modelB, alternatives: ['New Co'] });
  await answer({ p, q, r: later, tools: ['Legacy Candidate', 'Legacy-Candidate'], sample: 1 });
  await answer({ p, q, r: later, tracked: ['Eagle Tech'], status: 'ok', sample: 2 });
  const control = await run(p, day(0), 3);
  await answer({ p, q, r: control });
  return { p, q, earlier, later, first, second };
}

describe('competitor records, run results and appearance history', () => {
  test('same-project alias dedupe, no own brand, skip failures and count every successful model', async () => {
    const { p, later, first, second } = await fixture();
    const other = await makeProject();
    const oq = await makeQuestion(other);
    const otherRun = await run(other, day(8), 1);
    await answer({ p: other, q: oq, r: otherRun, alternatives: ['New Co', 'Other Project Secret'] });

    const stored = await db.prepare('SELECT id,canonical_key FROM project_competitors WHERE project_id=? ORDER BY canonical_key').all(p);
    expect(stored.map((r) => r.canonical_key)).toEqual(['eagletech','legacycandidate','neverseen','newco']);
    expect(stored.every((r) => r.id.startsWith('cmp_'))).toBe(true);
    const report = await forRun(later);
    expect(report.coverage).toEqual({ answers: 4, scored: 3, models: 2 });
    expect(report.competitors.map((r) => r.key)).toEqual(['newco','eagletech','legacycandidate']);
    expect(report.competitors[0]).toMatchObject({ first_seen: null, answers: 2, models: 2, strong: true, tracked: false,
      competitor_id: stored.find((r) => r.canonical_key === 'newco').id, evidence: [{ id: first, model: 'Fixture A' }, { id: second, model: 'Fixture B' }] });
    expect(report.competitors[1]).toMatchObject({ first_seen: day(5), answers: 2, models: 1, tracked: true });
    expect(report.competitors[2]).toMatchObject({ first_seen: null, answers: 1, strong: false });
    expect(JSON.stringify(report)).not.toContain('private raw fixture answer');
  });

  test('history uses UTC run days, zero differs from no data, and old first seen survives date range', async () => {
    const { p, q, later } = await fixture();
    const archived = await run(p, day(100), 4);
    await answer({ p, q, r: archived, alternatives: ['Eagle Tech', 'Only Old'] });
    // Simulate identities from before the registry existed, then verify they are persisted just once.
    await db.prepare("DELETE FROM project_competitors WHERE project_id=? AND canonical_key='onlyold'").run(p);
    const data = await history(p, { range: '30', selected: 'eagletech' });
    expect(data.selected).toBe('eagletech');
    expect(data.timeline).toEqual([
      { day: day(5), total: 1, scored: 1, answers: 1, models: 1, strong_answers: 1 },
      { day: day(2), total: 4, scored: 3, answers: 2, models: 1, strong_answers: 2 },
      { day: day(0), total: 1, scored: 0, answers: 0, models: 0, strong_answers: 0 },
    ]);
    expect(data.competitors.find((r) => r.key === 'eagletech')).toMatchObject({ first_seen: day(100), last_seen: day(2), answers: 3 });
    expect(data.directory.find((r) => r.key === 'neverseen')).toMatchObject({ first_seen: null, tracked: true });
    const old = data.directory.find((r) => r.key === 'onlyold');
    expect(old).toMatchObject({ answers: 0, first_seen: day(100) });
    expect(data.competitors.some((r) => r.key === 'onlyold')).toBe(false);
    const full = await history(p, { range: 'all', selected: 'onlyold' });
    expect(full.timeline[0]).toMatchObject({ day: day(100), answers: 1 });
    expect(full.competitors.find((r) => r.key === 'onlyold').competitor_id).toBe(old.competitor_id);
    expect((await forRun(later)).competitors.find((r) => r.key === 'eagletech').first_seen).toBe(day(100));
  });

  test('API rejects unknown runs and scopes registry metadata to the owning project', async () => {
    const { p, later } = await fixture();
    const lookup = (path) => dispatch(new Request('http://test/api' + path));
    expect((await lookup('/runs/run_missing/competitors')).status).toBe(404);
    const res = await lookup(`/projects/${p}/reports/competitor-history?days=bogus&competitor=missing`);
    expect(res.status).toBe(200);
    const h = await res.json();
    expect(h.range).toBe('90');
    expect(h.selected).not.toBe('missing');
    const report = await (await lookup(`/runs/${later}/competitors`)).json();
    const item = report.competitors.find((r) => r.key === 'newco');
    await db.prepare('UPDATE project_competitors SET website_url=?,logo_url=? WHERE project_id=? AND id=?').run('https://newco.invalid/', 'https://newco.invalid/logo.png', p, item.competitor_id);
    expect((await forRun(later)).competitors.find((r) => r.key === 'newco')).toMatchObject({ logo_available: true });
    expect(JSON.stringify(await forRun(later))).not.toContain('newco.invalid');
  });
});

test('new judge alternatives must be names present in the saved answer', () => {
  const result = validatedAlternatives([' New Co ', 'New Co', 'Not In Text', 'EagleTech', 'Acme', null, {}, 'x'],
    'Try New Co and Eagle Tech. Acmeish is not Acme’s competitor.');
  expect(result).toEqual(['New Co','EagleTech','Acme']);
  expect(validatedAlternatives(['Acme'], 'Acmeish is not an alternative.')).toEqual([]);
});
