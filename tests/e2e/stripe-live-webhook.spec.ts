import { expect, test } from '@playwright/test';
import Stripe from 'stripe';

const path = '/api/billing/live/webhook';
const secret = 'whsec_playwright_fixture_only';
const event = { id: 'evt_webhookfixture', object: 'event', livemode: true, type: 'checkout.session.completed' };

test('live webhook requires a signature, rejects sandbox events and accepts idempotent live receipts', async ({ request }) => {
  const send = (data: object) => {
    const payload = JSON.stringify(data);
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
    return request.post(path, { data: payload, headers: { 'content-type': 'application/json', 'stripe-signature': signature } });
  };
  expect((await request.post(path, { data: event })).status()).toBe(400);
  expect((await send({ ...event, livemode: false })).status()).toBe(400);
  for (let i = 0; i < 2; i++) {
    const response = await send(event);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
    expect(await response.json()).toEqual({ received: true });
  }
  const tooLarge = 'x'.repeat(512 * 1024 + 1);
  expect((await request.post(path, { data: tooLarge, headers: { 'stripe-signature': 'fixture' } })).status()).toBe(413);
});
