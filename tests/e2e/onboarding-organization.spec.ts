import { expect, test } from '@playwright/test';

test('the hosted onboarding mutation does not honor localhost fallback or a foreign origin', async ({ request, baseURL }) => {
  const url = '/api/onboarding/organizations';
  const data = { name: 'Anonymous test', slug: 'anonymous-test' };
  // Next dev canonicalizes Request.url to localhost, while Playwright connects over 127.0.0.1.
  const canonical = new URL(baseURL!);
  canonical.hostname = 'localhost';
  const anonymous = await request.post(url, { data, headers: { origin: canonical.origin } });
  expect(anonymous.status()).toBe(403);
  expect(anonymous.headers()['cache-control']).toBe('no-store');
  expect(await anonymous.json()).toMatchObject({ error: expect.stringContaining('approved, verified') });

  const crossOrigin = await request.post(url, { data, headers: { origin: 'https://elsewhere.test' } });
  expect(crossOrigin.status()).toBe(403);
  expect(await crossOrigin.json()).toMatchObject({ error: expect.stringContaining('from the MentionMoth app') });
});
