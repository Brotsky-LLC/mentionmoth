import { expect, test } from '@playwright/test';

test('dark-theme reports print the matrix and every sample without clipping, on the private and public report', async ({ page, request }, info) => {
  const project = await (await request.post('/api/projects', { data: { name: 'Print Audit', target_domain: 'print.test' } })).json();
  const latest = { id: 'run_print', number: 2, created_at: '2026-11-30T10:00:00Z' };
  const models = Array.from({ length: 9 }, (_, i) => ({ id: `fixture-${i}`, name: `Assistant ${i + 1}` }));
  const yes = { mentions: 2, samples: 2, position: 1, cited: true, inaccurate: false, competitors: [] };
  const long = 'Beginning of first answer\n' + 'Verbatim long answer with a readable line.\n'.repeat(165) + 'End of first answer';
  const longLine = 'A long code line ' + 'without-breaks'.repeat(20) + ' with a visible end.';
  const codeBlock = ['Second complete answer ends here.', '', '```text', longLine, '```'].join('\n');
  const answers = [long, codeBlock].map((content, sample_idx) => ({
    id: `ans-${sample_idx}`, content, sample_idx, created_at: latest.created_at, web_search: 1, run_number: latest.number,
  }));
  await page.route(`**/api/projects/${project.id}/report`, (r) => r.fulfill({ json: {
    generated_at: latest.created_at, project: { name: 'Print Audit', target_domain: 'print.test' }, latest,
    questions: 1, models: models.map((m) => m.name), kpis: { visibility: 1, recommended_rate: 1, avg_position: 1, cited_rate: 1 },
    summary: 'Reports remain readable.', trend: [{ created_at: '2026-11-29T10:00:00Z', visibility: 0.5 }, { created_at: latest.created_at, visibility: 1 }],
    per_model: models.map((m) => ({ ...m, visibility: 1 })), share_of_voice: [{ name: 'Print Audit', cells: 2, you: true }], gaps: [], outreach: [],
    appendix: { models, questions: [{ id: 'question-1', text: 'Which assistant helps?', cells: [{ ...yes, answers }, ...Array(8).fill(null)] }] },
  } }));
  await page.goto(`/app#/p/${project.id}/share`);
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeVisible();
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await expect(page.locator('.report-document').first()).toHaveCSS('color', 'rgb(24, 24, 27)');
  await expect(page.getByRole('heading', { name: 'Answer matrix' })).toBeVisible();

  // The admin inspection launcher is portalled outside the app shell. It must never overlay a PDF.
  await expect(page.getByTestId('inspect-prompt-toggle')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('inspect-prompt-toggle')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Answer matrix' })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(3);
  await expect(page.getByRole('columnheader', { name: 'Assistant 9' })).toBeVisible();
  await expect(page.getByText('Beginning of first answer', { exact: false })).toContainText('End of first answer');
  await expect(page.getByText('Second complete answer ends here.')).toBeVisible();
  const code = page.getByTestId('evidence-page').last().locator('pre');
  await expect(code).toHaveText(longLine);
  await expect(code).toHaveCSS('white-space', 'pre-wrap');
  await expect(code).toHaveCSS('overflow', 'visible');
  expect(await code.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(page.locator('.report-document').first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.locator('.report-document header .text-muted-foreground').first()).toHaveCSS('color', 'rgb(69, 69, 82)');
  await page.pdf({ path: info.outputPath('private-report.pdf'), format: 'Letter', printBackground: false });

  const link = await (await request.post(`/api/projects/${project.id}/shares`, { data: {} })).json();
  await page.goto(`/r/${link.token}`);
  await expect(page.getByRole('heading', { name: 'Print Audit' })).toBeVisible();
  await expect(page.locator('.report-appendix')).toHaveCount(1); // evidence pages are part of shared reports too
  // Link previews get a dynamic report card, which unfurlers can load signed out and nobody caches.
  const cardPath = `/r/${link.token}/opengraph-image`;
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', new RegExp(`${cardPath}(\\?|$)`));
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', new RegExp(`${cardPath}(\\?|$)`));
  const card = await request.get(cardPath);
  expect(card.headers()['content-type']).toBe('image/png');
  expect(card.headers()['cache-control']).toContain('no-store');
  const png = await card.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect((await request.get(`/r/${'A'.repeat(32)}/opengraph-image`)).status()).toBe(404);
  await expect(page.locator('.report-document').first()).toHaveCSS('color', 'rgb(24, 24, 27)');
  await page.pdf({ path: info.outputPath('public-report.pdf'), format: 'A4', printBackground: false });
});
