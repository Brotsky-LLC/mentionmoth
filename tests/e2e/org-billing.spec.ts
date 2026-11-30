import { expect, test } from '@playwright/test';

test('platform admin can find a Clerk organization and explicitly save an isolated Stripe mode', async ({ page }) => {
  const organizations = [
    { id: 'org_FixtureOne', name: 'Fixture One', mode: 'disabled' },
    { id: 'org_FixtureTwo', name: 'Fixture Two', mode: 'disabled' },
  ];
  const writes: unknown[] = [];
  await page.route('**/api/admin/billing/organizations?*', (route) => {
    const url = new URL(route.request().url());
    const query = url.searchParams.get('q') || '';
    return route.fulfill({ json: {
      organizations: organizations.filter((org) => org.name.includes(query)),
      nextOffset: null,
      configuration: {
        sandbox: { apiKey: true, webhookSecret: false, prices: true },
        live: { apiKey: false, webhookSecret: false, prices: false },
      },
    } });
  });
  await page.route('**/api/admin/billing/organizations', async (route) => {
    const body = route.request().postDataJSON();
    writes.push(body);
    const org = organizations.find((item) => item.id === body.orgId)!;
    org.mode = body.mode;
    await route.fulfill({ json: { id: org.id, mode: org.mode } });
  });
  await page.goto('/admin');
  const billing = page.getByRole('region', { name: 'Organization billing' });
  await expect(billing.getByText(/Live payments are not active/)).toBeVisible();
  await expect(billing.getByText('Sandbox config: missing or invalid webhook secret')).toBeVisible();
  await expect(billing.getByText('Live billing unavailable: no live price catalog configured')).toBeVisible();
  await expect(billing.getByText('Fixture One', { exact: true })).toBeVisible();
  await billing.getByRole('textbox', { name: 'Search organizations' }).fill('Two');
  await billing.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(billing.getByText('Fixture One', { exact: true })).toHaveCount(0);
  const mode = billing.getByRole('combobox', { name: 'Billing mode for Fixture Two' });
  await expect(mode).toHaveText('Off');
  await mode.click();
  await page.getByRole('option', { name: 'Sandbox', exact: true }).click();
  expect(writes).toHaveLength(0);
  await billing.getByRole('button', { name: 'Save billing mode for Fixture Two' }).click();
  await expect(page.getByText('Fixture Two: Sandbox billing mode saved', { exact: true })).toBeVisible();
  expect(writes).toEqual([{ orgId: 'org_FixtureTwo', mode: 'sandbox' }]);
  expect(organizations[0].mode).toBe('disabled');
  await page.reload();
  await expect(billing.getByRole('combobox', { name: 'Billing mode for Fixture Two' })).toHaveText('Sandbox');
});

test('billing admin API is unavailable without a verified Clerk session', async ({ request }) => {
  const url = '/api/admin/billing/organizations';
  expect((await request.get(url)).status()).toBe(503);
  expect((await request.put(url, { data: { orgId: 'org_FixtureOne', mode: 'live' } })).status()).toBe(503);
});
