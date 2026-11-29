import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Each test gets its own project so tests stay independent.
async function seed(request: APIRequestContext, name: string) {
  const p = await (await request.post('/api/projects', { data: { name, brand_terms: [name] } })).json();
  await request.post(`/api/projects/${p.id}/questions`, { data: { text: 'What is the best PR dashboard?' } });
  const mk = async (title: string, extra: Record<string, unknown> = {}) =>
    (await (await request.post(`/api/projects/${p.id}/actions`, { data: { title, ...extra } })).json());
  return { pid: p.id as number, mk };
}

async function pickStatus(page: Page, scope: ReturnType<Page['locator']> | Page, label: string) {
  await scope.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: label, exact: true }).click();
}

test('click an action to open it, change status, edit details and keep notes', async ({ page, request }) => {
  const { pid, mk } = await seed(request, 'E2E Notes');
  const a = await mk('Publish a comparison page', { impact: 'high', detail: 'Cover merge queues' });
  await mk('Pitch the GitHub docs team', { impact: 'low' });

  await page.goto(`/app#/p/${pid}/actions`);
  const rows = page.getByTestId('action-row');
  await expect(rows).toHaveCount(2);

  // Clicking the item opens its own page (permalink)
  await rows.filter({ hasText: 'Publish a comparison page' }).getByRole('link').first().click();
  await expect(page).toHaveURL(new RegExp(`#/p/${pid}/actions/${a.id}$`));
  await expect(page.getByRole('heading', { name: 'Publish a comparison page' })).toBeVisible();

  // Change status from the detail page → logged in the thread
  await pickStatus(page, page, 'In progress');
  await expect(page.getByTestId('action-status-log')).toContainText('Open → In progress');

  // Leave notes (Markdown), then delete one
  const box = page.getByRole('textbox', { name: 'New note' });
  await box.fill('Drafted outline — see **docs/compare.md**');
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(page.getByTestId('action-note')).toHaveCount(1);
  await expect(page.getByTestId('action-note').locator('strong')).toHaveText('docs/compare.md');
  await expect(box).toHaveValue('');
  await box.fill('Second note');
  await box.press('Control+Enter');
  await expect(page.getByTestId('action-note')).toHaveCount(2);
  await page.getByTestId('action-note').filter({ hasText: 'Second note' }).getByRole('button', { name: 'Delete note' }).click();
  await expect(page.getByTestId('action-note')).toHaveCount(1);

  // Edit details
  const save = page.getByRole('button', { name: 'Save changes' });
  await expect(save).toBeDisabled();
  await page.getByRole('textbox', { name: 'Title' }).fill('Publish a merge-queue comparison page');
  await page.getByRole('combobox', { name: 'Linked question' }).click();
  await page.getByRole('option', { name: 'What is the best PR dashboard?' }).click();
  await save.click();
  await expect(page.getByRole('heading', { name: 'Publish a merge-queue comparison page' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Open question #/ })).toBeVisible();
  await expect(save).toBeDisabled();

  // Everything persisted: reload the permalink
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Publish a merge-queue comparison page' })).toBeVisible();
  await expect(page.getByTestId('action-note')).toHaveCount(1);
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveText(/In progress/);

  // Back to the list: shows the new title, status and note count
  await page.getByRole('link', { name: 'Actions' }).first().click();
  const row = page.getByTestId('action-row').filter({ hasText: 'merge-queue comparison' });
  await expect(row.getByRole('combobox', { name: 'Status' })).toHaveText(/In progress/);
  await expect(row.getByTitle('Notes')).toHaveText('1');
});

test('status filter tabs and inline status changes on the list', async ({ page, request }) => {
  const { pid, mk } = await seed(request, 'E2E Filters');
  await mk('Alpha task');
  await mk('Beta task');
  await mk('Gamma task');

  await page.goto(`/app#/p/${pid}/actions`);
  await expect(page.getByTestId('action-row')).toHaveCount(3);

  // Inline: mark Beta done → it leaves the Active view
  await pickStatus(page, page.getByTestId('action-row').filter({ hasText: 'Beta task' }), 'Done');
  await expect(page.getByTestId('action-row')).toHaveCount(2);
  await expect(page.getByTestId('action-row').filter({ hasText: 'Beta task' })).toHaveCount(0);

  // Mark Gamma blocked
  await pickStatus(page, page.getByTestId('action-row').filter({ hasText: 'Gamma task' }), 'Blocked');

  const tab = (name: RegExp) => page.getByRole('tab', { name });
  await expect(tab(/^Active/)).toContainText('2');
  await tab(/^Done/).click();
  await expect(page.getByTestId('action-row')).toHaveText([/Beta task/]);
  await tab(/^Blocked/).click();
  await expect(page.getByTestId('action-row')).toHaveText([/Gamma task/]);
  await tab(/^All/).click();
  await expect(page.getByTestId('action-row')).toHaveCount(3);
  // blocked sorts above open, closed sinks to the bottom
  await expect(page.getByTestId('action-row')).toHaveText([/Gamma task/, /Alpha task/, /Beta task/]);
  await tab(/^In progress/).click();
  await expect(page.getByText('Nothing with this status.')).toBeVisible();
});

test('adding your own action from the list', async ({ page, request }) => {
  const { pid } = await seed(request, 'E2E Add');
  await page.goto(`/app#/p/${pid}/actions`);
  await expect(page.getByText('No actions yet')).toBeVisible();
  await page.getByRole('textbox', { name: 'New action title' }).fill('Ask for a G2 listing');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const row = page.getByTestId('action-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Ask for a G2 listing');
  await expect(row).toContainText('manual');
});

test('unknown action id shows an error instead of a blank page', async ({ page, request }) => {
  const { pid } = await seed(request, 'E2E Missing');
  await page.goto(`/app#/p/${pid}/actions/999999`);
  await expect(page.getByText('Action not found')).toBeVisible();
});
