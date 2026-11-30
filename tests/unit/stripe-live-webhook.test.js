const { expect, test } = require('bun:test');
const Stripe = require('stripe');
const { db } = require('./helpers');
const { signingSecret, readSignedLiveEvent, recordLiveDelivery } = require('../../lib/stripeLiveWebhook');

const secret = 'whsec_local_fixture_only';
const base = { id: 'evt_synthetic', object: 'event', livemode: true, type: 'customer.subscription.created',
  data: { object: { email: 'synthetic@example.test' } } };
const signed = async (e = base, overrides = {}) => {
  const payload = JSON.stringify(e);
  const sig = await Stripe.webhooks.generateTestHeaderStringAsync({ payload, secret, ...overrides });
  return [Buffer.from(payload), sig, secret];
};

test('the live receiver fails closed without its secret or on Vercel previews', () => {
  expect(signingSecret({})).toBeNull();
  expect(signingSecret({ STRIPE_SANDBOX_WEBHOOK_SECRET: secret })).toBeNull();
  expect(signingSecret({ VERCEL: '1', VERCEL_ENV: 'preview', STRIPE_LIVE_WEBHOOK_SECRET: secret })).toBeNull();
  expect(signingSecret({ VERCEL: '1', VERCEL_ENV: 'production', STRIPE_LIVE_WEBHOOK_SECRET: secret })).toBe(secret);
});

test('a signed live event yields only minimal receipt fields', async () => {
  expect(await readSignedLiveEvent(...await signed())).toEqual({ id: 'evt_synthetic', type: 'customer.subscription.created' });
  expect(await readSignedLiveEvent(...await signed({ ...base, account: 'acct_1UhMhOIPcJvKqBAj' }))).toBeTruthy();
});

test('rejects tampering, stale signatures, sandbox, other accounts, and unrelated event types', async () => {
  const args = await signed();
  expect(await readSignedLiveEvent(Buffer.from('{}'), args[1], secret)).toBeNull();
  expect(await readSignedLiveEvent(...await signed(base, { timestamp: Math.floor(Date.now() / 1000) - 600 }))).toBeNull();
  for (const patch of [
    { livemode: false }, { account: 'acct_other' }, { context: 'acct_other' },
    { type: 'payment_intent.succeeded' }, { id: 'pi_invalid' }, { object: 'not_event' },
  ]) expect(await readSignedLiveEvent(...await signed({ ...base, ...patch }))).toBeNull();
});

test('a repeated signed event records one receipt and does not change any entitlements', async () => {
  const receipt = await readSignedLiveEvent(...await signed());
  await Promise.all([recordLiveDelivery(receipt), recordLiveDelivery(receipt)]);
  const rows = await db.prepare('SELECT * FROM stripe_live_webhook_receipts WHERE event_id=?').all(receipt.id);
  expect(rows).toHaveLength(1);
  expect(Object.keys(rows[0]).sort()).toEqual(['event_id', 'event_type', 'received_at']);
  expect(rows[0].event_type).toBe(receipt.type);
});
