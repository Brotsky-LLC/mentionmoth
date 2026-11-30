import { expect, test } from '@playwright/test';

test('hosted app ignores the staged shared OpenRouter key', async ({ request }) => {
  test.skip(process.env.VERCEL_ENV !== 'production', 'Run with VERCEL_ENV=production on the isolated fixture server.');
  const status = await request.get('/api/status');
  expect(status.ok()).toBeTruthy();
  expect(await status.json()).toMatchObject({ key_configured: false, key_source: null, key_hint: null, key: null });

  const catalog = await request.get('/api/catalog');
  expect(catalog.status()).toBe(503);
  expect(await catalog.json()).toMatchObject({ error: 'The shared OpenRouter key is disabled until subscription credit enforcement is ready.' });
});
