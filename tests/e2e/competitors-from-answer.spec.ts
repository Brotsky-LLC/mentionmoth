import { expect, test } from '@playwright/test';

// Answer page: AI lists the companies an answer recommends; adding them updates the project's competitors.
test.setTimeout(120_000);

test('find competitors in an answer with AI and add them to the project', async ({ page, request }) => {
  await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'GPT' }] } });
  const p = await (await request.post('/api/projects', { data: { name: 'Guard Co', target_domain: 'guard.test', brand_terms: ['MyGuardForce'], competitor_terms: [{ name: 'TrackTik', terms: ['TrackTik'] }] } })).json();
  await request.post(`/api/projects/${p.id}/questions`, { data: { items: [{ text: 'Best guard software?' }, { text: 'Guard tour apps?' }, { text: 'Security scheduling tools?' }, { text: 'Guard reporting?' }] } });
  const run = await (await request.post(`/api/projects/${p.id}/runs`, { data: { force: true } })).json();
  await expect.poll(async () => (await (await request.get(`/api/runs/${run.run_id}`)).json()).run.status, { timeout: 60_000 }).toBe('done');
  // an answer that names Silvertrac (the mock's answers vary)
  const answers = (await (await request.get(`/api/runs/${run.run_id}`)).json()).responses;
  let target: any = null;
  for (const a of answers) { const full = await (await request.get(`/api/responses/${a.id}`)).json(); if (/Silvertrac/.test(full.content || '')) { target = full; break; } }
  expect(target).toBeTruthy();

  await page.goto(`/app#/p/${p.id}/a/${target.id}`);
  await page.getByRole('button', { name: 'Find competitors with AI' }).click();
  const dialog = page.getByRole('dialog', { name: 'Competitors in this answer' });
  const list = dialog.getByTestId('competitor-suggestions');
  await expect(list.getByText('Silvertrac', { exact: true })).toBeVisible();
  await expect(list.getByText('MyGuardForce')).toHaveCount(0); // never suggests the brand itself
  if (/TrackTik|Track Tik/.test(target.content)) await expect(list.getByText(/already tracked/).first()).toBeVisible();

  await dialog.getByRole('button', { name: /^Add \d+ competitors?$/ }).click();
  await expect(page.getByText(/Added \d+ competitors?/)).toBeVisible();
  await expect(dialog).toBeHidden();

  const project = await (await request.get(`/api/projects/${p.id}/summary`)).json();
  const names = (project.competitor_terms || project.project?.competitor_terms || []).map((c: any) => c.name);
  expect(names).toEqual(expect.arrayContaining(['TrackTik', 'Silvertrac']));
});
