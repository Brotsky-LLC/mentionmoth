import { expect, test } from '@playwright/test';

// /admin (local mode = owner): people table on the shared data table, with add / admin flag / access / edit / remove.
test('admins manage people at /admin', async ({ page }) => {
  const email = `e2e-${Date.now()}@client.test`;
  await page.goto('/app');
  await expect(page.getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin');

  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible();
  const table = page.getByRole('region', { name: 'People' }).or(page.locator('table')).first();
  await expect(table.getByText('brandon@brotskydesigns.com')).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'brandon@brotskydesigns.com' }).getByText('Owner', { exact: true })).toBeVisible();

  // add someone ahead of their first sign-in
  await page.getByRole('button', { name: 'Add person' }).click();
  const add = page.getByRole('dialog', { name: 'Add person' });
  await add.getByLabel('Email').fill(email);
  await add.getByLabel('Name').fill('Casey Client');
  await add.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByText(`Added ${email}`)).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: email });
  await expect(row.getByText('Casey Client')).toBeVisible();
  await expect(row.getByText('Can use MentionMoth')).toBeVisible();
  await expect(row.getByText('Never signed in')).toBeVisible();

  // flag as admin
  await row.getByRole('switch', { name: `Admin: ${email}` }).click();
  await expect(page.getByText(`${email} is now an admin`)).toBeVisible();
  await expect(row.getByRole('switch', { name: `Admin: ${email}` })).toBeChecked();

  // edit the name
  await row.getByRole('button', { name: `Edit ${email}` }).click();
  const edit = page.getByRole('dialog', { name: `Edit ${email}` });
  await edit.getByLabel('Name').fill('Casey Renamed');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(row.getByText('Casey Renamed')).toBeVisible();

  // search
  await page.getByLabel('Search people').fill('renamed');
  await expect(page.getByRole('row').filter({ hasText: 'brandon@brotskydesigns.com' })).toHaveCount(0);
  await expect(row).toBeVisible();
  await page.getByLabel('Search people').fill('');

  // block
  await row.getByRole('combobox', { name: `Access for ${email}` }).click();
  await page.getByRole('option', { name: 'Blocked' }).click();
  await expect(page.getByText(`Blocked ${email}`)).toBeVisible();
  await expect(row.getByText('Blocked', { exact: true }).last()).toBeVisible();

  // remove
  await row.getByRole('button', { name: `Remove ${email}` }).click();
  await page.getByRole('dialog', { name: `Remove ${email}?` }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('row').filter({ hasText: email })).toHaveCount(0);
});

test('owners are locked in the table', async ({ page }) => {
  await page.goto('/admin');
  const owner = page.getByRole('row').filter({ hasText: 'brandon@brotskydesigns.com' });
  await expect(owner.getByRole('switch')).toBeDisabled();
  await expect(owner.getByRole('button', { name: /Remove/ })).toBeDisabled();
});

test('billing analytics distinguishes unattributed model costs from unknown org margin', async ({ page, request }) => {
  const blocked = await request.get('/api/admin/billing/economics');
  expect(blocked.status()).toBe(503); // Local unauthenticated owner shortcut is not allowed.
  await page.route('**/api/admin/billing/economics', (route) => route.fulfill({
    json: { currency: 'USD', windowDays: 30, unattributedModelCost: 12.34, orgRevenue: null, orgProviderCost: null },
  }));
  await page.goto('/admin');
  const analytics = page.getByRole('region', { name: 'Billing analytics' });
  await expect(analytics.getByText('Recorded model costs without an organization', { exact: false })).toBeVisible();
  await expect(analytics.getByText('$12.34', { exact: true })).toBeVisible();
  await expect(analytics.getByText(/margin aren’t available/)).toBeVisible();
  await expect(analytics.getByText(/not our provider bill/)).toBeVisible();
});

test('platform admin saves Sandbox for one organization without switching another organization', async ({ page }) => {
  const requests: unknown[] = [];
  await page.route('**/api/admin/billing/organizations*', async (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON();
      requests.push(body);
      return route.fulfill({ json: { id: body.orgId, mode: body.mode } });
    }
    return route.fulfill({ json: {
      organizations: [
        { id: 'org_TestFixtureA', name: 'Test organization', mode: 'disabled' },
        { id: 'org_TestFixtureB', name: 'Customer organization', mode: 'live' },
      ],
      nextOffset: null,
      configuration: {
        sandbox: { apiKey: true, webhookSecret: true, prices: true },
        live: { apiKey: true, webhookSecret: true, prices: false },
      },
    } });
  });
  await page.goto('/admin');
  const testMode = page.getByRole('combobox', { name: 'Billing mode for Test organization' });
  const customerMode = page.getByRole('combobox', { name: 'Billing mode for Customer organization' });
  await expect(testMode).toHaveText('Off');
  await testMode.click();
  await page.getByRole('option', { name: 'Sandbox', exact: true }).click();
  await page.getByRole('button', { name: 'Save billing mode for Test organization' }).click();
  await expect(page.getByText('Test organization: Sandbox billing mode saved')).toBeVisible();
  await expect(testMode).toHaveText('Sandbox');
  await expect(customerMode).toHaveText('Live');
  expect(requests).toEqual([{ orgId: 'org_TestFixtureA', mode: 'sandbox' }]);
});

test('Organizations Admin keeps details scoped, paginates members, and rejects unsigned local access to organization data', async ({ page, request }) => {
  const direct = await request.get('/api/admin/billing/organizations/org_SandboxAdminFixture');
  expect(direct.status()).toBe(503);
  expect(direct.headers()['cache-control']).toBe('no-store');
  const detailOffsets = new Set<string>();
  await page.route('**/api/admin/billing/organizations?**', (route) => route.fulfill({ json: {
    organizations: [
      { id: 'org_SandboxAdminFixture', name: 'Sandbox fixture', mode: 'sandbox' },
      { id: 'org_OtherAdminFixture', name: 'Other fixture', mode: 'live' },
    ],
    nextOffset: null,
    configuration: { sandbox: { apiKey: true, webhookSecret: true, prices: true }, live: { apiKey: true, webhookSecret: true, prices: false } },
  } }));
  await page.route('**/api/admin/billing/organizations/org_SandboxAdminFixture?**', (route) => {
    const offset = new URL(route.request().url()).searchParams.get('offset');
    if (offset != null) detailOffsets.add(offset);
    return route.fulfill({ json: {
      organization: { id: 'org_SandboxAdminFixture', name: 'Sandbox fixture', slug: 'sandbox', createdAt: '2026-11-30T10:00:00Z' },
      memberCount: 16, pageSize: 15, nextOffset: offset === '0' ? 15 : null,
      members: [{ id: 'fixture-' + offset, role: offset === '0' ? 'org:admin' : 'org:member', name: offset === '0' ? 'First person' : 'Last person' }],
      billing: { mode: 'sandbox', sandbox: { plan: 'team', status: 'active', cancelAtPeriodEnd: false }, sandboxCheckoutPending: false },
      economics: { netRevenue: null, providerCost: null, contribution: null },
    } });
  });
  await page.goto('/admin#organizations');
  await expect(page.getByRole('heading', { name: 'Organizations', exact: true })).toBeVisible();
  expect(detailOffsets.size).toBe(0);
  await page.getByRole('button', { name: 'View details for Sandbox fixture' }).click();
  const panel = page.getByRole('region', { name: 'Sandbox fixture details' });
  await expect(panel.getByText('First person')).toBeVisible();
  await expect(panel.getByText('Org admin', { exact: true })).toBeVisible();
  await expect(panel.getByText('team · active', { exact: true })).toBeVisible();
  await expect(panel.getByText(/margin are not available/)).toBeVisible();
  await panel.getByRole('button', { name: 'Next members' }).click();
  await expect(panel.getByText('Last person')).toBeVisible();
  await expect(panel.getByText('First person')).toHaveCount(0);
  await page.getByRole('button', { name: 'Hide details for Sandbox fixture' }).click();
  await expect(panel).toHaveCount(0);
  expect([...detailOffsets]).toEqual(['0', '15']);
});
