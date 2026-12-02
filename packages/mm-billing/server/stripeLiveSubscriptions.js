// Live subscription state for app-owned organizations, always rebuilt from objects
// retrieved from the canonical Stripe account (never from webhook payloads).
// Stripe calls happen before any transaction; transactions only validate and write.
const { db } = require('./host');
const { checkoutMarker, liveAccount, livePlans, livePlanForPrice, pilotSlug, validOrgId } = require('./stripeLiveOrgConfig');
const { recordPaidInvoiceGrant } = require('./stripeLiveInvoiceGrant');
const { verifiedLiveBillingMembership } = require('./stripeLiveOwnedScope');

const failure = (status, message) => Object.assign(new Error(message), { status });
const ref = (id, prefix) => typeof id === 'string' && id.startsWith(prefix) && /^[A-Za-z0-9_]+$/.test(id);
const idOf = (v) => typeof v === 'string' ? v : v?.id;
const terminal = ['canceled', 'incomplete_expired'];
const entitled = new Set(['active', 'trialing', 'past_due']); // past_due keeps access while Stripe retries payment
const stripeActor = 'stripe:live-subscription';
const sandboxActor = 'stripe:sandbox-subscription'; // Brotsky's test lane, which exercises the same plan changes
const planRank = { free: 0, starter: 1, team: 2, agency: 3 };
const ours = (m) => m?.mm_flow === checkoutMarker && validOrgId(m.mm_owned_org) && validOrgId(m.mm_attempt);

// Identity checks shared by checkout, status reconciliation and webhooks.
function verifyLiveSession(session, attempt) {
  const m = session?.metadata;
  return session?.livemode === true && session.mode === 'subscription' && ref(session.id, 'cs_live_') &&
    session.client_reference_id === attempt.organization_id && (!attempt.checkout_id || attempt.checkout_id === session.id) &&
    m?.mm_flow === checkoutMarker && m.mm_owned_org === attempt.organization_id && m.mm_attempt === attempt.id && m.mm_plan === attempt.plan;
}

const currentSubscription = (orgId) => db.prepare(`SELECT * FROM stripe_owned_live_subscriptions
  WHERE organization_id=? AND status NOT IN ('canceled','incomplete_expired')`).get(orgId);
const latestSubscription = (orgId) => db.prepare(`SELECT * FROM stripe_owned_live_subscriptions
  WHERE organization_id=? ORDER BY (status NOT IN ('canceled','incomplete_expired')) DESC, updated_at DESC LIMIT 1`).get(orgId);

async function markAttempt(attempt, state, checkoutId = null) {
  await db.prepare(`UPDATE stripe_owned_live_checkout_attempts SET state=?, checkout_id=COALESCE(checkout_id, ?)
    WHERE id=? AND organization_id=? AND state IN ('reserved','open') AND (checkout_id IS NULL OR checkout_id=COALESCE(?, checkout_id))`)
    .run(state, checkoutId, attempt.id, attempt.organization_id, checkoutId);
}

// Paid plans raise project capacity. Cancellation only lowers a plan Stripe itself set, so a
// plan an admin assigned by hand (for an agreement outside Stripe) is never taken away.
async function applyEntitlement(orgId, status, plan, actor = stripeActor) {
  const org = await db.prepare('SELECT project_plan FROM owned_organizations WHERE id=? FOR NO KEY UPDATE').get(orgId);
  if (!org) return;
  const last = await db.prepare(`SELECT actor_auth_user_id FROM owned_organization_project_plan_changes
    WHERE organization_id=? ORDER BY id DESC LIMIT 1`).get(orgId);
  const stripeSet = last?.actor_auth_user_id === actor;
  let next = org.project_plan;
  if (entitled.has(status)) {
    if (stripeSet || org.project_plan === 'free' || planRank[plan] > planRank[org.project_plan]) next = plan;
  } else if (stripeSet) {
    next = 'free';
  }
  if (next === org.project_plan) return;
  await db.prepare('UPDATE owned_organizations SET project_plan=? WHERE id=?').run(next, orgId);
  await db.prepare(`INSERT INTO owned_organization_project_plan_changes (organization_id,actor_auth_user_id,prior_plan,new_plan)
    VALUES (?,?,?,?)`).run(orgId, actor, org.project_plan, next);
}

// Records the subscription's latest Stripe state and the organization's plan.
// Returns false for subscriptions this app did not create.
async function applyLiveSubscription(sub) {
  const m = sub?.metadata;
  if (sub?.livemode !== true || !ours(m)) return false;
  const orgId = m.mm_owned_org;
  const item = sub.items?.data?.[0];
  const plan = livePlanForPrice(idOf(item?.price));
  const customer = idOf(sub.customer);
  if (!ref(sub.id, 'sub_') || !ref(customer, 'cus_') || typeof sub.status !== 'string' || sub.items?.has_more !== false ||
      sub.items.data.length !== 1 || item.quantity !== 1 || !plan) {
    throw failure(409, 'The live subscription does not match a MentionMoth plan.');
  }
  return db.tx(async () => {
    const org = await db.prepare('SELECT id FROM owned_organizations WHERE id=? FOR NO KEY UPDATE').get(orgId);
    const attempt = await db.prepare('SELECT * FROM stripe_owned_live_checkout_attempts WHERE id=? AND organization_id=?').get(m.mm_attempt, orgId);
    if (!org || !attempt) throw failure(409, 'The live subscription does not match a MentionMoth checkout.');
    const known = await db.prepare('SELECT * FROM stripe_owned_live_subscriptions WHERE stripe_subscription_id=?').get(sub.id);
    if (known && (known.organization_id !== orgId || known.stripe_customer_id !== customer)) {
      throw failure(409, 'The live subscription is bound to a different organization or customer.');
    }
    const live = !terminal.includes(sub.status);
    const current = await currentSubscription(orgId);
    if (live && current && current.stripe_subscription_id !== sub.id) {
      throw failure(409, 'This organization already has a different current live subscription.');
    }
    await db.prepare(`INSERT INTO stripe_owned_live_subscriptions
      (organization_id,attempt_id,stripe_subscription_id,stripe_customer_id,plan,status,cancel_at_period_end) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT (stripe_subscription_id) DO UPDATE SET plan=excluded.plan, status=excluded.status,
        cancel_at_period_end=excluded.cancel_at_period_end, updated_at=now()`)
      .run(orgId, attempt.id, sub.id, customer, plan, sub.status, sub.cancel_at_period_end === true);
    if (sub.status !== 'incomplete') await markAttempt(attempt, sub.status === 'incomplete_expired' ? 'expired' : 'complete');
    // A canceled old subscription must not downgrade an org that has since subscribed again.
    if (live || !current || current.stripe_subscription_id === sub.id) await applyEntitlement(orgId, sub.status, plan);
    return true;
  });
}

async function syncLiveSubscription(stripe, subscriptionId) {
  if (!ref(subscriptionId, 'sub_')) return false;
  return applyLiveSubscription(await stripe.subscriptions.retrieve(subscriptionId));
}

// Brings one Checkout session's attempt (and any resulting subscription) up to date.
async function reconcileLiveCheckoutSession(stripe, sessionId, session = null) {
  if (!ref(sessionId, 'cs_live_')) return null;
  const s = session || await stripe.checkout.sessions.retrieve(sessionId);
  if (s?.id !== sessionId || !ours(s.metadata)) return null;
  const attempt = await db.prepare('SELECT * FROM stripe_owned_live_checkout_attempts WHERE id=? AND organization_id=?')
    .get(s.metadata.mm_attempt, s.metadata.mm_owned_org);
  if (!attempt || !verifyLiveSession(s, attempt)) throw failure(409, 'The live Checkout session does not match its attempt.');
  if (s.status === 'expired') await markAttempt(attempt, 'expired', s.id);
  if (s.status === 'complete') {
    await markAttempt(attempt, 'open', s.id); // binds the session before the subscription marks it complete
    if (!await syncLiveSubscription(stripe, idOf(s.subscription))) throw failure(409, 'Completed Checkout has no matching subscription.');
  }
  return s.status;
}

async function grantPaidInvoice(stripe, invoiceId) {
  if (!ref(invoiceId, 'in_')) return false;
  const invoice = await stripe.invoices.retrieve(invoiceId);
  const subscriptionId = idOf(invoice?.parent?.subscription_details?.subscription ?? invoice?.subscription);
  if (!ref(subscriptionId, 'sub_')) return false;
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  if (!await applyLiveSubscription(subscription)) return false;
  const orgId = subscription.metadata.mm_owned_org;
  const attempt = await db.prepare('SELECT * FROM stripe_owned_live_checkout_attempts WHERE id=? AND organization_id=?')
    .get(subscription.metadata.mm_attempt, orgId);
  return recordPaidInvoiceGrant({ accountId: liveAccount, invoice, subscription, attempt, orgId });
}

const checkoutEvents = new Set(['checkout.session.completed', 'checkout.session.expired',
  'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed']);
const subscriptionEvents = new Set(['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'customer.subscription.paused', 'customer.subscription.resumed']);
const handledLiveEvents = new Set([...checkoutEvents, ...subscriptionEvents, 'invoice.paid', 'invoice.payment_failed']);

// Verified events only. Anything this app didn't create is acknowledged and ignored.
async function handleLiveEvent(stripe, event) {
  const obj = event?.data?.object;
  if (checkoutEvents.has(event.type)) return reconcileLiveCheckoutSession(stripe, obj?.id);
  if (subscriptionEvents.has(event.type)) return syncLiveSubscription(stripe, obj?.id);
  if (event.type === 'invoice.paid') return grantPaidInvoice(stripe, obj?.id);
  if (event.type === 'invoice.payment_failed') {
    return syncLiveSubscription(stripe, idOf(obj?.parent?.subscription_details?.subscription ?? obj?.subscription));
  }
  return null;
}

// Status for the Plans page. Reconciles a pending Checkout on read so a returning customer
// sees the result even if the webhook is late or missing.
async function liveBillingStatus({ session, slug, cfg, stripe }) {
  const member = await verifiedLiveBillingMembership(session, slug, cfg);
  if (!member) return null;
  const pending = await db.prepare(`SELECT * FROM stripe_owned_live_checkout_attempts
    WHERE organization_id=? AND state IN ('reserved','open')`).get(member.id);
  if (pending?.checkout_id && stripe) {
    try { await reconcileLiveCheckoutSession(stripe, pending.checkout_id); } catch { /* status still renders from stored state */ }
  }
  const sub = await latestSubscription(member.id);
  const stillPending = await db.prepare(`SELECT plan FROM stripe_owned_live_checkout_attempts
    WHERE organization_id=? AND state IN ('reserved','open')`).get(member.id);
  return {
    canManage: member.role === 'owner',
    canPortal: !!(member.role === 'owner' && sub),
    checkoutPending: !!stillPending, pendingPlan: stillPending?.plan ?? null,
    subscription: sub ? { plan: sub.plan, status: sub.status, cancelAtPeriodEnd: sub.cancel_at_period_end } : null,
  };
}

// The portal may offer cancellation, payment method and billing detail updates, and switching
// between the subscribable MentionMoth prices. Plan changes come back as customer.subscription.updated.
function portalConfigurationAllowed(p) {
  const allowed = new Set(Object.values(livePlans).filter((t) => t.credits != null).map((t) => t.price));
  const update = p?.features?.subscription_update;
  return typeof p?.id === 'string' && p.id.startsWith('bpc_') && p.livemode === true && p.active === true &&
    (!update?.enabled || (Array.isArray(update.products) && update.products.length > 0 &&
      update.products.every((x) => Array.isArray(x.prices) && x.prices.length > 0 && x.prices.every((price) => allowed.has(price)))));
}

// Portal session that lands on Stripe's confirmation page for switching to `plan`.
// Stripe shows the prorated price and the customer confirms there.
function planSwitchFlow({ subscription, itemId, price, returnUrl }) {
  return { type: 'subscription_update_confirm',
    subscription_update_confirm: { subscription, items: [{ id: itemId, price, quantity: 1 }] },
    after_completion: { type: 'redirect', redirect: { return_url: returnUrl } } };
}

// The live account's default portal configuration, so no configuration ID has to be deployed.
async function defaultPortalConfiguration(stripe) {
  const list = await stripe.billingPortal.configurations.list({ is_default: true, active: true, limit: 1 });
  const p = list?.data?.[0];
  return p?.is_default === true ? p : null;
}

async function openLivePortal({ session, slug, cfg, stripe, plan = null }) {
  if (!cfg || slug !== pilotSlug) throw failure(404, 'The billing portal is not configured.');
  const member = await verifiedLiveBillingMembership(session, slug, cfg, { write: true });
  if (!member) throw failure(404, 'Organization billing was not found.');
  const sub = await latestSubscription(member.id);
  if (!sub) throw failure(409, 'There is no subscription to manage yet.');
  const configuration = await defaultPortalConfiguration(stripe);
  if (!portalConfigurationAllowed(configuration)) {
    throw failure(503, 'The billing portal only allows changes between MentionMoth plans.');
  }
  const returnUrl = cfg.origin + '/app?org=' + encodeURIComponent(pilotSlug) + '#/plans';
  let flow;
  if (plan != null) {
    const target = Object.hasOwn(livePlans, plan) && livePlans[plan].credits != null ? livePlans[plan] : null;
    if (!target || terminal.includes(sub.status)) throw failure(400, 'Choose a plan you can switch to.');
    const current = await stripe.subscriptions.retrieve(sub.stripe_subscription_id);
    const item = current?.items?.data?.[0];
    if (current?.id !== sub.stripe_subscription_id || current.livemode !== true || idOf(current.customer) !== sub.stripe_customer_id ||
        current.items?.data?.length !== 1 || !ref(item?.id, 'si_')) throw failure(409, 'The subscription could not be verified.');
    if (idOf(item.price) === target.price) throw failure(409, 'You are already on that plan.');
    flow = planSwitchFlow({ subscription: current.id, itemId: item.id, price: target.price, returnUrl });
  }
  const portal = await stripe.billingPortal.sessions.create({ customer: sub.stripe_customer_id, configuration: configuration.id,
    return_url: returnUrl, ...(flow && { flow_data: flow }) });
  let url;
  try { url = new URL(portal?.url); } catch { throw failure(502, 'Stripe did not return a billing portal.'); }
  if (portal.livemode !== true || portal.customer !== sub.stripe_customer_id || url.origin !== 'https://billing.stripe.com' ||
      !url.pathname.startsWith('/p/session/') || url.username || url.password) throw failure(502, 'Stripe did not return a billing portal.');
  return { url: url.href };
}

module.exports = {
  stripeActor, sandboxActor, planSwitchFlow, verifyLiveSession, currentSubscription, latestSubscription, markAttempt, applyEntitlement,
  applyLiveSubscription, syncLiveSubscription, reconcileLiveCheckoutSession, grantPaidInvoice,
  handledLiveEvents, handleLiveEvent, liveBillingStatus, portalConfigurationAllowed, openLivePortal,
};
