import { expect, test } from '@playwright/test';

test('organization inventory requires a verified account and guesses do not expose project names', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/organizations');
  await expect(page.getByRole('heading', { name: 'Your organizations' })).toBeVisible();
  await expect(page.getByText(/Sign in with an approved MentionMoth account/)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Switch organization' })).toHaveCount(0);
  const guessed = await request.get('/app/organizations?org=brotsky-llc');
  expect(guessed.status()).toBe(404);
  expect(await guessed.text()).not.toContain('Brotsky, LLC');
});
