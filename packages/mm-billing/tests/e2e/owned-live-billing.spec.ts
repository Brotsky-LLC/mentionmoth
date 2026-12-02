import { expect, test } from '@playwright/test';

test('production checkout stays off without paid-credit readiness and outside the AEGIS owner path', async ({ page, request }) => {
  const pending = await request.post('/api/billing/live/organization?org=aegis', { data: { plan: 'starter' } });
  expect(pending.status()).toBe(503);
  expect(await pending.json()).toEqual({ error: 'Live subscriptions are not available yet.' });
  const other = await request.get('/api/billing/live/organization?org=brotsky');
  expect(other.ok()).toBe(true);
  expect(await other.json()).toEqual({ enabled: false });
  await page.goto('/app#/plans');
  await expect(page.getByText('Plans & usage', { exact: true }).last()).toBeVisible();
  await expect(page.getByRole('button', { name: /subscribe to/i })).toHaveCount(0);
});
