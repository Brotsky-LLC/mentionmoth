import { expect, test } from '@playwright/test';

test('run labels use project numbers across reports, charts and print, while links keep their IDs', async ({ page, request }) => {
  const tracked = await (await request.get('/api/models')).json();
  try {
    expect((await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'Numbering GPT' }] } })).ok()).toBeTruthy();
    const p = await (await request.post('/api/projects', { data: {
      name: 'Run Numbers Co', target_domain: 'myguardforce.com', brand_terms: ['MyGuardForce'],
      competitor_terms: [{ name: 'TrackTik', terms: ['TrackTik'] }],
    } })).json();
    const project = `/app#/p/${p.id}`;
    const questions = await request.post(`/api/projects/${p.id}/questions`, { data: { items: [{ text: 'Best guard scheduling software?' }] } });
    expect(questions.ok()).toBeTruthy();
    const [question] = await (await request.get(`/api/projects/${p.id}/questions`)).json();
    let latestId = '';
    for (const web_search of [false, true]) {
      const response = await request.post(`/api/projects/${p.id}/runs`, { data: { web_search } });
      expect(response.ok()).toBeTruthy();
      const { run_id, run_number } = await response.json();
      expect(run_id).toMatch(/^run_/);
      expect(run_number).toBe(web_search ? 2 : 1);
      await expect.poll(async () => (await (await request.get(`/api/runs/${run_id}`)).json()).run.status, { timeout: 90_000 }).toBe('done');
      latestId = run_id;
    }

    await page.goto(`${project}/reports/competitors`);
    await expect(page.getByRole('heading', { name: 'Latest run #2', exact: true })).toBeVisible();
    await expect(page.locator('svg text').filter({ hasText: /^#2 / })).toBeVisible();
    await expect(page.locator('svg circle title').filter({ hasText: /#2 / }).first()).toBeAttached();
    await expect(page.locator('main.print-page')).not.toContainText(/run_[A-Za-z0-9]+/);
    await page.getByRole('link', { name: /TrackTik/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${p.id}/c/TrackTik$`));
    await expect(page.getByRole('heading', { name: 'TrackTik', exact: true })).toBeVisible();
    const competitorChart = page.locator('[data-slot="card"]').filter({ has: page.getByRole('heading', { name: 'Mention share over time' }) });
    await expect(competitorChart.locator('svg text').filter({ hasText: /^#2 / })).toBeVisible();
    await expect(competitorChart.locator('svg circle title').filter({ hasText: /#2 / }).first()).toBeAttached();

    await page.goto(`${project}/reports/heatmap?web=on`);
    await expect(page.getByRole('columnheader', { name: '#2 🌐' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: '#1', exact: true })).toHaveCount(0);
    const heatmapLink = page.locator(`a[href="#/p/${p.id}/runs/${latestId}"]`);
    await expect(heatmapLink).toHaveCount(1);
    await heatmapLink.click();
    await expect(page).toHaveURL(new RegExp(`/runs/${latestId}$`));
    await expect(page.getByRole('heading', { name: /Run #2/ })).toBeVisible();

    await page.goto(`${project}/reports/cost`);
    const costRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: '#2', exact: true }) });
    await expect(costRow).toBeVisible();
    await costRow.getByRole('cell', { name: '#2', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/runs/${latestId}$`));

    await page.goto(project);
    await expect(page.locator('svg text').filter({ hasText: /^#2 / })).toBeVisible();
    await page.goto(`${project}/q/${question.id}`);
    await expect(page.getByRole('link', { name: '#2', exact: true })).toHaveAttribute('href', `#/p/${p.id}/runs/${latestId}`);

    await page.goto(`${project}/share`);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.report-document').first()).toContainText('Latest run #2');
    await expect(page.getByTestId('evidence-page').first()).toContainText('Run #2');
    await expect(page.locator('.report-document').first()).not.toContainText(latestId);
  } finally {
    await request.put('/api/models', { data: { models: tracked.map((m: any) => ({ ...m, enabled: !!m.enabled })) } });
  }
});
