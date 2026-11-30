import { expect, test } from '@playwright/test';

test('an answer starts private, can be deliberately published and copied, and can be revoked for everyone', async ({ page, browser, request }) => {
  const tracked = await (await request.get('/api/models')).json();
  const project = await (await request.post('/api/projects', { data: { name: 'Unshared project title', target_domain: 'myguardforce.com', facts: 'Private fixture facts', system_prompt: 'Private fixture instructions' } })).json();
  try {
    await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'Fixture GPT' }] } });
    const question = 'Which tool coordinates a weekly release?';
    const sibling = 'Private sibling fixture question?';
    await request.post(`/api/projects/${project.id}/questions`, { data: { items: [{ text: question }, { text: sibling }] } });
    const started = await request.post(`/api/projects/${project.id}/runs`, { data: { force: true } });
    expect(started.ok()).toBeTruthy();
    const { run_id } = await started.json();
    const readRun = async () => (await (await request.get(`/api/runs/${run_id}`)).json());
    await expect.poll(async () => (await readRun()).run.status, { timeout: 60_000 }).toBe('done');
    const { responses } = await readRun();
    const answer = responses.find((row: any) => row.question === question && row.status === 'ok');
    expect(answer?.id).toBeTruthy();
    const endpoint = `/api/projects/${project.id}/answers/${answer.id}/share`;
    const privatePath = `/app#/p/${project.id}/a/${answer.id}`;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto(privatePath);
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Share this answer' });
    await expect(dialog.getByText('Off. No public link exists for this answer.')).toBeVisible();
    const privateLink = dialog.getByRole('textbox', { name: 'Private answer link' });
    await expect(privateLink).toHaveValue(new URL(privatePath, page.url()).toString());
    // Verify keyboard activation at phone width, including the confirmation actions.
    await dialog.getByRole('button', { name: 'Copy private answer link' }).press('Enter');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await privateLink.inputValue());
    await dialog.getByRole('button', { name: 'Create public link' }).press('Enter');
    await expect(dialog.getByText(/Review the question and answer for anything sensitive/)).toBeVisible();
    expect(await (await request.get(endpoint)).json()).toMatchObject({ visibility: 'private' });
    await dialog.getByRole('button', { name: 'Publish to anyone with the link' }).press('Enter');
    const publicLink = dialog.getByRole('textbox', { name: 'Public answer link' });
    await expect(publicLink).toHaveValue(/\/s\/answer\/[A-Za-z0-9_-]{32}$/);
    const url = await publicLink.inputValue();
    await dialog.getByRole('button', { name: 'Copy public answer link' }).press('Enter');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);

    const viewer = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    try {
      const signedOut = await viewer.newPage();
      const response = await signedOut.goto(url);
      expect(response?.status()).toBe(200);
      expect(response?.headers()['cache-control']).toContain('no-store');
      expect(response?.headers()['referrer-policy']).toBe('no-referrer');
      expect(response?.headers()['x-robots-tag']).toContain('noindex');
      await expect(signedOut.getByRole('heading', { name: question, exact: true })).toBeVisible();
      await expect(signedOut.locator('article .prose-answer')).not.toBeEmpty();
      expect(await signedOut.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await expect(signedOut.locator('article')).not.toContainText(/Private sibling fixture question|Private fixture facts|Private fixture instructions|Unshared project title/);
      await expect(signedOut.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Shared AI answer');
      await expect(signedOut.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
      expect((await request.get(new URL('/s/answer/' + 'A'.repeat(32), url).toString())).status()).toBe(404);

      await expect(signedOut.getByRole('region', { name: 'Project visibility' })).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Add project context' }).press('Enter');
      await dialog.getByRole('button', { name: 'Show on this public link' }).press('Enter');
      await expect(dialog.getByRole('button', { name: 'Hide project context' })).toBeVisible();
      await expect(publicLink).toHaveValue(url);
      await signedOut.reload();
      const staticContext = signedOut.getByRole('region', { name: 'Project visibility' });
      await expect(staticContext.getByRole('link', { name: 'Unshared project title' })).toHaveAttribute('href', 'https://myguardforce.com/');
      await expect(staticContext.getByText('Unshared project title was not mentioned in this answer.')).toBeVisible();
      await expect(signedOut.locator('article')).not.toContainText(/Private fixture facts|Private fixture instructions|Private sibling fixture question/);

      const interactiveViewer = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
      try {
        const publicPage = await interactiveViewer.newPage();
        await publicPage.goto(url);
        const region = publicPage.getByRole('region', { name: 'Project visibility' });
        await region.getByRole('button', { name: 'Debug with AI' }).click();
        const debug = publicPage.getByRole('dialog', { name: 'Debug with AI' });
        const preview = debug.getByRole('textbox', { name: 'Prompt preview' });
        await expect(preview).toHaveValue(/The project is not mentioned/);
        expect(await preview.inputValue()).toContain(question);
        expect(await preview.inputValue()).toContain('Website: https://myguardforce.com/');
        await debug.getByRole('textbox', { name: 'Your instructions' }).fill('Compare where the shortlist draws its evidence.');
        await debug.getByRole('button', { name: 'Copy prompt' }).click();
        await expect.poll(() => publicPage.evaluate(() => navigator.clipboard.readText())).toContain('Compare where the shortlist draws its evidence.');
      } finally { await interactiveViewer.close(); }

      await dialog.getByRole('button', { name: 'Hide project context' }).press('Enter');
      await dialog.getByRole('button', { name: 'Hide from this link' }).press('Enter');
      await expect(dialog.getByRole('button', { name: 'Add project context' })).toBeVisible();
      await signedOut.reload();
      await expect(signedOut.getByRole('region', { name: 'Project visibility' })).toHaveCount(0);
      await expect(publicLink).toHaveValue(url);
      await dialog.getByRole('button', { name: 'Revoke public link' }).press('Enter');
      await expect(publicLink).toHaveValue(url);
      await dialog.getByRole('button', { name: 'Revoke for everyone' }).press('Enter');
      await expect(dialog.getByText('Off. No public link exists for this answer.')).toBeVisible();
      expect((await signedOut.reload())?.status()).toBe(404);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', { name: question, exact: true })).toBeVisible();
    } finally { await viewer.close(); }
  } finally {
    await request.put('/api/models', { data: { models: tracked.map((m: any) => ({ ...m, enabled: !!m.enabled })) } });
  }
});
