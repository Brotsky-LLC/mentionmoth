import { expect, test } from '@playwright/test';

test('new-project form requires a destination when a member has several organizations', async ({ page }) => {
  const organizations = [
    { id: '8dca2c2d-ea38-4e86-8973-08cfc241e081', name: 'Brotsky fixture' },
    { id: '99a430aa-9851-48de-bfbc-51d71589736e', name: 'Other fixture' },
  ];
  await page.route('**/api/project-organizations', route => route.fulfill({ json: organizations }));
  await page.route('**/api/projects', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    expect(route.request().postDataJSON()).toMatchObject({ name: 'New owned project', organizationId: organizations[0].id });
    return route.fulfill({ json: { id: 'prj_NewOwned' } });
  });
  await page.goto('/app#/new');
  const form = page.getByRole('dialog', { name: 'New project' });
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('New owned project');
  await expect(form.getByRole('button', { name: 'Create', exact: true })).toBeDisabled();
  await form.getByRole('combobox', { name: 'Project organization' }).selectOption(organizations[0].id);
  const sent = page.waitForResponse(r => r.url().endsWith('/api/projects') && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  expect((await sent).ok()).toBe(true);
  await expect(form).toBeHidden();
});

test('a full organization blocks creation; members are told to ask an owner or admin, managers get upgrade options', async ({ page }) => {
  const full = { id: '8dca2c2d-ea38-4e86-8973-08cfc241e081', name: 'Full org', slug: 'full-org', role: 'member',
    usage: { plan: 'free', used: 2, limit: 1 } };
  const ready = { id: '99a430aa-9851-48de-bfbc-51d71589736e', name: 'Available org', slug: 'ready-org', role: 'owner',
    usage: { plan: 'team', used: 0, limit: 10 } };
  await page.route('**/api/project-organizations', route => route.fulfill({ json: [full, ready] }));
  let writes = 0;
  await page.route('**/api/projects', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    writes++;
    expect(route.request().postDataJSON().organizationId).toBe(ready.id);
    return route.fulfill({ status: 409, json: { error: 'Project limit reached', projectLimit: { organizationSlug: ready.slug, plan: 'team', used: 10, limit: 10 } } });
  });
  await page.goto('/app#/new');
  const form = page.getByRole('dialog', { name: 'New project' });
  const create = form.getByRole('button', { name: 'Create', exact: true });
  const combobox = form.getByRole('combobox', { name: 'Project organization' });
  const name = form.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('Draft is preserved');
  await combobox.selectOption(full.id);
  await expect(form.getByText('Project limit reached')).toBeVisible();
  await expect(form.getByText('Only owners and admins can change this organization’s plan. Ask one of them to upgrade.')).toBeVisible();
  await expect(form.getByRole('link', { name: 'Compare upgrade options' })).toHaveCount(0);
  await expect(create).toBeDisabled();
  expect(writes).toBe(0);
  await combobox.selectOption(ready.id);
  await expect(create).toBeEnabled();
  await create.click();
  await expect(form.getByText('Team allows 10 projects.')).toBeVisible();
  await expect(create).toBeDisabled();
  await expect(name).toHaveValue('Draft is preserved');
  await expect(form.getByRole('link', { name: 'Compare upgrade options' })).toHaveAttribute('href', '/app?org=ready-org#/plans');
  expect(writes).toBe(1);
});
