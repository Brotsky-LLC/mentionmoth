const Stripe = require('stripe');
const { randomUUID } = require('node:crypto');
const db = require('./db');
const { checkoutMarker, liveAccount, livePlans, livePlanPriceMatches, pilotSlug } = require('./stripeLiveOrgConfig');
const { verifiedLiveBillingMembership } = require('./stripeLiveOwnedScope');
const { currentSubscription, latestSubscription, markAttempt, reconcileLiveCheckoutSession, verifyLiveSession } = require('./stripeLiveSubscriptions');

const unavailable = (status, message) => Object.assign(new Error(message), { status });
// Stripe rejected the request itself with a 400 (bad parameters, a mismatched replay of the
// idempotency key, an expiry already too close). No session exists for that reservation, so
// it can be retired. A 409 (same key still in flight) or network error is retried instead.
const rejectedByStripe = (e) => e?.statusCode === 400;

function stripeProvider(cfg) {
  return new Stripe(cfg.key, { timeout: 8000, maxNetworkRetries: 1 });
}
function assertLiveCheckoutOrigin(request, cfg) {
  if (request.headers.get('origin') !== cfg.origin ||
      request.headers.get('sec-fetch-site') === 'cross-site' ||
      request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw unavailable(403, 'Start billing from the MentionMoth app.');
  }
}

const metadata = (a) => ({ mm_flow: checkoutMarker, mm_owned_org: a.organization_id, mm_attempt: a.id, mm_plan: a.plan });

function verifiedLiveCheckoutUrl(session, attempt) {
  if (!verifyLiveSession(session, attempt) || session.status !== 'open') {
    throw unavailable(502, 'Stripe did not return the expected live checkout.');
  }
  let url;
  try { url = new URL(session.url); } catch { throw unavailable(502, 'Stripe checkout URL is unavailable.'); }
  if (url.origin !== 'https://checkout.stripe.com' || !url.pathname.startsWith('/c/') || url.username || url.password) {
    throw unavailable(502, 'Stripe checkout URL is unavailable.');
  }
  return url.href;
}

async function startLiveOrganizationCheckout(args, retried = false) {
  const { session, slug, plan, cfg, stripe, paidAdmissionReady, now = Date.now } = args;
  if (paidAdmissionReady !== true || !cfg || slug !== pilotSlug) throw unavailable(503, 'Live subscriptions are not available yet.');
  const expected = Object.hasOwn(livePlans, plan) && livePlans[plan];
  if (!expected || expected.credits == null) throw unavailable(400, 'Choose a currently available paid plan.');
  if (!await verifiedLiveBillingMembership(session, slug, cfg, { write: true })) {
    throw unavailable(404, 'Organization billing was not found.');
  }
  // Zero write work before checking the exact account and its monthly product.
  const account = await stripe.accounts.retrieve();
  if (account?.id !== liveAccount) throw unavailable(503, 'The live Stripe account did not match.');
  if (!livePlanPriceMatches(plan, await stripe.prices.retrieve(expected.price, { expand: ['product'] }))) {
    throw unavailable(503, 'This Stripe price does not match the published plan.');
  }
  const { a, customer } = await db.tx(async () => {
    // Serializes Checkout with another plan selection or membership changes.
    const organization = await db.prepare('SELECT id FROM owned_organizations WHERE slug=? FOR NO KEY UPDATE').get(pilotSlug);
    const member = await verifiedLiveBillingMembership(session, slug, cfg, { lock: true, write: true });
    if (!organization || !member) throw unavailable(404, 'Organization billing was not found.');
    if (await currentSubscription(member.id)) throw unavailable(409, 'Manage the existing subscription before starting another checkout.');
    let pending = await db.prepare(`SELECT * FROM stripe_owned_live_checkout_attempts
      WHERE organization_id=? AND state IN ('reserved','open')`).get(member.id);
    if (!pending) {
      pending = { id: randomUUID(), organization_id: member.id, plan, price_id: expected.price, expires_at: Math.floor(now() / 1000) + 3600 };
      await db.prepare(`INSERT INTO stripe_owned_live_checkout_attempts (id,organization_id,plan,price_id,expires_at)
        VALUES (?,?,?,?,?)`).run(pending.id, pending.organization_id, pending.plan, pending.price_id, pending.expires_at);
    }
    // Reuse the organization's Stripe customer when it subscribes again after canceling.
    return { a: pending, customer: (await latestSubscription(member.id))?.stripe_customer_id ?? null };
  });
  const again = async (message) => {
    if (retried) throw unavailable(409, message);
    return startLiveOrganizationCheckout(args, true);
  };

  // Stripe calls run without database locks held.
  let checkout;
  if (a.checkout_id) {
    checkout = await stripe.checkout.sessions.retrieve(a.checkout_id);
  } else {
    const returnUrl = cfg.origin + '/app?org=' + encodeURIComponent(pilotSlug) + '#/plans';
    try {
      // Never supply a saved payment method or invoke billing ourselves. Payment methods
      // come from the Dashboard settings (dynamic payment methods), not a hardcoded list.
      checkout = await stripe.checkout.sessions.create({
        mode: 'subscription', line_items: [{ price: a.price_id, quantity: 1 }], expires_at: a.expires_at,
        client_reference_id: a.organization_id, metadata: metadata(a), ...(customer && { customer }),
        subscription_data: { metadata: metadata(a) }, success_url: returnUrl, cancel_url: returnUrl,
      }, { idempotencyKey: 'mm-owned-live-' + a.id });
    } catch (e) {
      if (!rejectedByStripe(e)) throw e;
      await markAttempt(a, 'expired');
      return again('Checkout could not be started. Try again.');
    }
  }
  if (!verifyLiveSession(checkout, a)) throw unavailable(502, 'Stripe did not return the expected live checkout.');
  // A different plan (or a price that changed since the reservation) replaces the open session.
  if (checkout.status === 'open' && (a.plan !== plan || a.price_id !== expected.price)) {
    checkout = await stripe.checkout.sessions.expire(checkout.id);
  }
  if (checkout.status !== 'open') {
    const state = await reconcileLiveCheckoutSession(stripe, checkout.id, checkout);
    if (state === 'complete') throw unavailable(409, 'Your subscription is being activated. Refresh in a moment.');
    return again('Your previous checkout expired. Start again.');
  }
  const url = verifiedLiveCheckoutUrl(checkout, a);
  const result = await db.prepare(`UPDATE stripe_owned_live_checkout_attempts SET checkout_id=?, state='open'
    WHERE id=? AND organization_id=? AND state IN ('reserved','open')
    AND (checkout_id IS NULL OR checkout_id=?)`).run(checkout.id, a.id, a.organization_id, checkout.id);
  if (result.changes !== 1) throw unavailable(409, 'The pending checkout could not be reconciled.');
  if (!await verifiedLiveBillingMembership(session, slug, cfg, { write: true })) throw unavailable(404, 'Organization billing was not found.');
  return { url };
}

module.exports = { checkoutMarker, stripeProvider, assertLiveCheckoutOrigin, verifiedLiveCheckoutUrl, startLiveOrganizationCheckout };
