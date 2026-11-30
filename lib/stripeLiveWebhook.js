const Stripe = require('stripe');
const db = require('./db');

// Only events from the dedicated MentionMoth account and this endpoint's secret.
// This is a receipt sink while live checkout and entitlements remain disabled.
const liveAccount = 'acct_1UhMhOIPcJvKqBAj';
const eventTypes = new Set([
  'checkout.session.completed',
  'checkout.session.expired',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
]);

function signingSecret(env = process.env) {
  if (env.VERCEL && env.VERCEL_ENV !== 'production') return null;
  const secret = env.STRIPE_LIVE_WEBHOOK_SECRET;
  return typeof secret === 'string' && /^whsec_[A-Za-z0-9_]{8,}$/.test(secret) ? secret : null;
}

async function readSignedLiveEvent(raw, signature, secret) {
  try {
    const event = await Stripe.webhooks.constructEventAsync(raw, signature, secret);
    if (event?.object !== 'event' || event.livemode !== true ||
        typeof event.id !== 'string' || !/^evt_[A-Za-z0-9]{1,128}$/.test(event.id) ||
        !eventTypes.has(event.type) ||
        (event.account != null && event.account !== liveAccount) ||
        (event.context != null && event.context !== liveAccount)) return null;
    // Deliberately omit customer data, pricing, API keys, and payload.
    return { id: event.id, type: event.type };
  } catch {
    return null;
  }
}

async function recordLiveDelivery(receipt) {
  await db.prepare(`INSERT INTO stripe_live_webhook_receipts (event_id, event_type)
    VALUES (?, ?) ON CONFLICT (event_id) DO NOTHING`).run(receipt.id, receipt.type);
}

module.exports = { signingSecret, readSignedLiveEvent, recordLiveDelivery };
