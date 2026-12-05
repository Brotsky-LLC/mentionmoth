import { expect, test } from '@playwright/test';

// /admin (local mode = owner): people table on the shared data table, with add / admin flag / access / edit / remove.
test('admins manage people at /admin', async ({ page }) => {
  const email = `e2e-${Date.now()}@client.test`;
  await page.goto('/app');
  await expect(page.getByRole('list', { name: 'Workspace' }).getByRole('link', { name: /Admin/ })).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Platform' }).getByRole('link', { name: 'Admin console' })).toHaveAttribute('href', '/admin');

  await page.goto('/admin');
  await expect(page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'Organizations' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'People' }).click();
  await expect(page).toHaveURL(/\/admin#\/people$/);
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
  await page.goto('/admin#/people');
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
  await page.goto('/admin#/billing');
  const analytics = page.getByRole('region', { name: 'Billing analytics' });
  await expect(analytics.getByText('Recorded model costs without an organization', { exact: false })).toBeVisible();
  await expect(analytics.getByText('$12.34', { exact: true })).toBeVisible();
  await expect(analytics.getByText(/margin aren’t available/)).toBeVisible();
  await expect(analytics.getByText(/not our provider bill/)).toBeVisible();
});

test('each person has a detail page with their organizations', async ({ page, request }) => {
  const email = `e2e-detail-${Date.now()}@client.test`;
  await request.post('/api/admin/users', { data: { email, name: 'Dana Detail', access: 'allowed' } });
  await page.goto('/admin#/people');
  await page.getByRole('link', { name: `Open ${email}` }).click();
  await expect(page).toHaveURL(new RegExp(`/admin#/people/${encodeURIComponent(email).replace(/[.+]/g, '\\$&')}$`));
  await expect(page.getByRole('heading', { name: 'Dana Detail' })).toBeVisible();
  const orgs = page.getByRole('region', { name: 'Organizations' });
  await expect(orgs.getByText('Not in any organization yet.')).toBeVisible();
  await expect(orgs.getByText(/needs to sign in to MentionMoth once/)).toBeVisible();
  await page.getByRole('link', { name: 'All people' }).click();
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible();
});

test('admins set the default access on the People page', async ({ page }) => {
  let saved: unknown = null;
  await page.route('**/api/admin/access-policy', (route) => {
    if (route.request().method() === 'PUT') {
      saved = route.request().postDataJSON();
      return route.fulfill({ json: { ...(saved as object), source: 'admin' } });
    }
    return route.fulfill({ json: { mode: 'list', entries: ['@brotskydesigns.com'], source: 'environment', environment: ['@brotskydesigns.com'] } });
  });
  await page.goto('/admin#/people');
  const access = page.getByRole('region', { name: 'Default access' });
  await expect(access.getByText('From MM_ALLOWED_EMAILS')).toBeVisible();
  await expect(access.getByRole('radio', { name: /Approved emails and domains/ })).toHaveAttribute('aria-checked', 'true');
  await expect(access.getByLabel('Approved emails and domains')).toHaveValue('@brotskydesigns.com');
  await access.getByLabel('Approved emails and domains').fill('@brotskydesigns.com\nfriend@example.com');
  await access.getByRole('button', { name: 'Save default access' }).click();
  await expect.poll(() => saved).toEqual({ mode: 'list', entries: ['@brotskydesigns.com', 'friend@example.com'] });
  await access.getByRole('radio', { name: /Invite only/ }).click();
  await access.getByRole('button', { name: 'Save default access' }).click();
  await expect.poll(() => saved).toEqual({ mode: 'invite_only', entries: ['@brotskydesigns.com', 'friend@example.com'] });
  await expect(access.getByText('From MM_ALLOWED_EMAILS')).toHaveCount(0);
});
