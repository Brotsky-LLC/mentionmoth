import { expect, test } from 'bun:test';
const { db, makeProject, makeQuestion } = require('./helpers');

// The judge records which model scored an answer and its tokens, summed over rescoring.
test('scoring records its model, cost and tokens', async () => {
  const calls = [];
  const openrouter = require('../../lib/openrouter');
  const real = openrouter.complete;
  openrouter.complete = async (opts) => { calls.push(opts.kind); return { json: { mentioned: true, recommended: false, rank: 2, tools_mentioned: [] }, cost: 0.002, model: 'judge/model-a', inputTokens: 800, outputTokens: 90 }; };
  try {
  const { judgeResponse } = require('../../lib/judge');
  const project = await makeProject();
  const question = await makeQuestion(project);
  const run = (await db.prepare('INSERT INTO runs(project_id,web_search,cost,number) VALUES (?,0,0,1)').run(project)).lastInsertRowid;
  const id = (await db.prepare(`INSERT INTO responses(run_id,project_id,question_id,model_id,status,content) VALUES (?,?,?,'m/x','ok','Acme is great') RETURNING id`).get(run, project, question)).id;
  await judgeResponse(id);
  await judgeResponse(id);
  const row = await db.prepare('SELECT judge_model, judge_cost, judge_prompt_tokens, judge_completion_tokens, brand_position FROM responses WHERE id=?').get(id);
  expect(calls).toEqual(['judge', 'judge']);
  expect(row).toMatchObject({ judge_model: 'judge/model-a', judge_prompt_tokens: 1600, judge_completion_tokens: 180, brand_position: 2 });
  expect(row.judge_cost).toBeCloseTo(0.004, 9);
  } finally { openrouter.complete = real; }
});
