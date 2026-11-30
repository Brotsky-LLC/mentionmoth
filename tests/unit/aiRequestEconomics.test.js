const { test, expect } = require('bun:test');
const { aiRequestEconomics, parseQuery, summarizeCost } = require('../../lib/aiRequestEconomics');
const { saveProviderAttempt } = require('../../lib/aiProviderAttempts');
const { db, makeProject, makeQuestion } = require('./helpers');

const admin = { ok: true, admin: true, email: 'platform-admin@example.test' };

test('only verified platform admins can read request-level costs', async () => {
  await expect(aiRequestEconomics({ reason: 'signed-out' })).rejects.toMatchObject({ status: 401 });
  await expect(aiRequestEconomics({ ok: true, orgAdmin: true, email: 'member@example.test' })).rejects.toMatchObject({ status: 403 });
  await expect(aiRequestEconomics({ ...admin, local: true })).rejects.toMatchObject({ status: 503 });
});

test('unknown cost and revenue do not become zero or misleading profit', () => {
  for (const value of [null, 0, -1, Infinity, NaN]) {
    expect(summarizeCost(value)).toEqual({ recordedModelCostUsd: null, breakEvenRevenueUsd: null, revenueUsd: null, grossProfitUsd: null });
  }
  expect(summarizeCost(0.00017)).toEqual({ recordedModelCostUsd: 0.00017, breakEvenRevenueUsd: 0.00017, revenueUsd: null, grossProfitUsd: null });
  expect(() => parseQuery(new URLSearchParams({ kind: 'other' }))).toThrow('Invalid');
  expect(() => parseQuery(new URLSearchParams({ after: 'nope' }))).toThrow('Invalid');
});

test('queries recorded model activity, including very old activity, uses stable pages, and does not expose prompt or outputs', async () => {
  const project = await makeProject();
  const question = await makeQuestion(project);
  try {
    const run = (await db.prepare('INSERT INTO runs(project_id,web_search,cost,number) VALUES (?,1,999,1)').run(project)).lastInsertRowid;
    const date = '2020-01-01T11:00:00.123456Z';
    await db.prepare(`INSERT INTO responses(run_id,project_id,question_id,model_id,status,prompt_tokens,completion_tokens,cost,judge_cost,content,created_at)
        VALUES (?,?,?, 'model/test','ok',100,50,0.1234,0.0234,'not part of the admin payload',?),
        (?,?,?, 'model/pending','pending',NULL,NULL,NULL,0,NULL,?)`)
      .run(run, project, question, date, run, project, question, date);
    await db.prepare(`INSERT INTO insights(project_id, kind, model, cost, content, created_at)
        SELECT ?, 'summary', 'model/summary', 0.01, 'not part of the admin payload', ?::timestamptz FROM generate_series(1,51)`).run(project, date);

    const [answers, scores] = await Promise.all(['answer', 'scoring'].map((kind) => aiRequestEconomics(admin, new URLSearchParams({ kind }))));
    expect(answers.entries.find((entry) => entry.model === 'model/test')).toMatchObject({
      timestamp: date, runNumber: 1, recordedModelCostUsd: 0.1234, inputTokens: 100, outputTokens: 50, webSearchRequested: true, revenueUsd: null,
    });
    expect(answers.entries.some((entry) => entry.model === 'model/pending')).toBe(false);
    expect(scores.entries.find((entry) => entry.timestamp === date)).toMatchObject({ feature: 'Answer scoring (combined)', recordedModelCostUsd: 0.0234, model: null });

    const entries = [];
    let after = null;
    do {
      const params = new URLSearchParams({ kind: 'insight', ...(after ? { after } : {}) });
      const page = await aiRequestEconomics(admin, params);
      entries.push(...page.entries);
      after = page.nextCursor;
      expect(entries.length).toBeLessThan(200);
    } while (after);
    const recorded = entries.filter((entry) => entry.model === 'model/summary');
    expect(recorded).toHaveLength(51);
    expect(new Set(recorded.map((r) => r.id)).size).toBe(51);
    expect(JSON.stringify({ entries, answers, scores })).not.toContain('not part of the admin payload');
  } finally {
    await db.prepare('DELETE FROM projects WHERE id=?').run(project);
  }
});


test('provider attempts keep exact zero, leave missing costs unknown, and never keep payloads', async () => {
  const projectId = await makeProject();
  const base = { projectId, feature: 'Answer', requestedModel: 'fixture/dedicated-test', webSearchRequested: true, started: new Date() };
  try {
    await saveProviderAttempt({ ...base, status: 200, ok: true, result: {
      usage: { cost: 0, input_tokens: 12, output_tokens: 8 },
      output_text: 'never store this output',
    } });
    await saveProviderAttempt({ ...base, status: 429, ok: false, result: {
      error: { message: 'never store this provider error' },
    } });
    const attempts = (await aiRequestEconomics(admin, new URLSearchParams({ kind: 'attempt' }))).entries
      .filter((entry) => entry.model === base.requestedModel);
    expect(attempts).toHaveLength(2);
    expect(attempts.find((entry) => entry.status === 'ok')).toMatchObject({
      recordedModelCostUsd: 0, inputTokens: 12, outputTokens: 8, webSearchRequested: true,
    });
    expect(attempts.find((entry) => entry.status === 'error')).toMatchObject({
      recordedModelCostUsd: null, inputTokens: null, outputTokens: null, grossProfitUsd: null,
    });
    expect(JSON.stringify(attempts)).not.toContain('never store this');
    expect((await aiRequestEconomics(admin)).entries.every((item) => item.kind !== 'attempt')).toBe(true);
  } finally {
    await db.prepare('DELETE FROM ai_provider_attempts WHERE project_id=?').run(projectId);
    await db.prepare('DELETE FROM projects WHERE id=?').run(projectId);
  }
});
