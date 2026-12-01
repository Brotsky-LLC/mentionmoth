import { expect, test } from '@playwright/test';

test('guide reflects saved project progress, offers run preview, and remembers completion dismissal', async ({ page, request }) => {
  const project = await (await request.post('/api/projects', { data: { name: 'Setup guide fixture' } })).json();
  expect(project.id).toBeTruthy();
  const base = `/api/projects/${project.id}`;
  await request.post(base + '/questions', { data: { text: 'Which tools work for this fixture?' } });
  const saved = await (await request.get(base + '/summary')).json();
  await page.route('**' + base + '/summary?*', route => route.fulfill({
    json: { ...saved, questions: [{ active: true }], models: [{ id: 'mock/a' }] },
  }));
  let runState: any[] = [];
  await page.route('**' + base + '/runs', route => route.fulfill({ json: runState }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app#/p/' + project.id);
  const guide = page.getByRole('region', { name: 'Get to your first report' });
  await expect(guide.getByText('3 of 5 setup steps complete')).toBeVisible();
  await expect(guide.getByRole('link', { name: 'Review buyer questions' })).toBeVisible();
  await guide.getByRole('button', { name: 'Preview first run' }).click();
  await expect(page.getByRole('dialog', { name: 'Run questions' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Run questions' }).getByRole('button', { name: 'Cancel' }).click();

  runState = [{ id: 'run_Fixture1', status: 'done', completed: 1, failed: 1 }];
  await page.reload();
  await expect(guide.getByRole('link', { name: 'Review and retry the failed run' }))
    .toHaveAttribute('href', `#/p/${project.id}/runs/run_Fixture1`);

  runState = [{ id: 'run_Fixture2', status: 'done', completed: 2, failed: 0 }];
  await page.reload();
  const complete = page.getByRole('region', { name: 'Your first report is ready' });
  await expect(complete.getByText('5 of 5 setup steps complete')).toBeVisible();
  await expect(complete.getByRole('link', { name: 'Open your report' })).toHaveAttribute('href', `#/p/${project.id}/reports`);
  await complete.getByRole('button', { name: 'Dismiss setup guide' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Setup guide fixture' })).toBeVisible();
  await expect(complete).toHaveCount(0);
});
