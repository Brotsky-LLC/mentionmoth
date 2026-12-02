const { expect, test } = require('bun:test');
const { db, makeProject, makeQuestion } = require('./helpers');
const runner = require('../../lib/runner');
const { dispatch } = require('../../lib/api');

const model = 'test/search-comparison';
const native = 'test/native-comparison';
async function setup(details = {}) {
  await db.prepare(`INSERT INTO tracked_models(id,name,enabled,web_mode,prompt_price,completion_price)
    VALUES (?, 'Comparison model', 1, 'tool', 0.000001, 0.000002), (?, 'Native model', 1, 'native', 0.000001, 0.000002)
    ON CONFLICT (id) DO UPDATE SET enabled=1`).run(model, native);
  const pid = await makeProject(details);
  const qid = await makeQuestion(pid, 'Same question both ways?');
  return { pid, qid };
}

test('web estimates only use matching-mode history and show the fallback assumption when it is absent', async () => {
  const { pid, qid } = await setup();
  const history = async (mode, cost) => {
    const rid = (await db.prepare("INSERT INTO runs(project_id,web_search,total,status) VALUES(?,?,1,'done')").run(pid, mode)).lastInsertRowid;
    await db.prepare(`INSERT INTO responses(run_id,project_id,question_id,model_id,status,cost,prompt_tokens,completion_tokens)
      VALUES(?,?,?,?,'ok',?,100,500)`).run(rid, pid, qid, model, cost);
  };
  await history(0, 0.04);
  const missing = await runner.estimate(pid, { modelIds: [model], webSearch: true });
  expect(missing.sources).toEqual({ same_question: 0, model_history: 0, list_price: 1 });
  expect(missing.search_assumption).toEqual({ calls: 1, per_answer: 0.007, unknown_calls: 0, engine: 'exa' });
  const nativeOnly = await runner.estimate(pid, { modelIds: [native], webSearch: true });
  expect(nativeOnly.estimated_check_credits).toBeNull();
  expect(nativeOnly.search_assumption).toMatchObject({ calls: 0, unknown_calls: 1 });
  await history(1, 0.22);
  const pair = await runner.estimateComparison(pid, { modelIds: [model, native] });
  expect(pair).toMatchObject({ run_count: 2, calls: 2, models: 1, skipped_models: ['Native model'] });
  const [off, on] = pair.breakdown;
  expect(off.sources.same_question).toBe(1);
  expect(on.sources.same_question).toBe(1);
  expect(on.cost - off.cost).toBeCloseTo(0.18, 6);
  expect(pair.cost).toBeCloseTo(off.cost + on.cost, 8);
  expect(on.search_assumption.calls).toBe(0);
  expect(on.estimated_check_credits - off.estimated_check_credits).toBe(18);
  expect(pair.estimated_check_credits).toBe(off.estimated_check_credits + on.estimated_check_credits);
  await expect(runner.estimateComparison(pid, { modelIds: [native] })).rejects.toMatchObject({ status: 400 });
});

test('monthly budgets check the cost of the whole comparison before either run is created', async () => {
  const { pid } = await setup({ budget_month: 0.008 });
  const est = await runner.estimateComparison(pid, { modelIds: [model] });
  // Keep each leg below the cap while their total exceeds it, regardless of shared historical estimates.
  await db.prepare('UPDATE projects SET budget_month=? WHERE id=?').run((Math.max(...est.breakdown.map((r) => r.cost)) + est.cost) / 2, pid);
  await expect(runner.startComparison(pid, { modelIds: [model], requestKey: 'comparison-budget' })).rejects.toMatchObject({ status: 400, budget: true });
  expect(await db.prepare('SELECT COUNT(*) n FROM runs WHERE project_id=?').get(pid)).toEqual({ n: 0 });
});

test('a concurrent replay does not create, renumber, or launch either leg again', async () => {
  const { pid } = await setup();
  const launches = [];
  const workflowWas = process.env.MM_WORKFLOW;
  const launcherWas = globalThis.__mmLaunchWorkflow;
  process.env.MM_WORKFLOW = '1';
  globalThis.__mmLaunchWorkflow = async (runIds, lanes) => { launches.push({ runIds, lanes }); return 'fakeComparisonWorkflow'; };
  try {
    const opts = { modelIds: [model, native], requestKey: 'comparison-replay', force: true };
    const [first, second] = await Promise.all([runner.startComparison(pid, opts), runner.startComparison(pid, opts)]);
    expect([first.replayed, second.replayed].filter(Boolean)).toHaveLength(1);
    expect(first.runs.map((r) => r.runId)).toEqual(second.runs.map((r) => r.runId));
    expect(first.runs.map((r) => [r.mode, r.number, r.total])).toEqual([['off', 1, 1], ['on', 2, 1]]);
    expect(launches).toHaveLength(1);
    expect(launches[0].runIds).toEqual(first.runs.map((r) => r.runId));
    expect(launches[0].lanes).toHaveLength(1);
    expect(launches[0].lanes[0]).toHaveLength(2);
    await expect(runner.startComparison(pid, { ...opts, samples: 2 })).rejects.toMatchObject({ status: 409 });
    await db.prepare('DELETE FROM runs WHERE id=?').run(first.runs[0].runId);
    await expect(runner.startComparison(pid, opts)).rejects.toMatchObject({ status: 410 });
    expect(launches).toHaveLength(1);
  } finally {
    if (workflowWas === undefined) delete process.env.MM_WORKFLOW; else process.env.MM_WORKFLOW = workflowWas;
    if (launcherWas === undefined) delete globalThis.__mmLaunchWorkflow; else globalThis.__mmLaunchWorkflow = launcherWas;
  }
});

test('comparison rejects unrecognized search modes and starts only with an idempotency key', async () => {
  const { pid } = await setup();
  const req = (path, data) => dispatch(new Request(`http://test/api/projects/${pid}/runs${path}`, {
    method: 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json' },
  }));
  expect((await req('/estimate', { search_mode: 'anything', model_ids: [model] })).status).toBe(400);
  expect((await req('', { search_mode: 'both', model_ids: [model] })).status).toBe(400);
  expect(await db.prepare('SELECT COUNT(*) n FROM runs WHERE project_id=?').get(pid)).toEqual({ n: 0 });
});

test('paired diff excludes unmatched successful samples and compares the same cells', async () => {
  const reports = require('../../lib/reports');
  const { pid, qid } = await setup();
  const runs = await Promise.all([0, 1].map(async (mode) =>
    (await db.prepare("INSERT INTO runs(project_id,web_search,total,status) VALUES(?,?,2,'done')").run(pid, mode)).lastInsertRowid));
  const insert = db.prepare(`INSERT INTO responses(run_id,project_id,question_id,model_id,status,brand_mentioned,sample_idx)
    VALUES(?,?,?,?,'ok',?,?)`);
  await insert.run(runs[0], pid, qid, model, 0, 0);
  await insert.run(runs[0], pid, qid, model, 1, 1); // this sample failed in the other run
  await insert.run(runs[1], pid, qid, model, 1, 0);
  const comparison = await reports.diff(pid, runs[0], runs[1], { paired: true });
  expect(comparison).toMatchObject({ compared: 1, paired: true, before: { visibility: 0 }, after: { visibility: 1 } });
});

test('unsupported web tools fail a comparison leg instead of silently retrying without search', async () => {
  const openrouter = require('../../lib/openrouter');
  const previousKey = process.env.OPENROUTER_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'comparison_fixture_key';
  const requests = [];
  globalThis.fetch = async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return Response.json({ error: { message: 'No endpoints found that support tool use' } }, { status: 404 });
  };
  try {
    await expect(openrouter.chat({ model, question: 'A user question', webSearch: true, strictWeb: true })).rejects.toMatchObject({ status: 400 });
    expect(requests).toHaveLength(1);
    expect(requests[0].tools).toMatchObject([{ type: 'openrouter:web_search' }]);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = previousKey;
  }
});


test('member quotes keep budget safety signals and omit raw provider dollars', async () => {
  const { pid } = await setup({ budget_run: 0.0001 });
  const res = await dispatch(new Request(`http://test/api/projects/${pid}/runs/estimate`, {
    method: 'POST', body: JSON.stringify({ model_ids: [model], search_mode: 'both' }),
    headers: { 'content-type': 'application/json' },
  }), { admin: false, email: 'member@example.test' });
  expect(res.status).toBe(200);
  const quote = await res.json();
  expect(quote).toMatchObject({ calls: 2, exceeds_run_cap: true, exceeds_month_cap: false });
  expect(quote.estimated_check_credits).toBeGreaterThan(0);
  expect(quote).not.toHaveProperty('cost');
  expect(quote).not.toHaveProperty('month_spend');
  expect(quote).not.toHaveProperty('by_model');
  for (const leg of quote.breakdown) {
    expect(leg).not.toHaveProperty('cost');
    expect(leg).not.toHaveProperty('search_assumption');
  }
});
