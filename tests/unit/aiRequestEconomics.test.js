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
    // Scoring records its model and tokens (lib/judge.js), so they show per answer.
    await db.prepare("UPDATE responses SET judge_model='judge/model', judge_prompt_tokens=900, judge_completion_tokens=120 WHERE run_id=? AND model_id='model/test'").run(run);
    const rescored = await aiRequestEconomics(admin, new URLSearchParams({ kind: 'scoring' }));
    expect(rescored.entries.find((entry) => entry.timestamp === date)).toMatchObject({ model: 'judge/model', inputTokens: 900, outputTokens: 120 });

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

test('credits follow the check-credit policy and revenue uses the credit source rate', () => {
  const { creditsUsed, estimateEconomics } = require('../../lib/aiRequestEconomics');
  expect(creditsUsed('answer', 'Answer', 0.0123)).toBe(1.25); // 1.23 cents → 4.92 quarters → 5 quarters
  expect(creditsUsed('scoring', 'Answer scoring (combined)', 0.0001)).toBe(0.25); // scoring minimum: one quarter
  expect(creditsUsed('insight', 'run_summary', 0.0001)).toBe(1); // summary minimum: four quarters
  // Platform costs use no credits.
  for (const feature of ['question_ideas', 'variants', 'brief', 'chat', 'actions', 'field_suggestion', 'competitor_logo']) expect(creditsUsed('insight', feature, 0.05)).toBe(0);
  expect(creditsUsed('attempt', 'AI feature', 0.05)).toBe(0);
  expect(creditsUsed('answer', 'Answer', null)).toBeNull();

  const rate = (plan, source) => (source === 'credit_pack' ? 0.09 : { starter: 0.0975, team: 0.099 }[plan] ?? null);
  const paid = estimateEconomics({ kind: 'answer', feature: 'Answer', cost: 0.0123, plan: 'starter', source: 'subscription' }, rate);
  expect(paid).toMatchObject({ creditsUsed: 1.25, creditSource: 'subscription', revenuePerCreditUsd: 0.0975, revenueUsd: 0.121875, grossProfitUsd: 0.109575 });
  expect(estimateEconomics({ kind: 'answer', feature: 'Answer', cost: 0.0123, plan: 'team', source: 'credit_pack' }, rate))
    .toMatchObject({ creditSource: 'credit_pack', revenuePerCreditUsd: 0.09, revenueUsd: 0.1125 });
  // Free tier and usage beyond the allowance earn nothing: the model cost is a loss.
  for (const [plan, source] of [['free', undefined], ['team', 'over_allowance']]) {
    expect(estimateEconomics({ kind: 'answer', feature: 'Answer', cost: 0.02, plan, source }, rate))
      .toMatchObject({ revenueUsd: 0, grossProfitUsd: -0.02, revenuePerCreditUsd: 0 });
  }
  expect(estimateEconomics({ kind: 'answer', feature: 'Answer', cost: 0.02, plan: 'free' }, rate).creditSource).toBe('free');
  // Platform costs earn nothing, on any plan, and are a loss of their model cost.
  expect(estimateEconomics({ kind: 'insight', feature: 'question_ideas', cost: 0.03, plan: 'team' }, rate))
    .toMatchObject({ creditsUsed: 0, creditSource: 'platform', revenueUsd: 0, grossProfitUsd: -0.03 });
  expect(estimateEconomics({ kind: 'insight', feature: 'field_suggestion', cost: 0.03, plan: null }, rate)).toMatchObject({ creditSource: 'platform', grossProfitUsd: -0.03 });
  // No organization (no plan), no cost, or no provider rate: unknown, never a made-up zero.
  expect(estimateEconomics({ kind: 'answer', feature: 'Answer', cost: 0.02, plan: null }, rate)).toMatchObject({ revenueUsd: null, grossProfitUsd: null, creditSource: null });
  expect(estimateEconomics({ kind: 'answer', feature: 'Answer', cost: null, plan: 'starter' }, rate)).toMatchObject({ creditsUsed: null, revenueUsd: null });
  expect(estimateEconomics({ kind: 'answer', feature: 'Answer', cost: 0.02, plan: 'agency', source: 'subscription' }, rate)).toMatchObject({ revenueUsd: null, grossProfitUsd: null });
});

test('credit sources replay each organization’s month: allowance first, then packs, else over allowance', async () => {
  const { creditSources } = require('../../lib/aiRequestEconomics');
  const { randomUUID } = require('node:crypto');
  const orgs = [randomUUID(), randomUUID()];
  for (const id of orgs) await db.prepare('INSERT INTO owned_organizations (id,name,slug,project_plan) VALUES (?,?,?,?)').run(id, 'Src', `src-${id.slice(0, 8)}`, 'starter');
  const rows = [];
  for (const org of orgs) {
    const project = await makeProject();
    await db.prepare('UPDATE projects SET owned_organization_id=? WHERE id=?').run(org, project);
    const question = await makeQuestion(project);
    const run = (await db.prepare('INSERT INTO runs(project_id,web_search,cost,number) VALUES (?,0,0,1)').run(project)).lastInsertRowid;
    // Three answers of 1 credit each (0.01 USD) in March 2021.
    for (let i = 0; i < 3; i++) {
      const at = `2021-03-0${i + 1}T00:00:00.000000Z`;
      const seq = (await db.prepare(`INSERT INTO responses(run_id,project_id,question_id,model_id,status,cost,created_at)
        VALUES (?,?,?,'m/x','ok',0.01,?) RETURNING seq`).get(run, project, question, at)).seq;
      rows.push({ kind: 'answer', seq, organization_id: org, plan: 'starter', cost: 0.01, timestamp: at });
    }
  }
  // An allowance of 2 credits a month: the third request runs over it. Only the first org bought packs.
  const sources = await creditSources(rows, { monthlyCredits: () => 2, hasPacks: async () => new Set([orgs[0]]) });
  expect(rows.map((r) => sources.get('answer:' + r.seq))).toEqual(['subscription', 'subscription', 'credit_pack', 'subscription', 'subscription', 'over_allowance']);
});
