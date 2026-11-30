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
