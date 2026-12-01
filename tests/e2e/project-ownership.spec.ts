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
