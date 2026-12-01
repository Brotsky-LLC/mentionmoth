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

test('platform admin selects legacy projects, reviews destination and removes only assigned rows from the picker', async ({ page, request }) => {
  const denied = await request.get('/api/admin/orphaned-projects');
  expect(denied.status()).toBe(503);
  expect(denied.headers()['cache-control']).toBe('no-store');
  const org = { id: '8dca2c2d-ea38-4e86-8973-08cfc241e081', name: 'Brotsky fixture', slug: 'brotsky-fixture', member_count: 1 };
  const kept = { id: 'prj_KeeP1234', name: 'Leave unassigned', target_domain: '', archived_at: null };
  const moved = { id: 'prj_MovE1234', name: 'Move this project', target_domain: 'new.example', archived_at: '2026-11-30' };
  await page.route('**/api/admin/owned-organizations**', route => route.fulfill({ json: { organizations: [org], nextOffset: null, pageSize: 25 } }));
  let assigned = false;
  await page.route('**/api/admin/orphaned-projects**', route => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual({ organizationId: org.id, projectIds: [moved.id] });
      assigned = true;
      return route.fulfill({ json: { assigned: 1, organization: org } });
    }
    return route.fulfill({ json: { nextAfter: null, projects: assigned ? [kept] : [kept, moved] } });
  });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Assign unassigned projects to Brotsky fixture' }).click();
  const panel = page.getByRole('region', { name: 'Assign unassigned projects to Brotsky fixture' });
  await expect(panel.getByRole('button', { name: 'Review assignment' })).toBeDisabled();
  await panel.getByRole('checkbox', { name: /Move this project.*Archived/ }).check();
  await panel.getByRole('button', { name: 'Review assignment' }).click();
  await expect(panel.getByText('Assign 1 project to Brotsky fixture?')).toBeVisible();
  expect(assigned).toBe(false);
  await panel.getByRole('button', { name: 'Confirm assignment' }).click();
  await expect(panel.getByText('Assigned 1 project to Brotsky fixture.')).toBeVisible();
  await expect(panel.getByRole('checkbox', { name: /Move this project/ })).toHaveCount(0);
  await expect(panel.getByRole('checkbox', { name: 'Leave unassigned' })).toBeVisible();
});
