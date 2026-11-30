import { expect, test, type Page } from '@playwright/test';

// Mote appears in exactly three states: the first empty dashboard (hello), a run that is actually running (search)
// and a finished run that actually found a mention (found). These drive the real UI with the API responses
// adjusted to each state.
test.setTimeout(120_000);

test.beforeAll(async ({ request }) => {
  // models the mock OpenRouter answers for (the suite may run this file on its own)
  await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'GPT' }, { id: 'anthropic/claude-opus-5.5', name: 'Claude' }] } });
});

const moteOf = (page: Page, scope = page.locator('body')) => scope.locator('.mote');

test('hello on the first empty dashboard, decorative next to the welcome text', async ({ page }) => {
  await page.route('**/api/home', (r) => r.fulfill({ json: { projects: [] } }));
  await page.goto('/app#/');
  await expect(page.getByText('Track what AI says about your projects')).toBeVisible();
  const mote = moteOf(page);
  await expect(mote).toHaveCount(1);
  await expect(mote.locator('svg')).toHaveAttribute('data-pose', 'hello');
  await expect(mote).toHaveAttribute('aria-hidden', 'true');
  // ids are prefixed per instance; the named parts are still addressable
  await expect(mote.locator('[data-part="wings"]')).toHaveCount(1);
  expect(await mote.locator('[id="wings"]').count()).toBe(0);
});

test('search in the run banner while a run is running, found on the run once it finishes with mentions', async ({ page, request }) => {
  const p = await (await request.post('/api/projects', { data: { name: 'MoteCo', target_domain: 'moteco.test', brand_terms: ['MoteCo'] } })).json();
  await request.post(`/api/projects/${p.id}/questions`, { data: { items: [{ text: 'Best moth tracker?' }] } });
  const run = await (await request.post(`/api/projects/${p.id}/runs`, { data: {} })).json();
  await expect.poll(async () => (await (await request.get(`/api/runs/${run.run_id}`)).json()).run.status, { timeout: 90_000 }).not.toBe('running');

  // Present the finished run as still running at first, then as done with one mention.
  let phase: 'running' | 'done' = 'running';
  await page.route(`**/api/projects/${p.id}/runs`, async (route) => {
    const json = await (await route.fetch()).json();
    if (phase === 'running') json[0] = { ...json[0], status: 'running', completed: 0 };
    await route.fulfill({ json });
  });
  await page.route(`**/api/runs/${run.run_id}`, async (route) => {
    const json = await (await route.fetch()).json();
    json.run.status = phase;
    json.responses = json.responses.map((x: any, i: number) => (phase === 'running' ? { ...x, status: 'pending' } : { ...x, status: 'ok', brand_mentioned: i === 0 ? 1 : x.brand_mentioned }));
    await route.fulfill({ json });
  });
  await page.goto(`/app#/p/${p.id}/runs/${run.run_id}`);
  // exactly one Mote while running: searching, in the banner, next to the run's progress text
  await expect(page.locator('.mote')).toHaveCount(1);
  const banner = page.locator('.mote').locator('xpath=..');
  await expect(banner).toContainText(`Run #${run.run_number}`);
  await expect(page.locator('.mote svg')).toHaveAttribute('data-pose', 'search');
  await expect(page.locator('.mote')).toHaveAttribute('data-motion', 'flutter');
  await expect(page.getByTestId('run-mote')).toHaveCount(0);

  phase = 'done';
  const box = page.getByTestId('run-mote');
  await expect(box).toContainText(/Mentioned in \d+ of \d+ answers/, { timeout: 10_000 });
  await expect(box.locator('.mote svg')).toHaveAttribute('data-pose', 'found');
  await expect(page.locator('.mote')).toHaveCount(1);
});

test('no Mote for a finished run without mentions', async ({ page, request }) => {
  const p = await (await request.post('/api/projects', { data: { name: 'Quiet Co', target_domain: 'quiet.test', brand_terms: ['Quiet Co'] } })).json();
  await request.post(`/api/projects/${p.id}/questions`, { data: { items: [{ text: 'Anything quiet?' }] } });
  const run = await (await request.post(`/api/projects/${p.id}/runs`, { data: {} })).json();
  await expect.poll(async () => (await (await request.get(`/api/runs/${run.run_id}`)).json()).run.status, { timeout: 90_000 }).not.toBe('running');
  await page.route(`**/api/runs/${run.run_id}`, async (route) => {
    const json = await (await route.fetch()).json();
    json.responses = json.responses.map((x: any) => ({ ...x, brand_mentioned: 0 }));
    await route.fulfill({ json });
  });
  await page.goto(`/app#/p/${p.id}/runs/${run.run_id}`);
  await expect(page.getByRole('heading', { name: new RegExp(`Run #${run.run_number}\\b`) })).toBeVisible();
  await expect(page.getByTestId('run-mote')).toHaveCount(0);
});

test('reduced motion: Mote is still shown, but nothing moves', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.route('**/api/home', (r) => r.fulfill({ json: { projects: [] } }));
  await page.goto('/app#/');
  const wing = page.locator('.mote [data-part="arm-right"]');
  await expect(wing).toHaveCount(1);
  expect(await wing.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  await ctx.close();
});
