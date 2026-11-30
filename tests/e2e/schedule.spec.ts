import { expect, test } from '@playwright/test';

// Project schedule: frequencies, time zone, run options, pause and a preview of the next runs.
test('set up a schedule with a preview of the next runs, then pause it', async ({ page, request }) => {
  await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'GPT' }, { id: 'anthropic/claude-opus-5.5', name: 'Claude' }] } });
  const p = await (await request.post('/api/projects', { data: { name: `Schedule Co ${Date.now()}`, target_domain: 'schedule.test' } })).json();
  await request.post(`/api/projects/${p.id}/questions`, { data: { items: [{ text: 'Scheduled question?', tags: 'pricing' }] } });

  await page.goto(`/app#/p/${p.id}/settings`);
  const card = page.getByTestId('schedule-card');
  const pick = async (label: string, option: string) => { await card.getByRole('combobox', { name: label }).click(); await page.getByRole('option', { name: option, exact: true }).click(); };

  await pick('Frequency', 'On chosen days');
  const days = card.getByRole('group', { name: 'Days' });
  await days.getByRole('button', { name: 'Tue' }).click();
  await days.getByRole('button', { name: 'Thu' }).click();
  await pick('Hour', '8 AM');
  await pick('Minute', ':30');
  await pick('Time zone', 'America/New_York');
  await pick('Web search', 'Both (two runs)');

  const preview = card.getByTestId('schedule-preview');
  await expect(preview).toContainText('Next runs');
  const items = preview.getByRole('listitem');
  await expect(items).toHaveCount(5);
  for (const t of await items.allInnerTexts()) expect(t).toMatch(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), .* 8:30 (AM|PM) EST/); // EST/EDT shown
  await expect(items.first()).toContainText('with and without web search');

  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const saved = (await (await request.get(`/api/projects/${p.id}/summary`)).json());
  expect(saved.project.schedule).toMatchObject({ freq: 'days', hour: 8, minute: 30, tz: 'America/New_York', web: 'both' });
  expect(saved.project.schedule.days.sort()).toEqual([1, 2, 4]); // Monday was on by default
  expect(saved.next_run_at).toBeTruthy();

  await page.reload();
  await expect(page.getByTestId('schedule-card')).toContainText(/Mondays, Tuesdays, Thursdays at 8:30 AM \(America\/New_York\)/);

  await page.getByTestId('schedule-card').getByText('Pause this schedule').click();
  await expect(page.getByTestId('schedule-preview')).toContainText('Paused');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect.poll(async () => (await (await request.get(`/api/projects/${p.id}/summary`)).json()).next_run_at).toBeNull();
});
