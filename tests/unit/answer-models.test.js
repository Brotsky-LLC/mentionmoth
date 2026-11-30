import { expect, test } from 'bun:test';
import { db, makeProject, makeQuestion } from './helpers';
import { modelChoices, preferredModelAnswer } from '../../src/lib/answerModels';
import runner from '../../lib/runner';
import reports from '../../lib/reports';
import or from '../../lib/openrouter';

const model = { id: 'fixture/answer-extra', name: 'Extra model', provider: 'fixture', supports_tools: true, prompt_price: 0.000002, completion_price: 0.00001 };
const unsupported = { ...model, id: 'fixture/answer-no-tools', supports_tools: false };
const catalog = [model, unsupported, { ...model, id: 'fixture/existing' }, { ...model, id: 'fixture/existing-resolved' }];
const result = { content: 'Acme is a synthetic recommendation.', prompt_tokens: 10, completion_tokens: 20, cost: 0.001, latency_ms: 2, citations: [] };

async function fixture(fields = {}, web = 0) {
  const pid = await makeProject({ openrouter_api_key: 'fixture-key', personas: '[{"name":"Operator","prompt":"Fixture context"}]', ...fields });
  const qid = await makeQuestion(pid);
  const run = await db.prepare("INSERT INTO runs(project_id, status, web_search, total, completed, cost, settings) VALUES (?, 'done', ?, 1, 1, 0.05, ?)").run(pid, web, JSON.stringify({ maxTokens: 2000, temperature: 0.25 }));
  const runId = run.lastInsertRowid;
  const row = await db.prepare("INSERT INTO responses(run_id,project_id,question_id,model_id,resolved_model,persona,status,cost) VALUES (?,?,?,'fixture/existing','fixture/existing-resolved','Operator','ok',0.05)").run(runId, pid, qid);
  return { pid, qid, runId, rid: row.lastInsertRowid };
}

test('switcher keeps the equivalent persona and sample when available', () => {
  const rows = [
    { id: 'other', model_id: 'b', persona: '', sample_idx: 0 },
    { id: 'same-person', model_id: 'b', persona: 'Operator', sample_idx: 0 },
    { id: 'same-both', model_id: 'b', persona: 'Operator', sample_idx: 1 },
    { id: 'a1', model_id: 'a', persona: '', sample_idx: 0 },
  ];
  expect(modelChoices(rows).map((m) => m.model_id)).toEqual(['b', 'a']);
  expect(preferredModelAnswer(rows, 'b', 'Operator', 1).id).toBe('same-both');
  expect(preferredModelAnswer(rows, 'b', 'Operator', 9).id).toBe('same-person');
});

test('add a catalog model exactly once to the same run and question, preserving answer settings', async () => {
  const { pid, qid, runId, rid } = await fixture({}, 1);
  const otherQuestion = await makeQuestion(pid, 'Other question');
  const oldCatalog = or.getCatalog, oldChat = or.chat;
  const judge = await db.getSetting('judge_enabled');
  const calls = [];
  try {
    await db.setSetting('judge_enabled', '0');
    or.getCatalog = async () => catalog;
    or.chat = async (args) => { calls.push(args); return result; };
    expect((await runner.additionalModelOptions(rid)).flatMap((g) => g.items.map((m) => m.id))).toEqual([model.id]);
    expect((await runner.askAdditionalModel(rid, 'fixture/existing-resolved')).responseId).toBe(rid);
    await expect(runner.askAdditionalModel(rid, unsupported.id)).rejects.toMatchObject({ status: 400 });
    const outcomes = await Promise.all([runner.askAdditionalModel(rid, model.id), runner.askAdditionalModel(rid, model.id)]);
    await Promise.all(outcomes.map((r) => r.done));
    expect(outcomes.filter((r) => !r.existing)).toHaveLength(1);
    expect(outcomes[0].responseId).toBe(outcomes[1].responseId);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ model: model.id, webSearch: true, temperature: 0.25, maxTokens: 2000, systemPrompt: 'About the person asking: Fixture context' });
    expect(await db.prepare('SELECT run_id, question_id, persona, status FROM responses WHERE id=?').get(outcomes[0].responseId))
      .toEqual({ run_id: runId, question_id: qid, persona: 'Operator', status: 'ok' });
    expect(await db.prepare('SELECT total, completed, failed, status FROM runs WHERE id=?').get(runId)).toEqual({ total: 2, completed: 2, failed: 0, status: 'done' });
    const [trend] = await reports.runTrend(pid, { allModels: true, persona: '*' });
    expect(trend).toMatchObject({ visibility: 0, answered: 2, added_answers: 1 });
    expect(trend.cost).toBeCloseTo(0.051);
    expect((await db.prepare('SELECT COUNT(*) n FROM responses WHERE question_id=?').get(otherQuestion)).n).toBe(0);
    expect((await runner.additionalModelOptions(rid)).flatMap((g) => g.items)).toHaveLength(0);
  } finally {
    or.getCatalog = oldCatalog; or.chat = oldChat;
    await db.setSetting('judge_enabled', judge);
    await db.prepare('DELETE FROM projects WHERE id=?').run(pid);
  }
});

test('rejects over-budget and unadmitted BYOK runs before creating an answer', async () => {
  const { pid, runId, rid } = await fixture({ budget_run: 0.06 });
  const oldCatalog = or.getCatalog;
  const previousOrg = process.env.MM_FREE_BYOK_ORG_ID;
  try {
    or.getCatalog = async () => catalog;
    await expect(runner.askAdditionalModel(rid, model.id)).rejects.toMatchObject({ status: 400, budget: true });
    process.env.MM_FREE_BYOK_ORG_ID = 'org_FixtureAnswerModel';
    await expect(runner.askAdditionalModel(rid, model.id)).rejects.toMatchObject({ status: 409 });
    expect((await db.prepare('SELECT total FROM runs WHERE id=?').get(runId)).total).toBe(1);
  } finally {
    if (previousOrg == null) delete process.env.MM_FREE_BYOK_ORG_ID;
    else process.env.MM_FREE_BYOK_ORG_ID = previousOrg;
    or.getCatalog = oldCatalog;
    await db.prepare('DELETE FROM projects WHERE id=?').run(pid);
  }
});
