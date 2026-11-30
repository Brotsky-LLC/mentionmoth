import { expect, test } from 'bun:test';
import { checkCredits, usageDisplay } from '../../src/lib/usageDisplay';
import { dispatch } from '../../lib/api';

test('non-admin display only uses explicit credit metering, not provider costs', () => {
  expect(usageDisplay(false, 3.45, 0.25)).toBe('0.25 check credits');
  expect(usageDisplay(false, 3.45, null)).toBe('Check credits unavailable');
  expect(usageDisplay(true, 3.45, 0.25)).toBe('$3.45');
  expect(checkCredits(1)).toBe('1 check credit');
  expect(checkCredits(0)).toBe('0 check credits');
  expect(checkCredits(0.0001)).toBe('<0.001 check credits');
  expect(checkCredits(-1)).toBe('Check credits unavailable');
  expect(checkCredits(Infinity)).toBe('Check credits unavailable');
});

test('non-admins cannot load the dedicated provider-cost report directly', async () => {
  const req = new Request('https://example.test/api/projects/prj_fixture/reports/cost');
  expect((await dispatch(req, { admin: false, email: 'member@example.test' })).status).toBe(403);
});

test('answer CSV only exports provider cost columns for platform admins', async () => {
  const { db, makeProject, makeQuestion } = await import('./helpers');
  const project = await makeProject();
  const question = await makeQuestion(project);
  try {
    const run = (await db.prepare('INSERT INTO runs(project_id) VALUES (?)').run(project)).lastInsertRowid;
    await db.prepare('INSERT INTO responses(run_id,project_id,question_id,model_id,cost,judge_cost) VALUES (?,?,?,?,?,?)')
      .run(run, project, question, 'fixture/model', 2.75, 4.25);
    const get = async (admin: boolean) => (await dispatch(
      new Request(`https://example.test/api/projects/${project}/export.csv`), { admin, email: 'fixture@example.test' },
    )).text();
    expect((await get(true)).split('\n')[0].split(',')).toContain('judge_cost');
    const member = await get(false);
    expect(member.split('\n')[0].split(',')).not.toContain('cost');
    expect(member.split('\n')[0].split(',')).not.toContain('judge_cost');
    expect(member).not.toContain('2.75');
  } finally {
    await db.prepare('DELETE FROM projects WHERE id=?').run(project);
  }
});

test('organization balance distinguishes unknown credit balance from verified zero', async () => {
  const { organizationBalanceLabel } = await import('../../src/lib/usageDisplay');
  expect(organizationBalanceLabel(null)).toBe('Balance not available yet');
  expect(organizationBalanceLabel(undefined)).toBe('Balance not available yet');
  expect(organizationBalanceLabel(-1)).toBe('Balance not available yet');
  expect(organizationBalanceLabel(0)).toBe('0 check credits remaining');
  expect(organizationBalanceLabel(1)).toBe('1 check credit remaining');
  expect(organizationBalanceLabel(750.25)).toBe('750.25 check credits remaining');
});
