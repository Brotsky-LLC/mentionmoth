import { describe, expect, test } from 'bun:test';
const { db, makeProject, makeQuestion } = require('./helpers');
const { dispatch } = require('../../lib/api');

describe('prefixed ids (MyGuardForce style)', () => {
  test('new rows get <prefix>_<8 characters> ids, and seq keeps creation order', async () => {
    const p = await makeProject({ name: 'Ids Co' });
    const q = await makeQuestion(p, 'ids?');
    expect(p).toMatch(/^prj_[A-Za-z0-9]{8}$/);
    expect(q).toMatch(/^qst_[A-Za-z0-9]{8}$/);
    const prefixes = Object.fromEntries((await db.prepare('SELECT table_name, prefix FROM id_prefixes').all()).map((r) => [r.table_name, r.prefix]));
    expect(prefixes).toMatchObject({ projects: 'prj', questions: 'qst', runs: 'run', responses: 'ans', actions: 'act', notifications: 'ntf', members: 'mem' });
    const p2 = await makeProject({ name: 'Ids Co 2' });
    const [a, b] = await db.prepare('SELECT seq FROM projects WHERE id = ANY(?::text[]) ORDER BY seq').all([p, p2]);
    expect(b.seq).toBeGreaterThan(a.seq);
  });

  test('old numeric ids map to new ones: in-flight runs and old links keep working', async () => {
    const p = await makeProject({ name: 'Legacy Co' });
    const runId = (await db.prepare(`INSERT INTO runs (project_id, total) VALUES (?, 1)`).run(p)).lastInsertRowid;
    await db.prepare(`INSERT INTO legacy_ids (table_name, old_id, new_id) VALUES ('projects', 900001, ?), ('runs', 900002, ?)`).run(p, runId);
    expect(await db.currentId('projects', 900001)).toBe(p);
    expect(await db.currentId('projects', '900001')).toBe(p);
    expect(await db.currentId('projects', p)).toBe(p); // new ids pass through
    const res = await dispatch(new Request(`http://x/api/legacy-path?path=${encodeURIComponent('#/p/900001/runs/900002')}`), { admin: true });
    expect((await res.json()).path).toBe(`#/p/${p}/runs/${runId}`);
  });

  test('a Workflow step that still carries an old numeric answer id finds the answer', async () => {
    const runner = require('../../lib/runner');
    const p = await makeProject({ name: 'Inflight Co' });
    const q = await makeQuestion(p, 'inflight?');
    const runId = (await db.prepare(`INSERT INTO runs (project_id, total) VALUES (?, 1)`).run(p)).lastInsertRowid;
    const ans = (await db.prepare(`INSERT INTO responses (run_id, project_id, question_id, model_id) VALUES (?,?,?,'test/model')`).run(runId, p, q)).lastInsertRowid;
    await db.prepare(`INSERT INTO legacy_ids (table_name, old_id, new_id) VALUES ('responses', 900003, ?)`).run(ans);
    await db.setSetting('judge_enabled', '0');
    const or = require('../../lib/openrouter');
    const chat = or.chat;
    or.chat = async () => ({ content: 'Acme is fine', prompt_tokens: 1, completion_tokens: 1, cost: 0, latency_ms: 1, citations: [] });
    try { expect(await runner.executeResponse(900003)).toBe('done'); } finally { or.chat = chat; }
    expect((await db.prepare('SELECT status FROM responses WHERE id=?').get(ans)).status).toBe('ok');
    expect(await runner.executeResponse(900999)).toBe('skipped'); // unknown old id: nothing to do
  });
});
