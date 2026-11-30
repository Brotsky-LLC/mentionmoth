import { expect, test } from '@playwright/test';

// First-time setup is: OpenRouter key → choose models → create the first project.
// Saving models with no projects yet opens the new-project dialog; with projects, you stay on Models.

async function toggleFirstModel(page: import('@playwright/test').Page) {
  await page.goto('/app#/models');
  await page.getByRole('checkbox', { name: /^Track / }).first().click();
  await page.getByRole('button', { name: 'Save' }).click();
}

test.afterEach(async ({ request }) => {
  // leave the tracked models as other specs expect them
  await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'GPT' }, { id: 'anthropic/claude-opus-5.5', name: 'Claude' }] } });
});

test('saving models during first-time setup goes straight to creating the first project', async ({ page }) => {
  await page.route('**/api/projects', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.continue()));
  await toggleFirstModel(page);
  await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
});

test('once you have a project, saving models keeps you on Models', async ({ page, request }) => {
  await request.post('/api/projects', { data: { name: 'Existing Co', target_domain: 'existing.test', brand_terms: ['Existing Co'] } });
  await toggleFirstModel(page);
  await expect(page.getByText(/Tracking \d+ models/)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'New project' })).toHaveCount(0);
  await expect(page).toHaveURL(/#\/models$/);
});
