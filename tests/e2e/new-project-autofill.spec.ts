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

test('manual setup survives a failed Auto-fill and previews the effective project details', async ({ page }) => {
  await page.route('**/api/ai/project-autofill', (route) => route.fulfill({ status: 503, json: { error: 'fixture provider unavailable' } }));
  const dlg = await openNewProject(page);
  await dlg.getByRole('textbox', { name: 'Your domain' }).fill('https://www.sample-company.org/solutions');
  await dlg.getByRole('textbox', { name: 'Name' }).fill('Manual brand');
  await dlg.getByRole('textbox', { name: 'Competitors' }).fill('One competitor: competitor.net');
  await dlg.getByRole('button', { name: 'Auto-fill' }).click();
  await expect(dlg.getByRole('alert')).toContainText('Your draft is still here');
  await dlg.getByText('Preview this project', { exact: true }).click();
  await expect(dlg.getByText('Manual brand (from project name)', { exact: true })).toBeVisible();
  await expect(dlg.getByText('sample-company.org', { exact: true })).toBeVisible();
  await expect(dlg.getByText('One competitor', { exact: true })).toBeVisible();
  const created = page.waitForResponse(r => r.url().endsWith('/api/projects') && r.request().method() === 'POST');
  await dlg.getByRole('button', { name: 'Create' }).click();
  expect((await created).request().postDataJSON()).toMatchObject({ name: 'Manual brand', target_domain: 'sample-company.org', brand_terms: [] });
  await expect(page).toHaveURL(/\/questions$/);
});

test('retrying Auto-fill does not restore a field the user deliberately cleared', async ({ page }) => {
  const dlg = await openNewProject(page);
  const auto = dlg.getByRole('button', { name: 'Auto-fill' });
  const description = dlg.getByRole('textbox', { name: 'Description' });
  await dlg.getByRole('textbox', { name: 'Your domain' }).fill('shipyard.dev');
  await auto.click();
  await expect(description).not.toHaveValue('');
  await description.fill('');
  await auto.click();
  await expect(dlg.getByTestId('autofill-note')).toBeVisible();
  await expect(description).toHaveValue('');
});

test('changing the website while Auto-fill is running ignores stale suggestions', async ({ page }) => {
  let release: () => void = () => {};
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/ai/project-autofill', async (route) => {
    await wait;
    await route.fulfill({ json: { name: 'Outdated draft', description: '', target_domain: 'old-company.org',
      brand_terms: [], competitors: [], facts: [], source: null, fetch_error: null } });
  });
  try {
    const dlg = await openNewProject(page);
    const website = dlg.getByRole('textbox', { name: 'Your domain' });
    const sent = page.waitForRequest(r => r.url().endsWith('/api/ai/project-autofill'));
    await website.fill('old-company.org');
    await dlg.getByRole('button', { name: 'Auto-fill' }).click();
    await sent;
    await website.fill('new-company.org');
    release();
    await expect(dlg.getByRole('alert')).toContainText('The website changed');
    await expect(website).toHaveValue('new-company.org');
    await expect(dlg.getByRole('textbox', { name: 'Name' })).toHaveValue('');
  } finally {
    release();
  }
});
