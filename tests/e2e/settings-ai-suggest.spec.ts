import { expect, test, type Page } from '@playwright/test';

// The mock model answers settings "Suggest" prompts per field (tests/mock-openrouter.js); lib/fieldSuggest.js merges them.
async function openSettings(page: Page, request: any, data: Record<string, unknown>) {
  const res = await request.post('/api/projects', { data });
  expect(res.ok()).toBeTruthy();
  const { id } = await res.json();
  await page.goto(`/app#/p/${id}/settings`);
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(String(data.name));
  return id as string;
}

test('every field on the Brand & competitors card has a Suggest button', async ({ page, request }) => {
  await openSettings(page, request, { name: 'Shipyard buttons', target_domain: 'shipyard.dev' });
  for (const label of ['project name', 'description', 'your domain', 'brand terms', 'exclude phrases', 'competitors', 'system prompt']) {
    await expect(page.getByRole('button', { name: `Suggest ${label}` })).toBeVisible();
  }
});

test('a suggestion previews under the field and only fills it after Use suggestion, then saves', async ({ page, request }) => {
  const id = await openSettings(page, request, { name: 'Shipyard suggest', target_domain: 'shipyard.dev', brand_terms: ['Shipyard'],
    competitor_terms: [{ name: 'Graphite', terms: ['Graphite', 'graphite.dev'] }] });

  // Description: preview, then apply
  const desc = page.getByRole('textbox', { name: 'Description' });
  await page.getByRole('button', { name: 'Suggest description' }).click();
  await expect(page.getByTestId('suggestion-description-value')).toHaveText(/merge queue for GitHub/);
  await expect(page.getByTestId('suggestion-description')).toContainText('Based on the project name');
  await expect(desc).toHaveValue('');
  await page.getByTestId('suggestion-description').getByRole('button', { name: 'Use suggestion' }).click();
  await expect(desc).toHaveValue(/merge queue for GitHub/);
  await expect(page.getByTestId('suggestion-description')).toHaveCount(0);

  // Competitors: adds to your list; never the brand itself, no duplicate of Graphite
  await page.getByRole('button', { name: 'Suggest competitors' }).click();
  await expect(page.getByTestId('suggestion-competitors')).toContainText('Adds Mergify');
  await page.getByTestId('suggestion-competitors').getByRole('button', { name: 'Use suggestion' }).click();
  await expect(page.getByRole('textbox', { name: 'Competitors' })).toHaveValue('Graphite: graphite.dev\nMergify: mergify.com');

  // Brand terms: keeps yours, adds new spellings, skips competitor names
  await page.getByRole('button', { name: 'Suggest brand terms' }).click();
  await page.getByTestId('suggestion-brand_terms').getByRole('button', { name: 'Use suggestion' }).click();
  await expect(page.getByRole('textbox', { name: 'Brand terms' })).toHaveValue('Shipyard, shipyard.dev, ShipYard HQ');

  // Dismiss leaves the field alone
  await page.getByRole('button', { name: 'Suggest exclude phrases' }).click();
  await expect(page.getByTestId('suggestion-exclude_terms-value')).toHaveText('naval shipyard, shipyard workers');
  await page.getByTestId('suggestion-exclude_terms').getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('textbox', { name: 'Exclude phrases' })).toHaveValue('');

  // A domain that already matches says so instead of offering a no-op
  await page.getByRole('button', { name: 'Suggest your domain' }).click();
  await expect(page.getByTestId('suggestion-target_domain')).toContainText('Nothing to change');

  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText(/^Saved/).first()).toBeVisible();
  const { project: p } = await (await request.get(`/api/projects/${id}/export.json`)).json();
  expect(p.description).toMatch(/merge queue for GitHub/);
  expect(p.brand_terms).toEqual(['Shipyard', 'shipyard.dev', 'ShipYard HQ']);
  expect(p.competitor_terms.map((c: any) => c.name)).toEqual(['Graphite', 'Mergify']);
  expect(p.exclude_terms).toEqual([]);
});

test('suggestions use unsaved edits on the card', async ({ page, request }) => {
  await openSettings(page, request, { name: 'Shipyard draft', brand_terms: ['Shipyard'] });
  await page.getByRole('textbox', { name: 'Competitors' }).fill('Mergify');
  await page.getByRole('button', { name: 'Suggest competitors' }).click();
  // Mergify is already in the (unsaved) list, so only Graphite is new
  await expect(page.getByTestId('suggestion-competitors')).toContainText('Adds Graphite');
  await expect(page.getByTestId('suggestion-competitors-value')).toHaveText('Mergify: mergify.com\nGraphite: graphite.dev');
});

test('the API rejects a field it cannot suggest', async ({ request }) => {
  const { id } = await (await request.post('/api/projects', { data: { name: 'Shipyard api' } })).json();
  const r = await request.post(`/api/projects/${id}/ai/suggest-field`, { data: { field: 'budget_run' } });
  expect(r.status()).toBe(400);
});
