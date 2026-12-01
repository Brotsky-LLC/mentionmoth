import { expect, test } from '@playwright/test';

test('invite page offers contextual sign-in without exposing the fragment to the server', async ({ page, request }) => {
  const secret = 'a'.repeat(43);
  const navigation = page.waitForRequest(req => req.isNavigationRequest());
  await page.goto('/sign-in/organization-invite#' + secret);
  expect(new URL((await navigation).url()).hash).toBe('');
  await expect(page.getByRole('heading', { name: 'Join a MentionMoth organization' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Sign in \(opens a new tab\)/ })).toHaveAttribute('target', '_blank');
  await expect(page.getByRole('link', { name: /Create an account/ })).toHaveAttribute('href', '/sign-up');
  await expect(page.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0);
  const put = await request.post('/api/onboarding/invitations/accept', {
    headers: { origin: 'https://not-this-app.example' }, data: { secret },
  });
  expect(put.status()).toBe(403);
  expect(put.headers()['cache-control']).toBe('no-store');
  expect(await put.text()).not.toContain(secret);
});

test('invite page gives an actionable missing-token message', async ({ page }) => {
  await page.goto('/sign-in/organization-invite');
  await expect(page.getByText(/invitation link is incomplete/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0);
});
