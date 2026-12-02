import { expect, test } from '@playwright/test';

// The organization billing section mm-billing adds to /admin.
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
