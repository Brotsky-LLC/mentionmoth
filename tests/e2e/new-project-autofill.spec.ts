import { expect, test, type Page } from '@playwright/test';

// The e2e server fetches sites from the mock (SITE_FETCH_BASE) and the mock model drafts "Shipyard".
async function openNewProject(page: Page) {
  await page.goto('/app#/');
  await page.getByRole('button', { name: /New project/ }).first().click();
  await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible();
  return page.getByRole('dialog', { name: 'New project' });
}

test('typing a domain and pressing Auto-fill drafts the whole form, then creates the project', async ({ page, request }) => {
  const dlg = await openNewProject(page);
  await expect(dlg.getByRole('button', { name: 'Auto-fill' })).toBeDisabled();
  await dlg.getByRole('textbox', { name: 'Your domain' }).fill('https://www.shipyard.dev/pricing');
  await dlg.getByRole('button', { name: 'Auto-fill' }).click();

  await expect(dlg.getByRole('textbox', { name: 'Name' })).toHaveValue('Shipyard');
  await expect(dlg.getByRole('textbox', { name: 'Your domain' })).toHaveValue('shipyard.dev');
  await expect(dlg.getByRole('textbox', { name: 'Description' })).toHaveValue(/merge queue for GitHub/);
  await expect(dlg.getByRole('textbox', { name: 'Brand terms' })).toHaveValue('Shipyard, shipyard.dev');
  // brand is never listed as its own competitor
  await expect(dlg.getByRole('textbox', { name: 'Competitors' })).toHaveValue('Graphite: graphite.dev\nMergify: mergify.com\nAviator: aviator.co');
  await expect(dlg.getByRole('textbox', { name: 'Product facts' })).toHaveValue(/- \$12\/user\/month for teams/);
  await expect(dlg.getByTestId('autofill-note')).toContainText('Drafted from');

  // You can still edit before creating
  await dlg.getByRole('textbox', { name: 'Name' }).fill('Shipyard (test)');
  await dlg.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/#\/p\/prj_[A-Za-z0-9]{8}\/questions$/);

  const id = /#\/p\/(prj_[A-Za-z0-9]{8})/.exec(page.url())![1];
  const { project: p } = await (await request.get(`/api/projects/${id}/export.json`)).json();
  expect(p.name).toBe('Shipyard (test)');
  expect(p.target_domain).toBe('shipyard.dev');
  expect(p.competitor_terms.map((c: any) => c.name)).toEqual(['Graphite', 'Mergify', 'Aviator']);
  expect(p.facts).toContain('Free for open source');
});

test('auto-fill does not overwrite fields you already typed, and Enter triggers it', async ({ page }) => {
  const dlg = await openNewProject(page);
  await dlg.getByRole('textbox', { name: 'Name' }).fill('My own name');
  const domain = dlg.getByRole('textbox', { name: 'Your domain' });
  await domain.fill('shipyard.dev');
  await domain.press('Enter');
  await expect(dlg.getByRole('textbox', { name: 'Brand terms' })).toHaveValue('Shipyard, shipyard.dev');
  await expect(dlg.getByRole('textbox', { name: 'Name' })).toHaveValue('My own name');
});

test('unreachable site still drafts from the model and warns', async ({ page }) => {
  const dlg = await openNewProject(page);
  await dlg.getByRole('textbox', { name: 'Your domain' }).fill('down.shipyard.dev');
  await dlg.getByRole('button', { name: 'Auto-fill' }).click();
  await expect(dlg.getByTestId('autofill-note')).toContainText("Couldn't read the site");
  await expect(dlg.getByRole('textbox', { name: 'Competitors' })).toHaveValue('Graphite');
});

test('an invalid domain shows an error and leaves the form alone', async ({ page }) => {
  const dlg = await openNewProject(page);
  await dlg.getByRole('textbox', { name: 'Your domain' }).fill('not a domain');
  await dlg.getByRole('button', { name: 'Auto-fill' }).click();
  await expect(page.getByText(/doesn't look like a domain/)).toBeVisible();
  await expect(dlg.getByRole('textbox', { name: 'Name' })).toHaveValue('');
});
