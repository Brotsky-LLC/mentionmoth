import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { readSmallZip, readJsonLines } from '../helpers/read-small-zip';

test('download analysis ZIPs for one project or all projects without sending anything to AI', async ({ page, request }) => {
  const one = await (await request.post('/api/projects', { data: { name: 'Analysis export example' } })).json();
  const two = await (await request.post('/api/projects', { data: { name: 'Analysis export archived example' } })).json();
  await request.post(`/api/projects/${one.id}/questions`, { data: { items: [{ text: 'Which products provide useful citations?' }] } });
  await request.post(`/api/projects/${two.id}/archive`, { data: {} });

  await page.goto(`/app#/p/${one.id}`);
  await page.getByRole('button', { name: 'Export project for AI' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Review the files before sharing');
  const [first] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('link', { name: 'Download ZIP' }).click(),
  ]);
  expect(first.suggestedFilename()).toMatch(/^mentionmoth-prj_.+\.zip$/);
  const contents = readSmallZip(await readFile((await first.path())!));
  expect(JSON.parse(contents['manifest.json'])).toMatchObject({ scope: 'single_project', project_id: one.id });
  expect(readJsonLines(contents['data/projects.jsonl']).map((p) => p.id)).toEqual([one.id]);
  expect(readJsonLines(contents['data/questions.jsonl']).map((q) => q.text)).toContain('Which products provide useful citations?');

  await page.goto('/admin#/export');
  await page.getByRole('button', { name: 'Export all projects for AI' }).click();
  const [second] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('dialog').getByRole('link', { name: 'Download ZIP' }).click(),
  ]);
  expect(second.suggestedFilename()).toMatch(/^mentionmoth-all-projects-.+\.zip$/);
  const full = readSmallZip(await readFile((await second.path())!));
  expect(JSON.parse(full['manifest.json']).scope).toBe('all_projects');
  const projects = readJsonLines(full['data/projects.jsonl']);
  expect(projects.find((p) => p.id === two.id)?.archived_at).toMatch(/Z$/);
  expect(projects.map((p) => p.id)).toContain(one.id);

  expect((await request.get('/api/analysis-export?project=')).status()).toBe(400);
  expect((await request.get('/api/analysis-export?project=prj_12345678')).status()).toBe(404);
  expect((await request.get('/api/analysis-export', { headers: { 'sec-fetch-site': 'cross-site' } })).status()).toBe(403);
});
