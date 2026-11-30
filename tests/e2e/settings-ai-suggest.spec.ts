import { expect, test, type Locator, type Page } from '@playwright/test';

// The mock model answers settings "Suggest" prompts per field (tests/mock-openrouter.js); lib/fieldSuggest.js merges them.
async function openSettings(page: Page, request: any, data: Record<string, unknown>) {
  const res = await request.post('/api/projects', { data });
  expect(res.ok()).toBeTruthy();
  const { id } = await res.json();
  await page.goto(`/app#/p/${id}/settings`);
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(String(data.name));
  return id as string;
}

// Read resolved colors (including OKLCH) as sRGB before calculating WCAG contrast.
async function expectReadablePreview(preview: Locator) {
  const ratios = await preview.evaluate((panel) => {
    const pixel = document.createElement('canvas').getContext('2d')!;
    const luminance = (color: string) => {
      pixel.clearRect(0, 0, 1, 1);
      pixel.fillStyle = color;
      pixel.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
      const linear = (v: number) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      return { value: 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b), a };
    };
    const background = luminance(getComputedStyle(panel).backgroundColor);
    const text = Array.from(panel.querySelectorAll(':scope > :not(:last-child)')).map((child) => luminance(getComputedStyle(child).color).value);
    return { alpha: background.a, text: text.map((value) => (Math.max(background.value, value) + 0.05) / (Math.min(background.value, value) + 0.05)) };
  });
  expect(ratios.alpha).toBe(255);
  expect(ratios.text.length).toBeGreaterThanOrEqual(2);
  for (const ratio of ratios.text) expect(ratio).toBeGreaterThanOrEqual(4.5);
}

test('project name and domain are edited manually while other fields still offer suggestions', async ({ page, request }) => {
  const id = await openSettings(page, request, { name: 'Shipyard buttons', target_domain: 'shipyard.dev' });
  for (const label of ['project name', 'your domain']) {
    await expect(page.getByRole('button', { name: `Suggest ${label}`, exact: true })).toHaveCount(0);
  }
  for (const label of ['description', 'brand terms', 'exclude phrases', 'competitors', 'system prompt']) {
    await expect(page.getByRole('button', { name: `Suggest ${label}`, exact: true })).toBeVisible();
  }

  await page.getByRole('textbox', { name: 'Project name' }).fill('Manual Project');
  await page.getByRole('textbox', { name: 'Your domain' }).fill('manual.test');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText(/^Saved/).first()).toBeVisible();
  const { project } = await (await request.get(`/api/projects/${id}/export.json`)).json();
  expect(project).toMatchObject({ name: 'Manual Project', target_domain: 'manual.test' });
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
  const competitorPreview = page.getByTestId('suggestion-competitors');
  await expect(competitorPreview).toContainText('Adds Mergify');
  await expectReadablePreview(competitorPreview);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await expectReadablePreview(competitorPreview);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  await competitorPreview.getByRole('button', { name: 'Use suggestion' }).click();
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

  // A description that already matches says so instead of offering a no-op.
  await page.getByRole('button', { name: 'Suggest description' }).click();
  await expect(page.getByTestId('suggestion-description')).toContainText('Nothing to change');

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

test('fact sheet and persona suggestions preview without saving, then append editable drafts', async ({ page, request }) => {
  const id = await openSettings(page, request, { name: 'Shipyard cards', target_domain: 'shipyard.dev',
    description: 'Manage pull requests across GitHub repositories.',
    facts: '- Existing product fact',
    personas: [{ name: 'Engineering lead', prompt: 'I manage several teams.' }],
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  const facts = page.getByRole('textbox', { name: 'Product fact sheet' });
  await facts.fill('- Existing product fact\n- New unsaved fact');
  await page.getByRole('button', { name: 'Suggest product fact sheet' }).click();
  const factPreview = page.getByTestId('suggestion-facts');
  await expect(factPreview).toContainText('Verify before saving.');
  await expect(factPreview).toContainText('Manage pull requests across GitHub repositories.');
  await expect(factPreview).toContainText('shipyard.dev');
  await expectReadablePreview(factPreview);
  await expect(facts).toHaveValue('- Existing product fact\n- New unsaved fact');
  await factPreview.getByRole('button', { name: 'Use suggestion' }).click();
  await expect(facts).toHaveValue('- Existing product fact\n- New unsaved fact\n- Description: Manage pull requests across GitHub repositories.\n- Website: shipyard.dev');

  await page.getByRole('button', { name: 'Suggest personas' }).click();
  const personaPreview = page.getByTestId('suggestion-personas');
  await expect(personaPreview).toContainText('Release manager');
  await expect(personaPreview).not.toContainText('Engineering');
  await expectReadablePreview(personaPreview);
  await expect(page.getByRole('textbox', { name: 'Persona 2 name' })).toHaveCount(0);
  await personaPreview.getByRole('button', { name: 'Use suggestion' }).click();
  await expect(page.getByRole('textbox', { name: 'Persona 1 name' })).toHaveValue('Engineering lead');
  await expect(page.getByRole('textbox', { name: 'Persona 2 name' })).toHaveValue('Release manager');
  await page.getByRole('textbox', { name: 'Persona 2 prompt' }).fill('I coordinate weekly releases.');

  const load = async () => (await (await request.get(`/api/projects/${id}/export.json`)).json()).project;
  expect(await load()).toMatchObject({ facts: '- Existing product fact', personas: [{ name: 'Engineering lead', prompt: 'I manage several teams.' }] });
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText(/^Saved/).first()).toBeVisible();
  expect(await load()).toMatchObject({
    facts: '- Existing product fact\n- New unsaved fact\n- Description: Manage pull requests across GitHub repositories.\n- Website: shipyard.dev',
    personas: [{ name: 'Engineering lead', prompt: 'I manage several teams.' }, { name: 'Release manager', prompt: 'I coordinate weekly releases.' }],
  });
});
