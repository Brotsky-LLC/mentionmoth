import { expect, test, type Page } from '@playwright/test';

// The report is page one; after the answer matrix, every AI answer gets its own evidence page,
// in the app, in the printed PDF, and on public share links (which also credit the brand's site with a followable link).
test.setTimeout(120_000);

async function checkFormattedAnswer(page: Page) {
  const evidence = page.getByTestId('evidence-page').filter({ has: page.getByRole('heading', { name: 'Which app offers formatted evidence?' }) }).first();
  const answer = evidence.locator('.report-answer-text');
  await expect(answer.getByRole('heading', { name: 'Recommendation', level: 5 })).toBeVisible();
  await expect(answer.locator('strong')).toHaveText('Example App');
  await expect(answer.locator('em')).toHaveText('reviews');
  await expect(answer.getByRole('listitem')).toHaveCount(2);
  const guide = answer.getByRole('link', { name: 'Review guide' });
  await expect(guide).toHaveAttribute('href', 'https://example.test/reviews');
  await expect(guide).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  await expect(answer).toContainText('Chart caption');
  await expect(answer).toContainText('<span>this text</span>');
  await expect(answer.locator('img, span')).toHaveCount(0);
}

async function checkEvidence(page: Page, total: number) {
  const pages = page.getByTestId('evidence-page');
  await expect(pages).toHaveCount(total);
  const first = pages.first();
  await expect(first).toContainText(`Evidence 1 of ${total} · Evidence Co`);
  const projectLinks = pages.locator('header').getByRole('link', { name: 'https://myguardforce.com/' });
  await expect(projectLinks).toHaveCount(total);
  await expect(projectLinks.first()).toHaveAttribute('href', 'https://myguardforce.com/');
  expect(await projectLinks.first().getAttribute('rel')).toBeNull();
  await expect(first.getByRole('heading', { level: 2 })).toHaveText('Best guard scheduling software?');
  await expect(first).toContainText('Brand named');
  await expect(first).toContainText('Recommended');
  await expect(first).toContainText('Cited as source');
  await expect(first.getByRole('heading', { name: 'Full answer' })).toBeVisible();
  // Web search was on, so the mock cites sources; third-party links don't pass on credit.
  const cite = first.getByRole('link', { name: 'MyGuardForce features' });
  await expect(cite).toHaveAttribute('href', 'https://myguardforce.com/features');
  await expect(cite).toHaveAttribute('rel', /nofollow/);
  await expect(page.getByTestId('evidence-page').last()).toContainText(`Evidence ${total} of ${total}`);
  // The brand's own site is a plain, followable link on page one.
  const site = page.locator('.report-document').first().getByRole('link', { name: 'myguardforce.com' });
  await expect(site).toHaveAttribute('href', 'https://myguardforce.com/');
  expect(await site.getAttribute('rel')).toBeNull();
}

test('each AI answer gets its own evidence page, in the app, the PDF and share links', async ({ page, request }, info) => {
  const tracked = await (await request.get('/api/models')).json();
  try {
    await request.put('/api/models', { data: { models: [
      { id: 'openai/gpt-6-astra', name: 'Evidence GPT' }, { id: 'google/gemini-4-flash', name: 'Evidence Gemini' },
    ] } });
    const project = await (await request.post('/api/projects', { data: {
      name: 'Evidence Co', target_domain: 'myguardforce.com', brand_terms: ['MyGuardForce', 'myguardforce.com'],
    } })).json();
    await request.post(`/api/projects/${project.id}/questions`, { data: { items: [{ text: 'Best guard scheduling software?' }, { text: 'TrackTik alternatives?' }, { text: 'Which app offers formatted evidence?' }] } });
    const { run_id } = await (await request.post(`/api/projects/${project.id}/runs`, { data: { force: true, web_search: true } })).json();
    await expect.poll(async () => (await (await request.get(`/api/runs/${run_id}`)).json()).run.status, { timeout: 90_000 }).toBe('done');
    const report = await (await request.get(`/api/projects/${project.id}/report`)).json();
    const total = report.appendix.questions.flatMap((q: any) => q.cells.flatMap((c: any) => c?.answers ?? [])).length;
    expect(total).toBeGreaterThanOrEqual(6); // 3 questions × 2 assistants

    await page.goto(`/app#/p/${project.id}/share`);
    await expect(page.getByRole('heading', { name: 'Evidence Co' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Answer matrix' })).toBeVisible();
    await checkEvidence(page, total);
    await checkFormattedAnswer(page);

    // In print, the matrix and each evidence page start on a new sheet, so the PDF is many pages long.
    await page.emulateMedia({ media: 'print' });
    await checkEvidence(page, total);
    await checkFormattedAnswer(page);
    await expect(page.locator('.report-document').first()).not.toHaveCSS('break-before', 'page');
    await expect(page.locator('.report-appendix')).toHaveCSS('break-before', 'page');
    await expect(page.getByTestId('evidence-page').first()).toHaveCSS('break-before', 'page');
    const pdf = await page.pdf({ path: info.outputPath('evidence-report.pdf'), format: 'Letter', printBackground: false });
    const sheets = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    expect(sheets).toBeGreaterThanOrEqual(total + 2); // page one + matrix + one per answer
    await page.emulateMedia({ media: 'screen' });

    const link = await (await request.post(`/api/projects/${project.id}/shares`, { data: {} })).json();
    await page.goto(`/r/${link.token}`);
    await expect(page.getByRole('heading', { name: 'Evidence Co' })).toBeVisible();
    await checkEvidence(page, total);
    await checkFormattedAnswer(page);
    // Share links stay out of search results, but crawlers may follow the link to the brand's site.
    const robots = await page.locator('meta[name="robots"]').getAttribute('content');
    expect(robots).toContain('noindex');
    expect(robots).not.toContain('nofollow');
  } finally {
    await request.put('/api/models', { data: { models: tracked.map((m: any) => ({ ...m, enabled: !!m.enabled })) } });
  }
});
