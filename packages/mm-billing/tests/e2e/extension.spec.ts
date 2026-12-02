import { expect, test } from '@playwright/test';

// What mm-billing adds through the app's extension points, on the main e2e app.
test('mm-billing adds Plans & usage, the credit balance and the admin billing section', async ({ page, request }) => {
  const status = await (await request.get('/api/status')).json();
  expect(status.features).toEqual({ billing: true, creditBalance: true });

  await page.goto('/app#/settings');
  const plans = page.getByRole('list', { name: 'Workspace' }).getByRole('link', { name: 'Plans & usage' });
  await expect(plans).toHaveAttribute('href', '#/plans');
  await expect(page.getByRole('link', { name: 'Organization credit balance' })).toBeVisible();
  await plans.click();
  await expect(page.getByRole('heading', { name: 'Plans & usage' }).first()).toBeVisible();

  await page.goto('/admin');
  await expect(page.getByRole('region', { name: 'Organization billing' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Billing analytics' })).toBeVisible();
});
