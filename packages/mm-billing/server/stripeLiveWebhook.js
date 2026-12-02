const Stripe = require('stripe');
const { db } = require('./host');
const { liveAccount } = require('./stripeLiveOrgConfig');

// Only events from the dedicated MentionMoth account and this endpoint's secret.
// Every verified event gets a receipt. Event types we don't act on are still
// acknowledged with 2xx so Stripe never retries or disables the endpoint for them.

function signingSecret(env = process.env) {
  if (env.VERCEL && env.VERCEL_ENV !== 'production') return null;
  const secret = env.STRIPE_LIVE_WEBHOOK_SECRET;
  return typeof secret === 'string' && /^whsec_[A-Za-z0-9_]{8,}$/.test(secret) ? secret : null;
}

async function verifyLiveEvent(raw, signature, secret) {
  try {
    const event = await Stripe.webhooks.constructEventAsync(raw, signature, secret);
    if (event?.object !== 'event' || event.livemode !== true ||
        typeof event.id !== 'string' || !/^evt_[A-Za-z0-9]{1,128}$/.test(event.id) ||
        typeof event.type !== 'string' || !/^[a-z0-9_.]{1,100}$/.test(event.type) ||
        (event.account != null && event.account !== liveAccount) ||
        (event.context != null && event.context !== liveAccount)) return null;
    return event;
  } catch {
    return null;
  }
}

async function readSignedLiveEvent(raw, signature, secret) {
  const event = await verifyLiveEvent(raw, signature, secret);
  // Deliberately omit customer data, pricing, API keys, and payload.
  return event && { id: event.id, type: event.type };
}

async function recordLiveDelivery(receipt) {
  await db.prepare(`INSERT INTO stripe_live_webhook_receipts (event_id, event_type)
    VALUES (?, ?) ON CONFLICT (event_id) DO NOTHING`).run(receipt.id, receipt.type);
}

async function liveEventProcessed(id) {
  return !!(await db.prepare('SELECT processed_at FROM stripe_live_webhook_receipts WHERE event_id=?').get(id))?.processed_at;
}

async function markLiveEventProcessed(id) {
  await db.prepare('UPDATE stripe_live_webhook_receipts SET processed_at=now() WHERE event_id=? AND processed_at IS NULL').run(id);
}

module.exports = { signingSecret, verifyLiveEvent, readSignedLiveEvent, recordLiveDelivery, liveEventProcessed, markLiveEventProcessed };
