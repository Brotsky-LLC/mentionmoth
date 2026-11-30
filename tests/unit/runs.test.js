import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
const { db, makeProject, makeQuestion } = require('./helpers');
const or = require('../../lib/openrouter');
const runner = require('../../lib/runner');
const schema = require('../../lib/schema');

// Answers come from a stub: "fail" in the question makes the call fail (like a provider error).
const calls = [];
let failing = true;
const realChat = or.chat;
afterAll(() => { or.chat = realChat; }); // other files (free-tier guard) need the real client
beforeAll(async () => {
  await db.setSetting('judge_enabled', '0');
  or.chat = async ({ question, model }) => {
    calls.push(`${model}:${question}`);
    if (failing && question.includes('fail')) throw Object.assign(new Error('Provider returned error'), { status: 400 });
    return { content: `Acme is great for ${question}`, prompt_tokens: 10, completion_tokens: 20, cost: 0.001, latency_ms: 5, citations: [] };
  };
  await db.prepare(`INSERT INTO tracked_models (id, name, enabled) VALUES ('test/model', 'Test', 1) ON CONFLICT (id) DO UPDATE SET enabled=1`).run();
  await db.prepare(`UPDATE tracked_models SET enabled=0 WHERE id<>'test/model'`).run();
});
const runRow = (id) => db.prepare('SELECT * FROM runs WHERE id=?').get(id);
const answers = (id) => db.prepare('SELECT id, status, error, question_id FROM responses WHERE run_id=? ORDER BY seq').all(id);

describe('runs: per-answer execution and retry', () => {
  test('a run asks every answer, records failures, and closes itself', async () => {
    const pid = await makeProject({ name: 'Retry Co' });
    await makeQuestion(pid, 'best tool');
    await makeQuestion(pid, 'please fail');
    const { runId, engine, done } = await runner.startRun(pid, { force: true });
    expect(engine).toBe('process');
    await done;
    const run = await runRow(runId);
    expect(run.status).toBe('done');
    expect([run.completed, run.failed]).toEqual([2, 1]);
    expect((await answers(runId)).map((a) => a.status)).toEqual(['ok', 'error']);
  });

  test('one failed answer can be retried on its own; counts and status add up', async () => {
    const run = (await db.prepare(`SELECT id FROM runs ORDER BY seq DESC LIMIT 1`).get()).id;
    const failed = (await answers(run)).find((a) => a.status === 'error');
    failing = false;
    const before = calls.length;
    const r = await runner.retryResponses(run, [failed.id]);
    expect(r.retrying).toBe(1);
    await r.done;
    expect(calls.length - before).toBe(1); // only that answer was asked again
    const after = await runRow(run);
    expect(after.status).toBe('done');
    expect([after.completed, after.failed]).toEqual([2, 0]);
    expect((await answers(run)).every((a) => a.status === 'ok')).toBe(true);
    failing = true;
  });

  test('retrying an answer that is not failed is refused', async () => {
    const run = (await db.prepare(`SELECT id FROM runs ORDER BY seq DESC LIMIT 1`).get()).id;
    const ok = (await answers(run))[0];
    await expect(runner.retryResponses(run, [ok.id])).rejects.toThrow(/only failed answers/);
  });

  test('executeResponse is idempotent: an answer no longer pending is skipped (a re-delivered Workflow step pays nothing)', async () => {
    const run = (await db.prepare(`SELECT id FROM runs ORDER BY seq DESC LIMIT 1`).get()).id;
    const before = calls.length;
    expect(await runner.executeResponse((await answers(run))[0].id)).toBe('skipped');
    expect(calls.length).toBe(before);
  });

  test('cancel is read from the database, so steps in other functions stop too', async () => {
    const pid = await makeProject({ name: 'Cancel Co' });
    await makeQuestion(pid, 'one');
    const runId = (await db.prepare(`INSERT INTO runs (project_id, total, settings) VALUES (?, 1, '{}')`).run(pid)).lastInsertRowid;
    const qid = (await db.prepare('SELECT id FROM questions WHERE project_id=?').get(pid)).id;
    const rid = (await db.prepare(`INSERT INTO responses (run_id, project_id, question_id, model_id) VALUES (?,?,?,'test/model')`).run(runId, pid, qid)).lastInsertRowid;
    await runner.cancelRun(runId);
    require('../../lib/runner'); // same module
    expect(await runner.executeResponse(rid)).toBe('cancelled');
    expect(await runner.finishRunIfDone(runId)).toBe(true);
    expect((await runRow(runId)).status).toBe('cancelled');
  });
});

describe('runs: stale detection follows progress, not age', () => {
  test('an old run reopened by a retry is not swept; a Workflow run gets longer before it is', async () => {
    const pid = await makeProject({ name: 'Stale Co' });
    const mk = (settings, activeMinsAgo) => db.prepare(`INSERT INTO runs (project_id, status, settings, created_at, active_at) VALUES (?, 'running', ?, now() - interval '3 hours', now() - make_interval(mins => ?))`).run(pid, JSON.stringify(settings), activeMinsAgo);
    const reopened = (await mk({}, 1)).lastInsertRowid;
    const dead = (await mk({}, 20)).lastInsertRowid;
    const wfBusy = (await mk({ engine: 'workflow' }, 20)).lastInsertRowid;
    const wfDead = (await mk({ engine: 'workflow' }, 90)).lastInsertRowid;
    await schema.markStale(db);
    const st = async (id) => (await runRow(id)).status;
    expect([await st(reopened), await st(dead), await st(wfBusy), await st(wfDead)]).toEqual(['running', 'interrupted', 'running', 'interrupted']);
  });
});

describe('runs: Workflow engine', () => {
  test('with Workflow on, answers are handed to a durable workflow run and the run records it', async () => {
    const pid = await makeProject({ name: 'Workflow Co' });
    await makeQuestion(pid, 'durable');
    const started = [];
    globalThis.__mmLaunchWorkflow = async (runId, lanes, perLane) => { started.push({ runId, ids: lanes.flat(), lanes, perLane }); return 'wrun_test'; };
    process.env.MM_WORKFLOW = '1';
    try {
      const { runId, engine } = await runner.startRun(pid, { force: true });
      expect(engine).toBe('workflow');
      expect(started).toHaveLength(1);
      expect(started[0].ids).toHaveLength(1);
      const s = db.json((await runRow(runId)).settings, {});
      expect([s.engine, s.workflowRuns]).toEqual(['workflow', ['wrun_test']]);
      // what each step does: answer, then close the run
      expect(await runner.executeResponse(started[0].ids[0])).toBe('done');
      expect(await runner.finishRunIfDone(runId)).toBe(true);
      expect((await runRow(runId)).status).toBe('done');
    } finally { delete process.env.MM_WORKFLOW; delete globalThis.__mmLaunchWorkflow; }
  });
});

describe('run estimates use past answers', () => {
  test('same question on the same model is priced from what it cost before; new questions fall back', async () => {
    const pid = await makeProject({ name: 'Estimate Co' });
    const old = await makeQuestion(pid, 'asked before');
    await makeQuestion(pid, 'brand new question');
    const runId = (await db.prepare(`INSERT INTO runs (project_id, total, status) VALUES (?, 1, 'done')`).run(pid)).lastInsertRowid;
    for (const cost of [0.05, 0.07]) {
      await db.prepare(`INSERT INTO responses (run_id, project_id, question_id, model_id, status, cost, prompt_tokens, completion_tokens)
        VALUES (?,?,?,'test/model','ok',?,100,900)`).run(runId, pid, old, cost);
    }
    const est = await runner.estimate(pid, {});
    expect(est.calls).toBe(2);
    expect(est.sources).toEqual({ same_question: 1, model_history: 1, list_price: 0 });
    // the asked-before question costs its own average (0.06); the new one costs the model's average answer
    const { perAnswer } = require('../../lib/modelSets');
    const model = await db.prepare(`SELECT * FROM tracked_models WHERE id='test/model'`).get();
    const fallback = perAnswer(model, await runner.modelUsage());
    expect(est.cost).toBeCloseTo(0.06 + fallback.cost, 6);
    expect(est.tokens).toBe(1000 + fallback.prompt_tokens + fallback.completion_tokens);
    expect(est.by_model[0]).toMatchObject({ id: 'test/model', source: 'history' });
  });
});

describe('run numbers', () => {
  test('each project numbers its runs from 1', async () => {
    const a = await makeProject({ name: 'Numbers A' });
    const b = await makeProject({ name: 'Numbers B' });
    await makeQuestion(a, 'numbered a');
    await makeQuestion(b, 'numbered b');
    const a1 = await runner.startRun(a, { force: true }); await a1.done;
    const b1 = await runner.startRun(b, { force: true }); await b1.done;
    const a2 = await runner.startRun(a, { force: true }); await a2.done;
    expect([a1.number, b1.number, a2.number]).toEqual([1, 1, 2]);
    expect(a2.runId).toMatch(/^run_[A-Za-z0-9]{8}$/); // prefixed ids; numbers are per project
  });
  test('two runs started at the same moment still get distinct numbers', async () => {
    const p = await makeProject({ name: 'Numbers Race' });
    await makeQuestion(p, 'race');
    const [x, y] = await Promise.all([runner.startRun(p, { force: true }), runner.startRun(p, { force: true })]);
    await Promise.all([x.done, y.done]);
    expect([x.number, y.number].sort()).toEqual([1, 2]);
  });
});

describe('parallel lanes', () => {
  test('one lane per model, in id order', () => {
    const { lanes, perLane } = runner.planLanes([{ id: 1, model_id: 'a' }, { id: 2, model_id: 'b' }, { id: 3, model_id: 'a' }], 4, 48);
    expect(lanes).toEqual([[1, 3], [2]]);
    expect(perLane).toBe(4);
  });
  test('answers per lane shrink so models × per-lane stays within the overall cap', () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ id: i, model_id: `m${i % 15}` }));
    expect(runner.planLanes(rows, 4, 48).perLane).toBe(3); // 15 models × 3 = 45
    expect(runner.planLanes(rows, 4, 10).perLane).toBe(1); // never below 1
  });
  test('a run asks models side by side', async () => {
    const pid = await makeProject({ name: 'Lanes Co' });
    for (let i = 0; i < 3; i++) await makeQuestion(pid, `lane question ${i}`);
    await db.prepare(`INSERT INTO tracked_models (id, name, enabled) VALUES ('test/model-2', 'Test 2', 1) ON CONFLICT (id) DO UPDATE SET enabled=1`).run();
    let inFlight = 0, peak = 0;
    const chat = or.chat;
    or.chat = async (args) => { inFlight++; peak = Math.max(peak, inFlight); await new Promise((r) => setTimeout(r, 30)); inFlight--; return chat(args); };
    try {
      const { done } = await runner.startRun(pid, { force: true });
      await done;
    } finally { or.chat = chat; await db.prepare(`UPDATE tracked_models SET enabled=0 WHERE id='test/model-2'`).run(); }
    expect(peak).toBeGreaterThanOrEqual(4); // 2 models × up to 3 answers each at once
  });
});
