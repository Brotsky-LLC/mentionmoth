const { expect, test } = require('bun:test');
const { db, makeProject, makeQuestion } = require('./helpers');
const { estimate, estimateComparison } = require('../../lib/runner');

test('quotes scoring per answer and a single summary per run, separately from answer costs', async () => {
  const priorJudge = await db.getSetting('judge_enabled'), priorSummary = await db.getSetting('auto_summary');
  const project = await makeProject();
  const question = await makeQuestion(project);
  const model = 'test/ai-feature-preview';
  await db.prepare("INSERT INTO tracked_models(id,name,enabled,web_mode,prompt_price,completion_price) VALUES (?,'Test assistant',1,'tool',0.000001,0.000002)").run(model);
  try {
    const run = (await db.prepare("INSERT INTO runs(project_id,web_search,total,status) VALUES (?,0,1,'done')").run(project)).lastInsertRowid;
    await db.prepare(`INSERT INTO responses(run_id,project_id,question_id,model_id,status,cost,judge_cost,prompt_tokens,completion_tokens)
      VALUES(?,?,?,?,'ok',0.0025,0.0015,100,100)`).run(run, project, question, model);
    await db.prepare("INSERT INTO insights(project_id,kind,ref,cost) VALUES (?,'run_summary',?,0.013)").run(project, run);
    await db.setSetting('judge_enabled', '1');
    await db.setSetting('auto_summary', '1');
    const opts = { modelIds: [model], questionIds: [question], samples: 2 };
    const quote = await estimate(project, opts);
    expect(quote).toMatchObject({ calls: 2, estimated_check_credits: 2.5, estimated_credit_breakdown: { answers: 0.5, scoring: 0.5, summary: 1.5 } });
    const pair = await estimateComparison(project, opts);
    expect(pair.estimated_credit_breakdown.summary).toBe(3);
    expect(pair.estimated_check_credits).toBe(pair.breakdown[0].estimated_check_credits + pair.breakdown[1].estimated_check_credits);

    await db.setSetting('judge_enabled', '0');
    await db.setSetting('auto_summary', '0');
    expect(await estimate(project, opts)).toMatchObject({ estimated_check_credits: 0.5, estimated_credit_breakdown: { answers: 0.5, scoring: 0, summary: 0 } });
  } finally {
    await db.setSetting('judge_enabled', priorJudge ?? null);
    await db.setSetting('auto_summary', priorSummary ?? null);
    await db.prepare('DELETE FROM projects WHERE id=?').run(project);
    await db.prepare('DELETE FROM tracked_models WHERE id=?').run(model);
  }
});
