import { expect, test } from '@playwright/test';

test('switch between answers and add a missing catalog model to the same run and question', async ({ page, request }) => {
  const firstModel = 'openai/gpt-6-astra';
  const secondModel = 'google/gemini-4-flash';
  const addedModel = 'openai/gpt-6-astra-nano';
  const tracked = await (await request.get('/api/models')).json();
  const project = await (await request.post('/api/projects', { data: { name: 'Answer model switcher', brand_terms: ['Fixture'] } })).json();
  try {
    await request.put('/api/models', { data: { models: [
      { id: firstModel, name: 'Fixture GPT' }, { id: secondModel, name: 'Fixture Gemini' },
    ] } });
    await request.post(`/api/projects/${project.id}/questions`, { data: { items: [{ text: 'Which app tracks visibility?' }, { text: 'Which app tracks citations?' }] } });
    const started = await request.post(`/api/projects/${project.id}/runs`, { data: { force: true } });
    expect(started.ok()).toBeTruthy();
    const { run_id } = await started.json();
    const runOf = async () => (await request.get(`/api/runs/${run_id}`)).json();
    await expect.poll(async () => (await runOf()).run.status, { timeout: 60_000 }).toBe('done');
    const { responses } = await runOf();
    const gpt = responses.find((row: any) => row.question === 'Which app tracks visibility?' && row.model_id === firstModel);
    const gemini = responses.find((row: any) => row.question_id === gpt.question_id && row.model_id === secondModel);

    await page.goto(`/app#/p/${project.id}/a/${gpt.id}`);
    const switcher = page.getByRole('combobox', { name: 'Model for this question and run' });
    await expect(switcher).toHaveText('Fixture GPT');
    await switcher.click();
    await page.getByRole('option', { name: 'Fixture Gemini' }).click();
    await expect(page).toHaveURL(new RegExp(`/a/${gemini.id}$`));
    await expect(switcher).toHaveText('Fixture Gemini');
    await page.getByRole('button', { name: 'Ask another model' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ask another model' });
    await dialog.getByRole('combobox', { name: 'New model' }).click();
    await page.getByRole('combobox', { name: 'Search new model' }).fill('astra nano');
    await page.getByRole('option', { name: /GPT-6 Astra Nano/ }).click();
    await dialog.getByRole('button', { name: 'Run model' }).click();
    await expect(dialog).toBeHidden();
    await expect(switcher).toContainText('GPT-6 Astra Nano');
    await expect(page.getByText('Supplemental answer', { exact: true })).toBeVisible();
    await expect.poll(async () => (await runOf()).run.status, { timeout: 60_000 }).toBe('done');
    const after = await runOf();
    const added = after.responses.filter((row: any) => row.model_id === addedModel);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ question_id: gpt.question_id, status: 'ok' });
    await expect(page).toHaveURL(new RegExp(`/a/${added[0].id}$`));
    expect([after.run.total, after.run.completed]).toEqual([5, 5]);
    expect((await (await request.get('/api/models')).json()).map((m: any) => m.id)).not.toContain(addedModel);
  } finally {
    await request.put('/api/models', { data: { models: tracked.map((m: any) => ({ ...m, enabled: !!m.enabled })) } });
  }
});
