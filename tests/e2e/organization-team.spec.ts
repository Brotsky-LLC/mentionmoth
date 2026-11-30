import { expect, test } from '@playwright/test';

test('local app access does not grant an organization roster or an invitation', async ({ page, request }) => {
  await page.goto('/app/organization');
  await expect(page.getByRole('heading', { name: 'Your organization' })).toBeVisible();
  await expect(page.getByText('Organization details require an approved Clerk sign-in.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send member invitation' })).toHaveCount(0);
  const res = await request.post('/api/organization/invitations', { data: { orgId: 'org_Fixture', email: 'test@example.test' } });
  expect(res.status()).toBe(403);
  expect(res.headers()['cache-control']).toBe('no-store');
  expect(await res.json()).toEqual({ error: 'An approved sign-in is required.' });
});
