import { expect, test } from '@playwright/test';

test('search mode refreshes the quote and Both starts a comparable pair with a diff link', async ({ page, request }) => {
  const previous = await (await request.get('/api/models')).json();
  const modelId = 'openai/search-comparison-fixture';
  const native = 'perplexity/search-comparison-fixture';
  try {
    await request.put('/api/models', { data: { models: [{ id: modelId, name: 'Switchable fixture', prompt_price: 0.000001, completion_price: 0.000004 },
      { id: native, name: 'Native fixture', web_mode: 'native' }] } });
    const { id } = await (await request.post('/api/projects', { data: { name: 'Comparison fixture' } })).json();
    await request.post(`/api/projects/${id}/questions`, { data: { items: [{ text: 'Same questions when search changes?' }] } });
    await page.goto(`/app#/p/${id}`);
    await page.getByRole('button', { name: 'Run questions', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Run questions' });
    const estimate = dialog.getByTestId('run-estimate');
    const search = dialog.getByRole('combobox', { name: 'Search mode' });
    const choose = async (name: string) => { await search.click(); await page.getByRole('option', { name, exact: true }).click(); };
    await expect(search).toHaveText('No web search');
    await expect(estimate).toContainText('2 calls');
    const offQuote = await estimate.textContent();
    await choose('Web search');
    await expect(estimate).toContainText('assume one Exa search');
    const onQuote = await estimate.textContent();
    const cost = (text: string | null) => Number(text?.match(/est\. ~\$([.\d]+)/)?.[1]);
    expect(cost(onQuote)).toBeGreaterThan(cost(offQuote));

    await choose('Both');
    await expect(dialog).toContainText('This doubles answer calls');
    await expect(dialog).toContainText('cannot switch search on and off: Native fixture');
    await expect(estimate).toContainText('× 2 runs');
    await expect(dialog.getByTestId('run-estimate-off')).toContainText('1 calls');
    await expect(dialog.getByTestId('run-estimate-on')).toContainText('1 calls');
    const start = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith(`/api/projects/${id}/runs`));
    await dialog.getByRole('button', { name: 'Start both runs' }).click();
    const response = await start;
    expect(response.ok()).toBeTruthy();
    const { runs, total } = await response.json();
    expect(total).toBe(2);
    expect(runs.map((r: any) => [r.mode, r.run_number])).toEqual([['off', 1], ['on', 2]]);
    const get = async (r: any) => (await (await request.get(`/api/runs/${r.run_id}`)).json());
    await expect.poll(async () => (await Promise.all(runs.map(get))).map((r: any) => r.run.status), { timeout: 45_000 }).toEqual(['done', 'done']);
    const [off, on] = await Promise.all(runs.map(get));
    expect([off.run.web_search, on.run.web_search]).toEqual([0, 1]);
    for (const r of [off, on]) expect(r.responses).toEqual([expect.objectContaining({ model_id: modelId, question: 'Same questions when search changes?' })]);
    const read = async (r: any) => (await (await request.get(`/api/responses/${r.responses[0].id}`)).json());
    expect((await read(off)).citations).toHaveLength(0);
    expect((await read(on)).citations.length).toBeGreaterThan(0);
    await page.getByRole('link', { name: 'Compare paired runs' }).click();
    await expect(page.getByText('Only matching successful answers in both runs are compared.', { exact: false })).toBeVisible();
  } finally {
    await request.put('/api/models', { data: { models: previous.map((m: any) => ({ ...m, enabled: !!m.enabled })) } });
  }
});

test('Models launches a priced A/B comparison for one saved model without changing its web method', async ({ page, request }) => {
  const previous = await (await request.get('/api/models')).json();
  const modelId = 'openai/models-web-fixture';
  const nativeId = 'perplexity/models-web-fixture';
  try {
    await request.put('/api/models', { data: { models: [
      { id: modelId, name: 'Toggleable model fixture', web_mode: 'tool', prompt_price: 0.000001, completion_price: 0.000004 },
      { id: nativeId, name: 'Native model fixture', web_mode: 'native' },
      { id: 'anthropic/no-web-fixture', name: 'Skipped model fixture', web_mode: 'none' },
    ] } });
    const { id } = await (await request.post('/api/projects', { data: { name: 'Models web A/B fixture' } })).json();
    const keptQuestion = 'Which tools show up with and without live web?';
    await request.post(`/api/projects/${id}/questions`, { data: { items: [{ text: keptQuestion }, { text: 'Ignored question' }] } });
    const questions = await (await request.get(`/api/projects/${id}/questions`)).json();
    await request.put(`/api/questions/${questions[1].id}`, { data: { ignored: true } });
    const { id: archived } = await (await request.post('/api/projects', { data: { name: 'Archived Models comparison' } })).json();
    await request.post(`/api/projects/${archived}/questions`, { data: { items: [{ text: 'Tests use active projects only?' }] } });
    await request.post(`/api/projects/${archived}/archive`);
    await request.post('/api/projects', { data: { name: 'Empty Models comparison' } });

    let launches = 0;
    page.on('request', (req) => { if (req.method() === 'POST' && req.url().endsWith(`/api/projects/${id}/runs`)) launches++; });
    await page.goto('/app#/models');
    const launch = page.getByRole('button', { name: 'A/B test web tools for Toggleable model fixture' });
    await expect(launch).toBeVisible();
    await expect(page.getByRole('button', { name: 'A/B test web tools for Native model fixture' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'A/B test web tools for Skipped model fixture' })).toHaveCount(0);
    const method = page.getByRole('combobox', { name: 'Web search method for Toggleable model fixture' });
    await expect(method).toContainText('web: tool');
    await method.click();
    await page.getByRole('option', { name: 'web: skip', exact: true }).click();
    await expect(launch).toHaveCount(0);
    await method.click();
    await page.getByRole('option', { name: 'web: tool', exact: true }).click();
    await expect(launch).toBeDisabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(launch).toBeEnabled();

    await launch.click();
    const choose = page.getByRole('dialog', { name: 'Choose a project for the A/B test' });
    await expect(choose).toBeVisible();
    await choose.getByRole('combobox', { name: 'Project', exact: true }).click();
    await expect(page.getByRole('option', { name: 'Archived Models comparison' })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Empty Models comparison' })).toHaveCount(0);
    await page.getByRole('option', { name: 'Models web A/B fixture', exact: true }).click();
    await choose.getByRole('button', { name: 'Review run estimate' }).click();

    const dialog = page.getByRole('dialog', { name: 'A/B test web tools' });
    await expect(dialog).toContainText('Project: Models web A/B fixture');
    await expect(dialog).toContainText('Toggleable model fixture');
    await expect(dialog).not.toContainText('Native model fixture');
    await expect(dialog).toContainText('Without web tools vs. with web tools');
    await expect(dialog.getByTestId('run-estimate')).toContainText('2 calls (1 q × 1 models × 2 runs)');
    await expect(dialog.getByTestId('run-estimate-off')).toContainText('1 calls');
    await expect(dialog.getByTestId('run-estimate-on')).toContainText('assume one Exa search');
    expect(launches).toBe(0);
    const response = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith(`/api/projects/${id}/runs`));
    await dialog.getByRole('button', { name: 'Start both runs' }).click();
    const started = await response;
    expect(started.ok()).toBe(true);
    const { runs, total } = await started.json();
    expect(total).toBe(2);
    expect(launches).toBe(1);
    expect((await (await request.get('/api/models')).json()).find((m: any) => m.id === modelId).web_mode).toBe('tool');

    const get = async (r: any) => (await (await request.get(`/api/runs/${r.run_id}`)).json());
    await expect.poll(async () => (await Promise.all(runs.map(get))).map((r: any) => r.run.status), { timeout: 45_000 }).toEqual(['done', 'done']);
    const [off, on] = await Promise.all(runs.map(get));
    expect([off.run.web_search, on.run.web_search]).toEqual([0, 1]);
    for (const r of [off, on]) expect(r.responses).toEqual([expect.objectContaining({ model_id: modelId, question: keptQuestion })]);
    await page.getByRole('link', { name: 'Compare paired runs' }).click();
    await expect(page.getByText('Only matching successful answers in both runs are compared.', { exact: false })).toBeVisible();
  } finally {
    await request.put('/api/models', { data: { models: previous.map((m: any) => ({ ...m, enabled: !!m.enabled })) } });
  }
});

test('a member quote displays only metered check credits and never provider dollars', async ({ page, request }) => {
  const { id } = await (await request.post('/api/projects', { data: { name: 'Credit display fixture' } })).json();
  const status = await (await request.get('/api/status')).json();
  let creditQuote: number | null = 1.25;
  await page.route('**/api/status', (route) => route.fulfill({ json: { ...status, can_view_provider_costs: false } }));
  await page.route('**/api/models', (route) => route.fulfill({ json: [{ id: 'fixture/model', name: 'Test model', enabled: 1 }] }));
  await page.route(`**/api/projects/${id}/runs/estimate`, (route) => route.fulfill({
    json: { calls: 1, questions: 1, models: 1, personas: 1, samples: 1, cost: 5.43, estimated_check_credits: creditQuote },
  }));
  await page.goto(`/app#/p/${id}`);
  await page.getByRole('button', { name: 'Run questions', exact: true }).first().click();
  const estimate = page.getByTestId('run-estimate');
  await expect(estimate).toContainText('1.25 check credits');
  await expect(estimate).not.toContainText('$');
  creditQuote = null;
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Run questions', exact: true }).first().click();
  await expect(estimate).toContainText('Check credits unavailable');
  await expect(estimate).not.toContainText('$');
});
