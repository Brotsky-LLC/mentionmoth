import { expect, test } from '@playwright/test';

test('Plans & usage renders the free quota and clearly marks paid pricing as unavailable', async ({ page }) => {
  await page.route('**/api/status', (route) => route.fulfill({
    json: {
      key_configured: false, key_source: null, key_hint: null, key: null, unread: 0,
      free_quota: { defaultLimit: 10, overrideLimit: 100, limit: 100, used: 3, remaining: 97 },
      can_manage_key: false, can_manage_free_quota: false,
    },
  }));
  await page.goto('/app#/plans');
  await expect(page.getByText('97 of 100 runs remaining · 3 used')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Free · Bring your own key' })).toBeVisible();
  await expect(page.getByText('$39 / month')).toBeVisible();
  await expect(page.getByText('$99 / month')).toBeVisible();
  await expect(page.getByText('$10 once')).toBeVisible();
  await expect(page.getByText(/Paid plans are not available yet\. No automatic overages\./)).toBeVisible();
  await expect(page.getByRole('button', { name: /subscribe|buy credits|checkout/i })).toHaveCount(0);
});
