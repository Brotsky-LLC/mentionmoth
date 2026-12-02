import { expect, test, type Page, type APIRequestContext } from '@playwright/test';
import { build } from './fixtureBuild';

// Local Playwright has no Clerk session that is signed in but unapproved, so mount the real button
// on a fixture page and stub its endpoint; the real endpoint is checked separately below.
async function mount(page: Page, request: APIRequestContext, responses: { status: number; json: object }[]) {
  const { outputFiles } = await build({ entryPoints: ['tests/e2e/fixtures/request-approval.tsx'],
    bundle: true, minify: true, write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  });
  const stylesheet = (await (await request.get('/app')).text()).match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  await page.route(url => url.pathname === '/fixture/request-approval', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: '<!doctype html>' + stylesheet.join('') + '<div id="fixture"></div><script>' + outputFiles[0]!.text.replaceAll('</script', '<\\/script') + '</script>' }));
  let calls = 0;
  await page.route(url => url.pathname === '/api/access-request', route => {
    expect(route.request().method()).toBe('POST');
    return route.fulfill(responses[Math.min(calls++, responses.length - 1)]);
  });
  await page.goto('/fixture/request-approval');
  return () => calls;
}

test('re-sending the approval request confirms it, and a second try within the cooldown says why', async ({ page, request }) => {
  const calls = await mount(page, request, [
    { status: 200, json: { sent: true } },
    { status: 429, json: { error: 'You asked less than 10 minutes ago. Try again shortly.' } },
  ]);
  const button = page.getByRole('button', { name: 'Re-send approval request' });
  await button.click();
  await expect(page.getByRole('status')).toHaveText('Request sent. A MentionMoth admin will get an email.');
  await button.click();
  await expect(page.getByRole('alert')).toHaveText('You asked less than 10 minutes ago. Try again shortly.');
  expect(calls()).toBe(2);
});

test('the real approval request endpoint refuses cross-origin calls', async ({ request }) => {
  const foreign = await request.post('/api/access-request', { headers: { origin: 'https://not-this-app.example' }, data: {} });
  expect(foreign.status()).toBe(403);
  expect(foreign.headers()['cache-control']).toBe('no-store');
  expect(await foreign.text()).not.toContain('sent');
});
