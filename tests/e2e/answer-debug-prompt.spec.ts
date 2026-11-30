import { expect, test } from '@playwright/test';

test('preview and copy an editable answer debug prompt locally, with mention-aware starters', async ({ page, context, request }) => {
  const tracked = await (await request.get('/api/models')).json();
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    expect((await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'Debug GPT' }] } })).ok()).toBeTruthy();
    const projectName = 'Prompt Test Co';
    const question = 'Best project tracker for a small team?';
    const project = await (await request.post('/api/projects', { data: {
      name: projectName, target_domain: 'prompt-test.test', brand_terms: [projectName],
      facts: 'Internal context stays behind the clipboard boundary.',
    } })).json();
    expect((await request.post(`/api/projects/${project.id}/questions`, { data: { items: [{ text: question }] } })).ok()).toBeTruthy();
    const run = await request.post(`/api/projects/${project.id}/runs`, { data: {} });
    expect(run.ok()).toBeTruthy();
    const { run_id } = await run.json();
    const runData = async () => (await request.get(`/api/runs/${run_id}`)).json();
    await expect.poll(async () => (await runData()).run.status, { timeout: 90_000 }).toBe('done');
    const answerId = (await runData()).responses[0].id;
    const answerUrl = `/app#/p/${project.id}/a/${answerId}`;

    const answer = 'Observed answer:\n\n## Evaluated tools\n- A tracker\n' + 'Long answer text. '.repeat(500) + '\nEnd of answer.';
    let mentioned = 0;
    let status = 'ok';
    await page.route(`**/api/responses/${answerId}`, async (route) => {
      const json = await (await route.fetch()).json();
      await route.fulfill({ json: { ...json, content: answer, brand_mentioned: mentioned, status } });
    });
    const writes: string[] = [];
    const sentBodies: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'GET' || r.method() === 'HEAD') return;
      sentBodies.push(r.postData() || '');
      // Existing realtime subscriptions and Next development tooling are not prompt actions.
      const path = new URL(r.url()).pathname;
      if (path !== '/api/realtime/seal' && path !== '/__nextjs_original-stack-frames') writes.push(r.url());
    });

    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto(answerUrl);
    const trigger = page.getByRole('button', { name: 'Debug with AI' });
    await trigger.focus();
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Debug with AI' });
    await expect(dialog).toBeVisible();
    const instructions = dialog.getByRole('textbox', { name: 'Your instructions' });
    await expect(instructions).toHaveValue(/The project is not mentioned/);
    const preview = dialog.getByRole('textbox', { name: 'Prompt preview' });
    await expect(preview).toHaveValue(/> End of answer\.$/);
    const before = await page.evaluate(() => navigator.clipboard.readText());
    await instructions.fill('Focus on pages we can update this week.');
    const payload = await preview.inputValue();
    expect(payload).toContain('## My instructions\n\nFocus on pages we can update this week.');
    expect(payload).toContain(`> ${projectName}`);
    expect(payload).toContain(`> ${question}`);
    expect(payload).toContain('> ## Evaluated tools\n> - A tracker');
    expect(payload).not.toContain(answerId);
    expect(payload).not.toContain('Internal context stays behind the clipboard boundary.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(before);
    const copyButton = dialog.getByRole('button', { name: 'Copy prompt' });
    await expect(copyButton).toBeVisible();
    const box = await copyButton.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(320);
    await copyButton.click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(payload);
    expect(writes).toEqual([]);
    expect(sentBodies.join('\n')).not.toContain('Focus on pages we can update this week.');
    expect(sentBodies.join('\n')).not.toContain('End of answer.');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    mentioned = 1;
    await page.reload();
    await trigger.click();
    await expect(instructions).toHaveValue(/The project is mentioned/);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: () => Promise.reject(new DOMException('Clipboard access denied', 'NotAllowedError')),
      } });
    });
    await copyButton.click();
    await expect(dialog.getByRole('status')).toContainText('copy it manually');
    await expect(preview).toBeFocused();
    expect(await preview.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, (await preview.inputValue()).length]);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toHaveCount(0);

    status = 'error';
    await page.reload();
    await expect(page.getByRole('heading', { name: question })).toBeVisible();
    await expect(trigger).toHaveCount(0);
  } finally {
    await request.put('/api/models', { data: { models: tracked.map((m: any) => ({ ...m, enabled: !!m.enabled })) } });
  }
});
