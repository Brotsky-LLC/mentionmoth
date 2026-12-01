const Stripe = require('stripe');
const { randomUUID } = require('node:crypto');
const db = require('./db');
const { liveAccount, livePlans, livePlanPriceMatches, pilotSlug } = require('./stripeLiveOrgConfig');
const { verifiedLiveBillingMembership } = require('./stripeLiveOwnedScope');

const unavailable = (status, message) => Object.assign(new Error(message), { status });
const ref = (id, prefix) => typeof id === 'string' && id.startsWith(prefix) && /^[A-Za-z0-9_]+$/.test(id);
const checkoutMarker = 'mentionmoth-owned-live-v1';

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
  const expected = metadata(attempt);
  if (session?.livemode !== true || session.mode !== 'subscription' || session.status !== 'open' ||
      session.client_reference_id !== attempt.organization_id || !ref(session.id, 'cs_live_') ||
      (attempt.checkout_id && session.id !== attempt.checkout_id) ||
      Object.entries(expected).some(([key, v]) => session.metadata?.[key] !== v)) {
    throw unavailable(502, 'Stripe did not return the expected live checkout.');
  }
  let url;
  try { url = new URL(session.url); } catch { throw unavailable(502, 'Stripe checkout URL is unavailable.'); }
  if (url.origin !== 'https://checkout.stripe.com' || !url.pathname.startsWith('/c/') || url.username || url.password) {
    throw unavailable(502, 'Stripe checkout URL is unavailable.');
  }
  return url.href;
}

async function startLiveOrganizationCheckout({ session, slug, plan, cfg, stripe, paidAdmissionReady, now = Date.now }) {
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
  return db.tx(async () => {
    // Serializes Checkout with another plan selection or membership changes.
    const organization = await db.prepare('SELECT id FROM owned_organizations WHERE id=? FOR NO KEY UPDATE').get(cfg.orgId);
    const member = await verifiedLiveBillingMembership(session, slug, cfg, { lock: true, write: true });
    if (!organization || !member) throw unavailable(404, 'Organization billing was not found.');
    const active = await db.prepare('SELECT stripe_subscription_id FROM stripe_owned_live_subscriptions WHERE organization_id=?').get(member.id);
    if (active) throw unavailable(409, 'Manage the existing subscription before starting another checkout.');
    let a = await db.prepare(`SELECT * FROM stripe_owned_live_checkout_attempts
      WHERE organization_id=? AND state IN ('reserved','open')`).get(member.id);
    if (a && a.plan !== plan) throw unavailable(409, 'Finish or cancel the existing checkout before choosing another plan.');
    if (!a) {
      a = { id: randomUUID(), organization_id: member.id, plan, price_id: expected.price, expires_at: Math.floor(now() / 1000) + 3600 };
      await db.prepare(`INSERT INTO stripe_owned_live_checkout_attempts (id,organization_id,plan,price_id,expires_at)
        VALUES (?,?,?,?,?)`).run(a.id, a.organization_id, a.plan, a.price_id, a.expires_at);
    }
    return a;
  }).then(async (a) => {
    if (a.price_id !== expected.price) throw unavailable(409, 'The reserved checkout has a different price.');
    if (a.checkout_id) {
      const verified = await stripe.checkout.sessions.retrieve(a.checkout_id);
      if (!await verifiedLiveBillingMembership(session, slug, cfg, { write: true })) throw unavailable(404, 'Organization billing was not found.');
      return { url: verifiedLiveCheckoutUrl(verified, a) };
    }
    if (a.expires_at < Math.floor(now() / 1000) + 1810) throw unavailable(409, 'The pending checkout needs reconciliation.');
    const returnUrl = cfg.origin + '/app?org=' + encodeURIComponent(pilotSlug) + '#/plans';
    // Never supply a saved payment method or invoke billing ourselves.
    const checkout = await stripe.checkout.sessions.create({
      mode: 'subscription', payment_method_types: ['card'],
      line_items: [{ price: a.price_id, quantity: 1 }], expires_at: a.expires_at,
      client_reference_id: a.organization_id, metadata: metadata(a),
      subscription_data: { metadata: metadata(a) }, success_url: returnUrl, cancel_url: returnUrl,
    }, { idempotencyKey: 'mm-owned-live-' + a.id });
    const url = verifiedLiveCheckoutUrl(checkout, a);
    const result = await db.prepare(`UPDATE stripe_owned_live_checkout_attempts SET checkout_id=?, state='open'
      WHERE id=? AND organization_id=? AND state IN ('reserved','open')
      AND (checkout_id IS NULL OR checkout_id=?)`).run(checkout.id, a.id, a.organization_id, checkout.id);
    if (result.changes !== 1) throw unavailable(409, 'The pending checkout could not be reconciled.');
    if (!await verifiedLiveBillingMembership(session, slug, cfg, { write: true })) throw unavailable(404, 'Organization billing was not found.');
    return { url };
  });
}

module.exports = { checkoutMarker, stripeProvider, assertLiveCheckoutOrigin, verifiedLiveCheckoutUrl, startLiveOrganizationCheckout };
