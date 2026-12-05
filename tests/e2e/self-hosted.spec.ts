import { expect, test } from '@playwright/test';

// Runs against the second e2e app started with MM_BILLING_PROVIDER=none (playwright.config.ts),
// the way an open-source, self-hosted install runs without the private billing package.

test('without a billing provider the app has no billing UI or billing API', async ({ page, request }) => {
  const status = await (await request.get('/api/status')).json();
  expect(status.features).toEqual({});

  for (const [method, path] of [
    ['GET', '/api/billing/live/organization?org=aegis'], ['POST', '/api/billing/live/organization?org=aegis'],
    ['GET', '/api/billing/sandbox'], ['POST', '/api/billing/live/webhook'], ['POST', '/api/billing/sandbox/webhook'],
    ['GET', '/api/admin/billing/organizations'], ['GET', '/api/admin/billing/organizations/org_Fixture'],
  ] as const) {
    const response = await request.fetch(path, { method, data: method === 'POST' ? {} : undefined });
    expect(response.status(), `${method} ${path}`).toBe(404);
  }

  await page.goto('/app#/settings');
  const workspace = page.getByRole('list', { name: 'Workspace' });
  await expect(workspace.getByRole('link', { name: 'Settings' })).toBeVisible();
  await expect(workspace.getByRole('link', { name: 'Plans & usage' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Organization credit balance' })).toHaveCount(0);

  // An old bookmark to the Plans page lands on the dashboard.
  await page.goto('/app#/plans');
  await expect(page.getByText('All projects').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Plans & usage' })).toHaveCount(0);

  // Core admin sections stay; the billing provider's organization billing section is gone.
  await page.goto('/admin#/billing');
  await expect(page.getByRole('region', { name: 'Billing analytics' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Organization billing' })).toHaveCount(0);
});
