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
  await expect(section.getByRole('row').filter({ hasText: organization.name }).getByRole('cell', { name: '1', exact: true })).toBeVisible();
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
  await page.goto('/admin#/organizations');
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

test('platform admins block, unblock and archive organizations, filtered by status', async ({ page }) => {
  const org = { id: '7b0d7c8e-4f5a-4c3b-9d2e-1a2b3c4d5e6f', name: 'Status fixture', slug: 'status-fixture', created_at: '2026-11-01T00:00:00Z',
    member_count: 3, project_count: 2, project_plan: 'starter', blocked_at: null as string | null, blocked_reason: null as string | null, archived_at: null as string | null };
  const posts: unknown[] = [];
  await page.route('**/api/admin/owned-organizations/status', async (route) => {
    const body = route.request().postDataJSON();
    posts.push(body);
    if (body.action === 'block') Object.assign(org, { blocked_at: '2026-12-01T00:00:00Z', blocked_reason: body.reason ?? null });
    if (body.action === 'unblock') Object.assign(org, { blocked_at: null, blocked_reason: null });
    if (body.action === 'archive') org.archived_at = '2026-12-02T00:00:00Z';
    return route.fulfill({ json: org });
  });
  await page.route(url => url.pathname === '/api/admin/owned-organizations', (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    const s = org.archived_at ? 'archived' : org.blocked_at ? 'blocked' : 'active';
    const counts = { active: s === 'active' ? 1 : 0, blocked: s === 'blocked' ? 1 : 0, archived: s === 'archived' ? 1 : 0 };
    return route.fulfill({ json: { organizations: status === s || status === 'all' ? [org] : [], nextOffset: null, pageSize: 25, counts } });
  });
  await page.goto('/admin#/organizations');
  const table = page.getByRole('region', { name: 'Organizations' }).or(page.locator('table')).first();
  const row = page.getByRole('row').filter({ hasText: 'Status fixture' });
  await expect(row.getByText('Active', { exact: true })).toBeVisible();

  await row.getByRole('button', { name: 'Block Status fixture' }).click();
  const block = page.getByRole('dialog', { name: 'Block Status fixture?' });
  await expect(block.getByText(/3 members lose access/)).toBeVisible();
  await block.getByLabel('Reason').fill('Unpaid invoice');
  await block.getByRole('button', { name: 'Block organization' }).click();
  expect(posts[0]).toEqual({ organizationId: org.id, action: 'block', reason: 'Unpaid invoice' });
  await expect(page.getByRole('button', { name: 'Active (0)' })).toBeVisible();
  await page.getByRole('button', { name: 'Blocked (1)' }).click();
  await expect(row.getByText('Unpaid invoice')).toBeVisible();

  await row.getByRole('button', { name: 'Archive Status fixture' }).click();
  await page.getByRole('dialog', { name: 'Archive Status fixture?' }).getByRole('button', { name: 'Archive organization' }).click();
  expect(posts[1]).toEqual({ organizationId: org.id, action: 'archive' });
  await page.getByRole('button', { name: 'Archived (1)' }).click();
  await expect(row.getByRole('button', { name: 'Unarchive Status fixture' })).toBeVisible();
  await expect(table).toBeVisible();
});
