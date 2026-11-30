const { test, expect } = require('bun:test');
const { billingEconomics } = require('../../lib/billingEconomics');
const { db, makeProject, makeQuestion } = require('./helpers');

const admin = { ok: true, admin: true, email: 'platform-admin@example.test' };

test('billing analytics require verified platform admin access', async () => {
  await expect(billingEconomics({ reason: 'signed-out' })).rejects.toMatchObject({ status: 401 });
  await expect(billingEconomics({ ok: true, orgAdmin: true, email: 'member@example.test' })).rejects.toMatchObject({ status: 403 });
  await expect(billingEconomics({ ...admin, local: true })).rejects.toMatchObject({ status: 503 });
});

test('counts recent recorded costs once, without attributing legacy usage or inventing revenue', async () => {
  const previous = await billingEconomics(admin);
  const project = await makeProject();
  const question = await makeQuestion(project);
  try {
    const run = (await db.prepare('INSERT INTO runs(project_id,cost) VALUES (?,999)').run(project)).lastInsertRowid;
    await db.prepare('INSERT INTO responses(run_id,project_id,question_id,model_id,cost,judge_cost) VALUES (?,?,?,?,?,?)')
      .run(run, project, question, 'test/model', 0.125, 0.25);
    await db.prepare("INSERT INTO insights(project_id,kind,cost) VALUES (?,'summary',0.5)").run(project);
    await db.prepare("INSERT INTO insights(project_id,kind,cost,created_at) VALUES (?,'old',18,now()-interval '31 days')").run(project);
    const out = await billingEconomics(admin);
    expect(out).toMatchObject({ windowDays: 30, currency: 'USD', orgRevenue: null, orgProviderCost: null });
    expect(out.unattributedModelCost).toBeCloseTo((previous.unattributedModelCost ?? 0) + 0.875);
  } finally {
    await db.prepare('DELETE FROM projects WHERE id=?').run(project);
  }
});
