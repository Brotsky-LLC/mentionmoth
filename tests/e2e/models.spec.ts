import { expect, test } from '@playwright/test';

// Models page: curated quick-add sets with costs, company filter, per-answer and full-run estimates.
test('quick-add sets, company filter and cost estimates', async ({ page, request }) => {
  await request.put('/api/models', { data: { models: [] } });
  const p = await (await request.post('/api/projects', { data: { name: 'Models Co', target_domain: 'models.test', brand_terms: ['Models Co'] } })).json();
  await request.post(`/api/projects/${p.id}/questions`, { data: { items: [{ text: 'Best model tracker?' }, { text: 'Cheapest model tracker?' }] } });

  await page.goto('/app#/models');
  const sets = page.getByTestId('quick-sets');
  for (const label of ['Add free', 'Add popular', 'Add small', 'Add medium', 'Add large']) await expect(sets.getByText(label)).toBeVisible();
  await expect(page.getByTestId('set-free')).toContainText('V4.1 (free)');
  await expect(page.getByTestId('set-small')).toContainText(/Astra Nano|Flash Lite/);
  await expect(page.getByTestId('set-large')).toContainText('per question');

  // adding a set fills the Tracking panel with per-model and full-run estimates
  await page.getByTestId('set-small').click();
  await expect(page.getByTestId('set-small')).toContainText('added');
  await expect(page.getByTestId('model-estimate').first()).toContainText(/tokens · \$[\d.]+\/answer/);
  const total = page.getByTestId('run-estimate');
  await expect(total).toContainText('Estimated cost');
  await expect(total).toContainText(/Full run: \d+ active questions × 2 models/);

  // company filter: only that company's models in the catalog table
  const filter = page.getByRole('group', { name: 'Filter by company' });
  await filter.getByRole('button', { name: /^Anthropic/ }).click();
  await expect(filter.getByRole('button', { name: /^Anthropic/ })).toHaveAttribute('aria-pressed', 'true');
  const table = page.getByRole('region', { name: 'OpenRouter catalog' }).or(page.locator('table')).first();
  await expect(table.getByText('anthropic/claude-opus-5.5')).toBeVisible();
  await expect(table.getByText(/^openai\/gpt-6-astra · /)).toHaveCount(0);
  await filter.getByRole('button', { name: /^DeepSeek/ }).click(); // several at once
  await expect(table.getByText(/^deepseek\/deepseek-v4\.1 · /)).toBeVisible();
  await filter.getByRole('button', { name: 'All companies' }).click();
  await expect(table.getByText(/^openai\/gpt-6-astra · /)).toBeVisible();

  // every catalog row shows an estimated cost per answer
  await expect(page.getByRole('columnheader', { name: 'Est. per answer' })).toBeVisible();

  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Tracking 2 models')).toBeVisible();
  // leave the tracked models as other specs expect them
  await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'GPT' }, { id: 'anthropic/claude-opus-5.5', name: 'Claude' }] } });
});

test('the run dialog explains where its estimate comes from', async ({ page, request }) => {
  await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'GPT' }] } });
  const p = await (await request.post('/api/projects', { data: { name: 'Estimate Co', target_domain: 'estimate.test', brand_terms: ['Estimate Co'] } })).json();
  await request.post(`/api/projects/${p.id}/questions`, { data: { items: [{ text: 'Estimate me?' }] } });
  await page.goto(`/app#/p/${p.id}`);
  await page.getByRole('button', { name: 'Run questions' }).first().click();
  const est = page.getByRole('dialog', { name: 'Run questions' }).getByTestId('run-estimate');
  await expect(est).toContainText(/1 calls .* est\. ~\$[\d.]+ · ~\d[\d,]* tokens/);
  await expect(est).toContainText(/No past answers to these questions in this search mode yet|priced from past answers/);
});
