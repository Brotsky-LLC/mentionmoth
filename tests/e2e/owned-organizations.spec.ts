import { expect, test } from '@playwright/test';

test('app-owned organizations require a verified platform-admin session', async ({ request }) => {
  const list = await request.get('/api/admin/owned-organizations');
  expect(list.status()).toBe(503);
  expect(list.headers()['cache-control']).toBe('no-store');
  const create = await request.post('/api/admin/owned-organizations', { data: { name: 'Fixture', slug: 'fixture' } });
  expect(create.status()).toBe(503);
});

test('Admin creates a MentionMoth-owned org without supplying a Clerk organization ID or owner', async ({ page }) => {
  const organization = { id: '8dca2c2d-ea38-4e86-8973-08cfc241e081', name: 'Brotsky fixture', slug: 'brotsky-fixture', member_count: 1 };
  let created = false;
  await page.route('**/api/admin/owned-organizations**', (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual({ name: organization.name, slug: organization.slug });
      created = true;
      return route.fulfill({ json: organization, status: 201 });
    }
    return route.fulfill({ json: { organizations: created ? [organization] : [], nextOffset: null, pageSize: 25 } });
  });
  await page.goto('/admin');
  const section = page.getByRole('region', { name: 'MentionMoth organizations' });
  await expect(section.getByText('No MentionMoth organizations yet.')).toBeVisible();
  await section.getByLabel('Organization name').fill(organization.name);
  await section.getByLabel('Organization slug').fill(organization.slug);
  await section.getByRole('button', { name: 'Create organization' }).click();
  await expect(section.getByRole('listitem').filter({ hasText: organization.name })).toContainText('1 member');
  await expect(section.getByText(/does not move existing projects, switch billing, or send invitations/)).toBeVisible();
});
