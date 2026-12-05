import { expect, test } from '@playwright/test';

test('admin request history shows credits, their source, estimated revenue and profit, unknowns, filters and older pages', async ({ page }) => {
  const answer = { id: 'answer:1', kind: 'answer', timestamp: '2026-01-01T00:00:00.000000Z', project: 'Fixture project',
    runNumber: 3, model: 'provider/model', feature: 'Answer', status: 'ok', inputTokens: 350, outputTokens: 125,
    webSearchRequested: true, recordedModelCostUsd: 0.001234, breakEvenRevenueUsd: 0.001234, creditsUsed: 0.25, creditSource: 'subscription',
    revenuePerCreditUsd: 0.0975, plan: 'starter', revenueUsd: 0.024375, grossProfitUsd: 0.023141 };
  const unpriced = { ...answer, id: 'answer:9', project: 'Unassigned project', plan: null, creditSource: null, revenuePerCreditUsd: null, revenueUsd: null, grossProfitUsd: null };
  await page.route('**/api/admin/billing/ai-requests*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('kind') === 'scoring') return route.fulfill({ json: { entries: [], nextCursor: null } });
    if (params.get('after')) return route.fulfill({ json: { entries: [{ ...answer, runNumber: 2 }], nextCursor: null } });
    return route.fulfill({ json: { entries: [answer, unpriced], nextCursor: 'old-page' } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin#/ai-requests');
  const history = page.getByRole('region', { name: 'AI request history' });
  const row = history.getByRole('row').filter({ hasText: 'Fixture project' });
  await expect(row).toContainText('Run #3');
  await expect(row).toContainText('350 / 125');
  await expect(row.getByRole('cell', { name: '$0.001234', exact: true })).toHaveCount(1);
  await expect(row).toContainText('Subscription');
  await expect(row).toContainText('$0.024375');
  await expect(row).toContainText('@ $0.0975/credit · Starter');
  await expect(row).toContainText('$0.023141');
  const unknown = history.getByRole('row').filter({ hasText: 'Unassigned project' });
  await expect(unknown).toContainText('Project has no organization');
  await expect(unknown.getByText('Unknown', { exact: true })).toHaveCount(2);
  await expect(history.getByRole('region', { name: 'Saved AI requests' })).toBeVisible();
  await history.getByRole('button', { name: 'Older' }).click();
  await expect(row).toContainText('Run #2');
  await history.getByRole('button', { name: 'Newer' }).click();
  await expect(row).toContainText('Run #3');
  await history.getByRole('combobox', { name: 'Request type' }).selectOption('scoring');
  await expect(history.getByText('No matching AI requests were recorded.')).toBeVisible();
});

test('admin AI request data fails closed without verified Clerk', async ({ request }) => {
  const result = await request.get('/api/admin/billing/ai-requests');
  expect(result.status()).toBe(503);
  expect(result.headers()['cache-control']).toBe('private, no-store');
  expect(await result.json()).not.toHaveProperty('entries');
});
