import { expect, test } from '@playwright/test';

// app.mentionmoth.com has no marketing page: the root opens the app (behind Clerk sign-in when keys are set).
test('the root opens the app', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/app(#.*)?$/);
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
});

test('the app is not indexed by search engines', async ({ page }) => {
  await page.goto('/app');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
});

test('the sidebar logo flaps its wings on load', async ({ page }) => {
  await page.goto('/app');
  const moth = page.locator('[data-sidebar="header"] .mm-moth, .mm-moth').first();
  await expect(moth).toHaveClass(/is-flapping/);
  const anim = await moth.locator('.mm-wing-l').evaluate((el) => getComputedStyle(el).animationName);
  expect(anim).toBe('mm-flap');
});
