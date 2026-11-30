import { expect, test, type Locator, type Page } from '@playwright/test';

async function contrast(locator: Locator) {
  return locator.evaluate((element) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    type Rgba = [number, number, number, number];
    const sample = (color: string): Rgba => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r / 255, g / 255, b / 255, a / 255];
    };
    const over = ([r, g, b, a]: Rgba, [br, bg, bb]: Rgba): Rgba =>
      [r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a), 1];
    const chain: Element[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) chain.unshift(node);
    const background = chain.reduce<Rgba>((bg, node) => over(sample(getComputedStyle(node).backgroundColor), bg), [1, 1, 1, 1]);
    const foreground = over(sample(getComputedStyle(element).color), background);
    const linear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    const luma = ([r, g, b]: Rgba) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    const [fg, bg] = [luma(foreground), luma(background)];
    return { ratio: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05), backgroundLuma: bg };
  });
}

async function chooseTheme(page: Page, theme: 'Light' | 'Dark') {
  await page.getByRole('radio', { name: theme, exact: true }).click();
  if (theme === 'Dark') await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  else await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
}

function expectPanel(result: { ratio: number; backgroundLuma: number }, theme: 'Light' | 'Dark') {
  expect.soft(result.ratio).toBeGreaterThanOrEqual(4.5);
  if (theme === 'Dark') expect.soft(result.backgroundLuma).toBeLessThan(0.15);
  else expect.soft(result.backgroundLuma).toBeGreaterThan(0.8);
}

const model = { id: 'test/contrast-model', name: 'Contrast fixture model', provider: 'test', alias: true,
  prompt_price: 0, completion_price: 0, created: 1 };
const themes = ['Light', 'Dark'] as const;

test('Models news, selected chip and AI badges remain legible in both themes', async ({ page }) => {
  await page.route('**/api/catalog', (route) => route.fulfill({ json: {
    models: [model], new_models: [model], latest: [model], popular: [], sets: [], companies: [],
  } }));
  await page.route('**/api/models', (route) => route.fulfill({ json: [] }));
  await page.goto('/app#/models');
  const title = page.getByRole('heading', { name: 'New on OpenRouter since you last looked' });
  const card = page.locator('[data-slot="card"]').filter({ has: title });
  const chip = card.getByRole('button', { name: model.name });
  const badge = page.getByText('always latest', { exact: true });
  await expect(chip).toBeVisible();
  await chip.click(); // selection is local; do not save the fixture
  for (const theme of themes) {
    await chooseTheme(page, theme);
    const [heading, icon, selected, alias] = await Promise.all([
      contrast(title), contrast(title.locator('svg')), contrast(chip), contrast(badge),
    ]);
    await test.info().attach(`models-${theme.toLowerCase()}-contrast`, { body: JSON.stringify({ heading, icon, selected, alias }), contentType: 'application/json' });
    expectPanel(heading, theme);
    expect.soft(icon.ratio).toBeGreaterThanOrEqual(3);
    expect.soft(selected.ratio).toBeGreaterThanOrEqual(4.5);
    expect.soft(alias.ratio).toBeGreaterThanOrEqual(4.5);
    if (theme === 'Dark') expect.soft(alias.backgroundLuma).toBeLessThan(0.15);
  }
});

test('Run summary and Answer scoring retain the AI accent without a pale dark panel', async ({ page, request }) => {
  const projectResponse = await request.post('/api/projects', { data: { name: 'AI Surface Theme Fixture' } });
  expect(projectResponse.ok()).toBeTruthy();
  const project = await projectResponse.json();
  const created_at = '2026-11-30T10:00:00Z';
  await page.route('**/api/runs/run_themefixture', (route) => route.fulfill({ json: {
    run: { id: 'run_themefixture', status: 'done', number: 6, total: 0, completed: 0,
      created_at, trigger: 'manual', cost: 0, settings: {}, summary: 'Visibility increased to **24%**.' },
    responses: [],
  } }));
  await page.route('**/api/responses/ans_themefixture', (route) => route.fulfill({ json: {
    id: 'ans_themefixture', project_id: project.id, project, model_id: model.id, status: 'ok',
    question: 'Which apps track visibility?', question_id: 'que_theme', run_id: 'run_themefixture',
    run_number: 6, content: 'Fixture answer.', judge: { mentioned: true, inaccuracies: [{ claim: 'The fixture is a search engine.' }] }, created_at,
    siblings: [{ id: 'ans_themefixture', sample_idx: 0 }, { id: 'ans_themeother', sample_idx: 1 }],
    previous: [], competitors: [], citations: [], answer_urls: [],
  } }));
  await page.goto(`/app#/p/${project.id}/runs/run_themefixture`);
  const summary = page.getByRole('heading', { name: 'Summary', exact: true });
  const summaryText = page.getByText('Visibility increased to', { exact: false });
  await expect(summaryText).toBeVisible();
  for (const theme of themes) {
    await chooseTheme(page, theme);
    const [heading, icon, text] = await Promise.all([contrast(summary), contrast(summary.locator('svg')), contrast(summaryText)]);
    await test.info().attach(`run-${theme.toLowerCase()}-contrast`, { body: JSON.stringify({ heading, icon, text }), contentType: 'application/json' });
    expectPanel(heading, theme);
    expect.soft(icon.ratio).toBeGreaterThanOrEqual(3);
    expect.soft(text.ratio).toBeGreaterThanOrEqual(4.5);
    if (theme === 'Dark') {
      const surface = await summary.locator('xpath=ancestor::*[@data-slot="card"][1]').evaluate((card) => {
        const reference = document.createElement('span');
        reference.style.backgroundColor = 'var(--card)';
        card.append(reference);
        const colors = { actual: getComputedStyle(card).backgroundColor, expected: getComputedStyle(reference).backgroundColor };
        reference.remove();
        return colors;
      });
      expect(surface.actual).toBe(surface.expected);
    }
  }
  await page.goto(`/app#/p/${project.id}/a/ans_themefixture`);
  const scoring = page.getByRole('heading', { name: 'AI scoring' });
  const sample = page.getByRole('link', { name: '#1 ·', exact: true });
  const claim = page.getByText('The fixture is a search engine.', { exact: false });
  const warning = page.getByText('Inaccurate claims', { exact: true });
  await expect(scoring).toBeVisible();
  await expect(claim).toBeVisible();
  for (const theme of themes) {
    await chooseTheme(page, theme);
    const [icon, selected, claimText, warningText] = await Promise.all([
      contrast(scoring.locator('svg')), contrast(sample), contrast(claim), contrast(warning),
    ]);
    await test.info().attach(`answer-${theme.toLowerCase()}-contrast`, { body: JSON.stringify({ icon, selected, claimText, warningText }), contentType: 'application/json' });
    expect.soft(icon.ratio).toBeGreaterThanOrEqual(3);
    expect.soft(selected.ratio).toBeGreaterThanOrEqual(4.5);
    expectPanel(claimText, theme);
    expect.soft(warningText.ratio).toBeGreaterThanOrEqual(4.5);
  }
});

test('Overview answer matrix uses readable tints for hits, competitors and misses', async ({ page, request }) => {
  const projectResponse = await request.post('/api/projects', { data: { name: 'Matrix Theme Fixture' } });
  expect(projectResponse.ok()).toBeTruthy();
  const project = await projectResponse.json();
  const models = [{ id: 'test/mentioned', name: 'Mentioned model' }, { id: 'test/competitor', name: 'Competitor model' }, { id: 'test/missed', name: 'Missed model' }];
  const cell = { mentions: 0, n: 1, competitor_names: [], latest_id: 'ans_fixture' };
  await page.route(`**/api/projects/${project.id}/summary?*`, (route) => route.fulfill({ json: {
    project, tags: [], personas: [], trend: [], perModel: [], shareOfVoice: [], models,
    questions: [{ id: 'que_fixture', text: 'Which apps track visibility?', active: true }],
    kpis: { cells: 3, cells_mentioned: 1, answers_stored: 3, visibility: 1 / 3, total_cost: 0 },
    cells: {
      'que_fixture|test/mentioned': { ...cell, mentions: 1, position: 2 },
      'que_fixture|test/competitor': { ...cell, competitor_names: ['Fixture competitor'] },
      'que_fixture|test/missed': cell,
    },
  } }));
  await page.goto(`/app#/p/${project.id}`);
  await expect(page.getByRole('heading', { name: 'Answer matrix' })).toBeVisible();
  const matrix = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Question', exact: true }) });
  for (const theme of themes) {
    await chooseTheme(page, theme);
    const [hit, competitor, miss] = await Promise.all(['#2', '1 comp', '—'].map((name) => contrast(matrix.getByRole('link', { name, exact: true }))));
    await test.info().attach(`matrix-${theme.toLowerCase()}-contrast`, { body: JSON.stringify({ hit, competitor, miss }), contentType: 'application/json' });
    for (const result of [hit, competitor, miss]) expectPanel(result, theme);
    if (theme === 'Dark') expect.soft(miss.backgroundLuma).toBeGreaterThan((await contrast(page.locator('body'))).backgroundLuma);
  }
});
