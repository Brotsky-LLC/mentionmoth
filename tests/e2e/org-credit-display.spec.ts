import { expect, test } from '@playwright/test';

test('sidebar shows organization credits, never the connected provider account spend', async ({ page, request }) => {
  const status = await (await request.get('/api/status')).json();
  let balance: number | null = null;
  await page.route('**/api/status', (route) => route.fulfill({ json: {
    ...status, key_configured: true, key: { usage: 68, limit: 100 }, can_view_provider_costs: true,
    org_check_credit_balance: balance,
  } }));
  await page.goto('/app#/settings');
  const badge = page.getByRole('link', { name: 'Organization credit balance' });
  await expect(badge).toHaveAttribute('href', '#/plans');
  await expect(badge).toContainText('Balance not available yet');
  await expect(page.getByText('OpenRouter connected', { exact: true })).toHaveCount(0);
  await expect(page.getByText('$68 used of $100', { exact: true })).toHaveCount(0);

  balance = 42.25;
  await page.reload();
  await expect(badge).toContainText('42.25 check credits remaining');
  await badge.click();
  await expect(page).toHaveURL(/#\/plans$/);
  await expect(page.getByRole('heading', { name: 'Plans & usage' })).toBeVisible();
});

test('settings predicts realistic scoring and summary rates without promising a debit', async ({ page }) => {
  await page.goto('/app#/settings');
  await expect(page.getByRole('heading', { name: 'AI features' })).toBeVisible();
  await expect(page.getByText(/0\.25 check credits per answer scored/)).toBeVisible();
  await expect(page.getByText(/1 check credit per summary/)).toBeVisible();
  await expect(page.getByText(/No credits are deducted yet/)).toBeVisible();
});
