import { expect, test } from '@playwright/test';

test('settings predicts realistic scoring and summary rates without promising a debit', async ({ page }) => {
  await page.goto('/app#/settings');
  await expect(page.getByRole('heading', { name: 'AI features' })).toBeVisible();
  await expect(page.getByText(/0\.25 check credits per answer scored/)).toBeVisible();
  await expect(page.getByText(/1 check credit per summary/)).toBeVisible();
  await expect(page.getByText(/No credits are deducted yet/)).toBeVisible();
});
