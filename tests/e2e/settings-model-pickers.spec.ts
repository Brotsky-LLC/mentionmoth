import { expect, test } from '@playwright/test';

// The mock OpenRouter catalog includes "~anthropic/claude-haiku-latest" (the default scoring model) and Claude Haiku 5.5.
test('scoring and assistant models are searchable selectors that save immediately', async ({ page, request }) => {
  await page.goto('/app#/settings');
  const scoring = page.getByRole('combobox', { name: 'Scoring model' });
  const assistant = page.getByRole('combobox', { name: 'Assistant model' });
  await expect(scoring).toContainText('~anthropic/claude-haiku-latest');
  await expect(assistant).toContainText('~anthropic/claude-sonnet-latest');

  await scoring.click();
  const list = page.getByRole('listbox');
  await expect(list.getByText('Always newest (auto-updating)')).toBeVisible();
  await page.getByRole('combobox', { name: 'Search scoring model' }).fill('haiku 5.5');
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.getByRole('option', { name: /Claude Haiku 5\.5/ }).click();

  await expect(page.getByText('Scoring model saved')).toBeVisible();
  await expect(scoring).toContainText('anthropic/claude-haiku-5.5');
  await expect.poll(async () => (await (await request.get('/api/settings')).json()).judge_model).toBe('anthropic/claude-haiku-5.5');

  // Assistant model picker is independent
  await assistant.click();
  await page.getByRole('combobox', { name: 'Search assistant model' }).fill('gemini pro latest');
  await page.getByRole('option', { name: /Gemini Pro Latest/ }).click();
  await expect.poll(async () => (await (await request.get('/api/settings')).json()).assistant_model).toBe('~google/gemini-pro-latest');
  await expect.poll(async () => (await (await request.get('/api/settings')).json()).judge_model).toBe('anthropic/claude-haiku-5.5');

  // Persisted across reload
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Scoring model' })).toContainText('anthropic/claude-haiku-5.5');
  await expect(page.getByRole('combobox', { name: 'Assistant model' })).toContainText('~google/gemini-pro-latest');
});

test('search with no matches says so', async ({ page }) => {
  await page.goto('/app#/settings');
  await page.getByRole('combobox', { name: 'Scoring model' }).click();
  await page.getByRole('combobox', { name: 'Search scoring model' }).fill('zzz-no-such-model');
  await expect(page.getByText('No models match.')).toBeVisible();
});

test('the API rejects a model id that is not in the catalog', async ({ request }) => {
  const r = await request.put('/api/settings', { data: { judge_model: 'made-up/model' } });
  expect(r.status()).toBe(400);
  expect((await r.json()).error).toContain("isn't an OpenRouter model");
});
