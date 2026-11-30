import { expect, test } from '@playwright/test';

// A failed answer can be asked again on its own, from the run's answer list or the answer page.
// (The mock fails every call to a mistral model, so the retried answer fails again: counts must still add up.)
test.setTimeout(120_000);

test('a failed answer has its own Retry, and retrying it keeps the run counts right', async ({ page, request }) => {
  await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'GPT' }, { id: 'mistralai/mistral-large', name: 'Mistral' }] } });
  const p = await (await request.post('/api/projects', { data: { name: 'Retry One Co', target_domain: 'retryone.test', brand_terms: ['Retry One Co'] } })).json();
  await request.post(`/api/projects/${p.id}/questions`, { data: { items: [{ text: 'Which retry tool is best?' }] } });
  const run = await (await request.post(`/api/projects/${p.id}/runs`, { data: { force: true } })).json();
  const runOf = async () => (await (await request.get(`/api/runs/${run.run_id}`)).json());
  await expect.poll(async () => (await runOf()).run.status, { timeout: 60_000 }).toBe('done');
  const first = await runOf();
  const failed = first.responses.find((x: any) => x.status === 'error');
  const ok = first.responses.find((x: any) => x.status === 'ok');
  expect(failed && ok).toBeTruthy();
  expect([first.run.completed, first.run.failed]).toEqual([2, 1]);

  // only failed answers can be retried
  expect((await request.post(`/api/responses/${ok.id}/retry`, { data: {} })).status()).toBe(400);

  await page.goto(`/app#/p/${p.id}/runs/${run.run_id}`);
  const row = page.getByRole('row').filter({ hasText: 'Mistral' });
  await expect(row.getByText(/model not available/)).toBeVisible(); // the reason is shown, not only in a tooltip
  await row.getByRole('button', { name: `Retry answer #${failed.id}` }).click();
  await expect(page.getByText('Asking again')).toBeVisible();
  await expect.poll(async () => (await runOf()).run.status, { timeout: 60_000 }).toBe('done');
  const after = await runOf();
  expect([after.run.completed, after.run.failed, after.run.total]).toEqual([2, 1, 2]);

  await page.goto(`/app#/p/${p.id}/a/${failed.id}`);
  await expect(page.getByRole('button', { name: 'Retry this answer' })).toBeVisible();
});
