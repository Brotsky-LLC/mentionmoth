import { expect, test, type Page } from '@playwright/test';

// Mote uses a dedicated pose for each state. These drive the real UI with the API responses adjusted to each state.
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

test('listen in the run banner while a run is running, found on the run once it finishes with mentions', async ({ page, request }) => {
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
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto(`/app#/p/${p.id}/runs/${run.run_id}`);
  // exactly one Mote while running: listening, in the banner, next to the run's progress text
  await expect(page.locator('.mote')).toHaveCount(1);
  const banner = page.locator('.mote').locator('xpath=..');
  await expect(banner).toContainText(`Run #${run.run_number}`);
  const icon = page.locator('.mote svg');
  const cancel = banner.getByRole('button', { name: 'Cancel' });
  const [bannerBox, iconBox, cancelBox] = await Promise.all([banner.boundingBox(), icon.boundingBox(), cancel.boundingBox()]);
  expect(iconBox!.x).toBeGreaterThan(bannerBox!.x);
  expect(cancelBox!.x + cancelBox!.width).toBeLessThan(bannerBox!.x + bannerBox!.width);
  expect(cancelBox!.height).toBeGreaterThanOrEqual(44);
  await expect(icon.locator('[data-part="scene-prop"]')).toHaveCount(1);
  await expect(icon.locator('[data-part="magnifier"]')).toHaveCount(0);
  await expect(page.locator('.mote svg')).toHaveAttribute('data-pose', 'radar');
  await expect(page.locator('.mote')).toHaveAttribute('data-motion', 'listen');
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

test('mobile: project setup, snapshot and filtered empties each show their own artwork', async ({ page, request }) => {
  const p = await (await request.post('/api/projects', { data: { name: 'Pose Co', target_domain: 'pose.test', brand_terms: ['Pose Co'] } })).json();
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto(`/app#/p/${p.id}`);
  await expect(page.locator('.mote svg')).toHaveAttribute('data-pose', 'questions');
  const question = await request.post(`/api/projects/${p.id}/questions`, { data: { items: [{ text: 'Which tool monitors AI answers?' }] } });
  expect(question.ok()).toBeTruthy();
  await page.reload();
  await expect(page.locator('.mote svg')).toHaveAttribute('data-pose', 'snapshot');
  await page.getByRole('combobox', { name: 'Web search filter' }).click();
  await page.getByRole('option', { name: 'Web search on' }).click();
  await expect(page.locator('.mote svg:not([data-leaving])')).toHaveAttribute('data-pose', 'filter');
  await expect(page.locator('.mote svg')).toHaveCount(1);
});

test('share of voice offers an accessible Settings link until competitors are tracked', async ({ page, request }) => {
  const created = await request.post('/api/projects', { data: { name: 'Voice Co', target_domain: 'voice.test', brand_terms: ['Voice Co'] } });
  expect(created.ok()).toBeTruthy();
  const project = await created.json();
  const questions = await request.post(`/api/projects/${project.id}/questions`, { data: { items: [{ text: 'Which tool tracks share of voice?' }] } });
  expect(questions.ok()).toBeTruthy();
  const run = await request.post(`/api/projects/${project.id}/runs`, { data: {} });
  expect(run.ok()).toBeTruthy();
  const started = await run.json();
  await expect.poll(async () => (await (await request.get(`/api/runs/${started.run_id}`)).json()).run.status, { timeout: 90_000 }).toBe('done');

  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto(`/app#/p/${project.id}`);
  const shareOfVoice = page.getByRole('region', { name: 'Share of voice' });
  await expect(shareOfVoice.getByText('No competitors tracked yet')).toBeVisible();
  await expect(shareOfVoice.locator('.mote')).toHaveAttribute('aria-hidden', 'true');
  await expect(shareOfVoice.locator('.mote svg')).toHaveAttribute('data-pose', 'voice');
  const settings = shareOfVoice.getByRole('link', { name: 'Add competitors in Settings' });
  await expect(settings).toHaveAttribute('href', `#/p/${project.id}/settings`);
  await expect(settings).toHaveCSS('text-decoration-line', 'underline');
  await settings.focus();
  await expect(settings).toBeFocused();
  await expect(settings).toHaveCSS('outline-width', '2px');
  const box = await settings.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  await settings.press('Enter');
  await expect(page).toHaveURL(new RegExp(`#/p/${project.id}/settings$`));
  const field = page.getByRole('textbox', { name: 'Competitors' });
  await expect(field).toBeVisible();
  await field.fill('Rival Co: rival.test');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Saved', { exact: false }).first()).toBeVisible();
  await page.goto(`/app#/p/${project.id}`);
  await expect(shareOfVoice.getByRole('link', { name: /Rival Co/ })).toBeVisible();
  await expect(shareOfVoice.getByText('No competitors tracked yet')).toHaveCount(0);
  await expect(shareOfVoice.locator('.mote')).toHaveCount(0);
});
