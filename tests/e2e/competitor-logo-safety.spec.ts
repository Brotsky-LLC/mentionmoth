import { expect, test } from '@playwright/test';

test('the real logo discovery route rejects unconfirmed or cross-origin charges', async ({ request }, info) => {
  const path = '/api/projects/prj_missing/competitor-logos/cmp_missing';
  const origin = new URL(info.project.use.baseURL!).origin;
  const denied = await request.post(path, { headers: { origin: 'https://other-site.dev' }, data: { confirmed: true } });
  expect(denied.status()).toBe(403);
  expect((await denied.json()).error).toMatch(/MentionMoth page/);
  const unconfirmed = await request.post(path, { headers: { origin }, data: { confirmed: false } });
  expect(unconfirmed.status()).toBe(400);
  expect((await unconfirmed.json()).error).toMatch(/Confirm the OpenRouter charge/);
  const unsupported = await request.post(path, { headers: { origin, 'content-type': 'text/plain' }, data: '{}' });
  expect(unsupported.status()).toBe(415);
});
