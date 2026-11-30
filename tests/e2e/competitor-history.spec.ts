import { expect, test } from '@playwright/test';
import pg from 'pg';

const utcDay = (offset: number) => new Date(Date.now() - offset * 86400_000).toISOString().slice(0, 10);
const dayLabel = (offset: number) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(utcDay(offset)));

test('a run lists competitors across models and charts first and repeat appearances by date', async ({ page }) => {
  const dbName = process.env.E2E_DB_NAME || '';
  if (!/^aqt_e2e_\d+_[a-z0-9]+$/.test(dbName)) throw new Error('Refusing to seed a non-test database.');
  const url = new URL(process.env.TEST_DATABASE_URL || 'postgres://mentionmoth:mentionmoth@127.0.0.1:5433/postgres');
  url.pathname = '/' + dbName;
  const db = new pg.Client({ connectionString: url.href });
  await db.connect();
  let projectId: string | undefined;
  try {
    projectId = (await db.query(`INSERT INTO projects (name,brand_terms,competitor_terms) VALUES ('Own Product','["Own Product"]',$1) RETURNING id`,
      [JSON.stringify([{ name: 'Old Rival', terms: ['Old Rival'] }, { name: 'Never Named', terms: [] }])])).rows[0].id;
    const q = (await db.query(`INSERT INTO questions (project_id,text) VALUES ($1,'What can do this?') RETURNING id`, [projectId])).rows[0].id;
    const addRun = async (number: number, offset: number) => (await db.query(`INSERT INTO runs (project_id,status,created_at,number)
      VALUES ($1,'done',$2,$3) RETURNING id`, [projectId, utcDay(offset) + 'T12:00:00Z', number])).rows[0].id;
    const addAnswer = async (runId: string, model: string, names: string[]) => db.query(`INSERT INTO responses (run_id,project_id,question_id,model_id,status,content,judged,judge)
      VALUES ($1,$2,$3,$4,'ok',$5,1,$6)`, [runId, projectId, q, model, names.join(', '), JSON.stringify({ alternatives_named: names })]);
    await addAnswer(await addRun(1, 100), 'fixture/model-a', ['Old Rival']);
    await addAnswer(await addRun(2, 5), 'fixture/model-a', ['Old Rival']);
    const current = await addRun(3, 2);
    await addAnswer(current, 'fixture/model-a', ['Old Rival', 'New Rival', 'Own Product']);
    await addAnswer(current, 'fixture/model-b', ['New-Rival']);
    await addAnswer(await addRun(4, 0), 'fixture/model-a', []);

    await page.goto(`/app#/p/${projectId}/runs/${current}`);
    const summary = page.getByRole('region', { name: 'Competitors in this run' });
    await expect(summary.getByText('1 first seen in this run · 2 completed answers across 2 models.')).toBeVisible();
    const fresh = summary.getByRole('row', { name: /New Rival/ });
    await expect(fresh.getByText('First seen in this run', { exact: true })).toBeVisible();
    await expect(fresh.getByRole('link', { name: 'fixture/model-a' })).toHaveAttribute('href', /\/a\/ans_/);
    await expect(fresh.getByRole('link', { name: 'fixture/model-b' })).toBeVisible();
    await expect(summary.getByRole('row', { name: /Old Rival/ }).getByText(`First seen ${dayLabel(100)}`)).toBeVisible();
    await expect(summary.getByText('Own Product')).toHaveCount(0);
    await summary.getByRole('link', { name: 'View history' }).click();

    await expect(page.getByRole('heading', { name: 'Competitor appearances over time' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Saved competitors' }).getByRole('row', { name: /Never Named/ })).toContainText('Not seen yet');
    await page.getByRole('combobox', { name: 'Competitor' }).click();
    await page.getByRole('option', { name: 'Old Rival' }).click();
    await expect(page.getByRole('img', { name: 'Old Rival answers by date' })).toBeVisible();
    const dates = page.getByRole('table', { name: 'Old Rival appearance dates' });
    await expect(dates.getByText(dayLabel(5))).toBeVisible();
    await expect(dates.getByText(dayLabel(2))).toBeVisible();
    await expect(dates.getByText(dayLabel(100))).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Date range' }).click();
    await page.getByRole('option', { name: 'All time' }).click();
    await expect(dates.getByText(dayLabel(100))).toBeVisible();
    await expect(page.getByRole('img', { name: 'Old Rival answers by date' }).locator('circle')).toHaveCount(4);
  } finally {
    if (projectId) await db.query('DELETE FROM projects WHERE id=$1', [projectId]);
    await db.end();
  }
});
