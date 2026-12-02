import { expect, test } from '@playwright/test';

// serve.js points TAVILY_BASE_URL at the fake Tavily in tests/mock-openrouter.js and sets TAVILY_API_KEY,
// so Tavily is available here; the saved default is still OpenRouter's web search.
test('Settings switches web search to Tavily and web-search answers cite the Tavily results', async ({ page, request }) => {
  const previous = await (await request.get('/api/models')).json();
  const modelId = 'openai/tavily-fixture';
  try {
    await request.put('/api/models', { data: { models: [{ id: modelId, name: 'Tavily fixture', web_mode: 'tool', prompt_price: 0.000001, completion_price: 0.000004 }] } });

    await page.goto('/app#/settings');
    const engine = page.getByRole('combobox', { name: 'Web search engine' });
    await expect(engine).toHaveText('OpenRouter web search (default)');
    await engine.click();
    await page.getByRole('option', { name: 'Tavily', exact: true }).click();
    await expect(page.getByText('Web search engine saved')).toBeVisible();
    await expect.poll(async () => (await (await request.get('/api/settings')).json()).web_search_engine).toBe('tavily');
    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Web search engine' })).toHaveText('Tavily');

    const { id } = await (await request.post('/api/projects', { data: { name: 'Tavily fixture project' } })).json();
    await request.post(`/api/projects/${id}/questions`, { data: { items: [{ text: 'Which guard software should we use?' }] } });
    await page.goto(`/app#/p/${id}`);
    await page.getByRole('button', { name: 'Run questions', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Run questions' });
    await dialog.getByRole('combobox', { name: 'Search mode' }).click();
    await page.getByRole('option', { name: 'Web search', exact: true }).click();
    await expect(dialog.getByTestId('run-estimate')).toContainText('assume one Tavily search');

    const start = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith(`/api/projects/${id}/runs`));
    await dialog.getByRole('button', { name: 'Start run' }).click();
    const response = await start;
    expect(response.ok()).toBeTruthy();
    const { run_id: runId } = await response.json();
    const run = async () => (await (await request.get(`/api/runs/${runId}`)).json());
    await expect.poll(async () => (await run()).run.status, { timeout: 45_000 }).toBe('done');
    const { responses } = await run();
    expect(responses).toHaveLength(1);
    const answer = await (await request.get(`/api/responses/${responses[0].id}`)).json();
    expect(answer.status).toBe('ok');
    expect(answer.citations.map((c: any) => c.url)).toEqual(['https://tavily-fixture.example/guard-software', 'https://myguardforce.com/pricing']);
  } finally {
    await request.put('/api/settings', { data: { web_search_provider: 'openrouter' } });
    await request.put('/api/models', { data: { models: previous.map((m: any) => ({ ...m, enabled: !!m.enabled })) } });
  }
});
