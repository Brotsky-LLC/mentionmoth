import { expect, test } from '@playwright/test';

// Starting a run must return right away; the questions are answered in the background while the
// project shows the run's progress. (Regression: the request used to wait for the whole run.)
test.setTimeout(120_000);

test('Start run closes the dialog at once and the run continues in the background', async ({ page, request }) => {
  await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'GPT' }, { id: 'anthropic/claude-opus-5.5', name: 'Claude' }] } });
  const p = await (await request.post('/api/projects', { data: { name: 'Background Co', target_domain: 'background.test', brand_terms: ['Background Co'] } })).json();
  await request.post(`/api/projects/${p.id}/questions`, { data: { items: Array.from({ length: 12 }, (_, i) => ({ text: `Background question ${i + 1}?` })) } });

  await page.goto(`/app#/p/${p.id}`);
  await page.getByRole('button', { name: 'Run questions' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Run questions' });
  await expect(dialog.getByText(/24 calls/)).toBeVisible();
  const t0 = Date.now();
  await dialog.getByRole('button', { name: 'Start run' }).click();
  await expect(dialog).toBeHidden({ timeout: 5_000 });
  expect(Date.now() - t0).toBeLessThan(5_000);

  // the run is still going: the banner shows it, then it finishes on its own
  const runs = await (await request.get(`/api/projects/${p.id}/runs`)).json();
  expect(runs[0].status).toBe('running');
  await expect(page.getByText(/Run #\d+/).first()).toBeVisible();
  await expect.poll(async () => (await (await request.get(`/api/projects/${p.id}/runs`)).json())[0].status, { timeout: 90_000 }).toBe('done');
});

test('pending answers show a warning badge with the flapping moth as a loader', async ({ page, request }) => {
  const p = await (await request.post('/api/projects', { data: { name: 'Pending Co', target_domain: 'pending.test', brand_terms: ['Pending Co'] } })).json();
  await request.post(`/api/projects/${p.id}/questions`, { data: { items: [{ text: 'Pending question?' }] } });
  const run = await (await request.post(`/api/projects/${p.id}/runs`, { data: {} })).json();
  await expect.poll(async () => (await (await request.get(`/api/runs/${run.run_id}`)).json()).run.status, { timeout: 90_000 }).not.toBe('running');
  await page.route(`**/api/runs/${run.run_id}`, async (route) => {
    const json = await (await route.fetch()).json();
    json.responses = json.responses.map((x: any) => ({ ...x, status: 'pending' }));
    await route.fulfill({ json });
  });
  await page.goto(`/app#/p/${p.id}/runs/${run.run_id}`);
  const pill = page.getByRole('row').filter({ hasText: 'Pending question?' }).first().locator('[data-slot="badge"], .badge, span').filter({ hasText: /^pending$/ }).first();
  await expect(pill).toBeVisible();
  await expect(pill.locator('.mm-moth.is-looping')).toHaveCount(1);
  expect(await pill.locator('.mm-wing-l').evaluate((el) => getComputedStyle(el).animationName)).toBe('mm-flap');
  const color = await pill.evaluate((el) => getComputedStyle(el).color);
  const red = await page.evaluate(() => { const d = document.createElement('span'); d.className = 'text-destructive-foreground'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  expect(color).not.toBe(red);
});
