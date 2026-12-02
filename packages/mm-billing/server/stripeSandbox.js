const Stripe = require('stripe');
const { isStripeCheckoutUrl } = require('./stripeCheckoutUrl');
const { randomUUID } = require('node:crypto');
const { db } = require('./host');
const { freeQuota: free } = require('./host');
const { subscriptionPrices, ownedSandboxSubscriptionPrices } = require('./stripePriceCatalog');
const { applyEntitlement, planSwitchFlow, sandboxActor } = require('./stripeLiveSubscriptions');

// Simulated allowances match the published plans (./plans.js).
const plans = {
  starter: { cents: 3900, credits: 400, projects: 3 },
  team: { cents: 9900, credits: 1000, projects: 10 },
};
const ownedPlans = {
  ...plans,
  agency: { cents: 24900, credits: null, projects: null },
};
const ownedSlugs = ['brotsky', 'brotsky-llc'];
const ownedOrgKey = (uuid) => 'owned_' + uuid;
const userIdPattern = /^user_[A-Za-z0-9_]{1,120}$/;
const terminal = new Set(['canceled', 'incomplete_expired']);
const subscribableStatus = new Set(['active', 'past_due', 'unpaid', 'incomplete', 'trialing', 'paused', ...terminal]);
class SandboxBillingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => new SandboxBillingError(status, message);
const no = () => fail(409, 'This Stripe sandbox record does not match the organization or subscription.');
const id = (v, prefix) => typeof v === 'string' && v.startsWith(prefix) && /^[A-Za-z0-9_]+$/.test(v) ? v : null;
const uuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const sandboxAccount = 'acct_1UhMhoEl3cj1C8zh';
const acceptsOrg = (org) => typeof org === 'string' && /^org_[A-Za-z0-9]{1,100}$/.test(org)
  && (!free.configuredOrg() || free.matchingOrg(org));
const marker = 'mentionmoth-sandbox-subscription-v1';
const ownedMarker = 'mentionmoth-owned-sandbox-subscription-v1';
const markerFor = (org) => org.startsWith('owned_') ? ownedMarker : marker;
const meta = (a) => ({ mm_flow: markerFor(a.org_id), mm_org: a.org_id, mm_attempt: a.id });
const matches = (m, a) => m?.mm_flow === markerFor(a.org_id) && m.mm_org === a.org_id && m.mm_attempt === a.id;
const planCatalog = (cfg) => cfg.ownedOrganizationId ? ownedPlans : plans;
const planForPrice = (cfg, priceId) => Object.keys(cfg.prices).find((p) => cfg.prices[p] === priceId && Object.hasOwn(planCatalog(cfg), p)) || null;
// Stripe rejected the request itself, so no session exists for that reservation.
const rejectedByStripe = (e) => e?.statusCode === 400;

function config(env = process.env) {
  if (env.MM_STRIPE_SANDBOX_SUBSCRIPTIONS !== 'true') return null;
  return sandboxConfig(env, subscriptionPrices('sandbox'));
}

function ownedConfig(env = process.env) {
  if (env.MM_STRIPE_SANDBOX_BROTSKY_ENABLED !== 'true' || !uuid(env.MM_STRIPE_SANDBOX_BROTSKY_ORG_ID)) return null;
  const base = sandboxConfig(env, ownedSandboxSubscriptionPrices());
  return base && { ...base, ownedOrganizationId: env.MM_STRIPE_SANDBOX_BROTSKY_ORG_ID };
}

function webhookConfig(env = process.env) {
  const legacy = config(env), owned = ownedConfig(env);
  return legacy || owned ? { carrier: legacy || owned, legacy, owned } : null;
}


function sandboxConfig(env, prices) {
  const key = env.STRIPE_SANDBOX_SECRET_KEY || '';
  const secret = env.STRIPE_SANDBOX_WEBHOOK_SECRET || '';
  if (secret && secret === env.STRIPE_LIVE_WEBHOOK_SECRET) return null;
  if (!prices || !/^(?:sk|rk)_test_[A-Za-z0-9_]+$/.test(key) || !/^whsec_[A-Za-z0-9_]+$/.test(secret)) return null;
  let origin;
  try {
    const u = new URL(env.MM_STRIPE_SANDBOX_APP_ORIGIN);
    if (u.protocol !== 'https:' || u.href !== u.origin + '/' || u.username || u.password) return null;
    if (env.VERCEL_ENV === 'production' && u.origin !== 'https://app.mentionmoth.com') return null;
    origin = u.origin;
  } catch { return null; }
  return { key, secret, prices, origin, portal: /^bpc_[A-Za-z0-9]+$/.test(env.STRIPE_SANDBOX_PORTAL_CONFIG_ID || '') ? env.STRIPE_SANDBOX_PORTAL_CONFIG_ID : null };
}

function provider(cfg) {
  return new Stripe(cfg.key, { timeout: 8000, maxNetworkRetries: 1 });
}

function assertMember(access, write = false) {
  if (!access?.ok || access.local || !acceptsOrg(access.orgId)) {
    throw fail(access?.reason === 'signed-out' ? 401 : 403, 'Sign in to the configured organization.');
  }
  if (write && !access.orgAdmin) throw fail(403, 'Only an administrator of this organization can manage sandbox billing.');
  return access.orgId;
}

function assertExpectedOrg(access, expectedOrgId) {
  if (access?.ok && access.orgId && expectedOrgId !== access.orgId) {
    throw fail(409, 'Your active organization changed. Refresh before continuing.');
  }
}

function assertOrigin(req, cfg) {
  if (req.headers.get('sec-fetch-site') === 'cross-site' || req.headers.get('origin') !== cfg.origin || req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw fail(403, 'Start sandbox billing from the MentionMoth app.');
  }
}

function stripeUrl(value, kind, sessionId) {
  try {
    const u = new URL(value);
    if (kind === 'checkout' && isStripeCheckoutUrl(u, sessionId)) return u.href;
    if (kind === 'portal' && u.origin === 'https://billing.stripe.com' && !u.username && !u.password) {
      if (u.pathname.startsWith('/p/session/') && u.pathname.length > '/p/session/'.length) return u.href;
      if (u.pathname === '/p/session' && u.searchParams.get('secret')) return u.href;
    }
  } catch { /* invalid provider redirect */ }
  throw fail(502, 'Stripe did not return an approved payment page.');
}

async function loadOwnedMembership(actor, cfg, slug, lock = false) {
  if (!cfg?.ownedOrganizationId || !ownedSlugs.includes(slug) || !userIdPattern.test(actor ?? '')) return null;
  return db.prepare(`SELECT o.slug, m.role FROM owned_organizations o
    JOIN owned_organization_members m ON m.organization_id=o.id
    WHERE o.id=? AND o.slug=? AND m.auth_user_id=? ${lock ? 'FOR SHARE OF m, o' : ''}`)
    .get(cfg.ownedOrganizationId, slug, actor);
}

async function ownedAccess(session, cfg, slug) {
  if (session?.status !== 200) throw fail(session?.status === 401 ? 401 : 403, 'Sign in to view this organization’s Stripe sandbox.');
  const member = await loadOwnedMembership(session.userId, cfg, slug);
  if (!member) throw fail(404, 'Stripe sandbox is not enabled for this organization.');
  return { ok: true, orgId: ownedOrgKey(cfg.ownedOrganizationId), orgAdmin: member.role === 'owner', ownedActor: session.userId, ownedSlug: member.slug };
}

function matchesMode(access, cfg) {
  return cfg.ownedOrganizationId ? !!access?.ok && access?.orgId === ownedOrgKey(cfg.ownedOrganizationId) && ownedSlugs.includes(access.ownedSlug)
    : !!access?.ok && !access.local && acceptsOrg(access.orgId);
}

function assertScopedMember(access, cfg) {
  if (!cfg?.ownedOrganizationId) return assertMember(access, true);
  if (!matchesMode(access, cfg) || !access.orgAdmin) throw fail(403, 'Only an owner of this organization can manage sandbox billing.');
  return access.orgId;
}

function plansUrl(cfg, access) {
  return cfg.origin + (cfg.ownedOrganizationId ? '/app?' + new URLSearchParams({ org: access.ownedSlug }) : '/app') + '#/plans';
}

async function lockMode(org, cfg, access, initialize = false) {
  if (cfg?.ownedOrganizationId) {
    if (org !== ownedOrgKey(cfg.ownedOrganizationId)) return false;
    // For user requests, recheck the owner inside every mutation transaction.
    if (access) {
      const member = await loadOwnedMembership(access.ownedActor, cfg, access.ownedSlug, true);
      if (!member || member.role !== 'owner') throw fail(403, 'Only an owner of this organization can manage sandbox billing.');
    } else if (!await db.prepare(`SELECT id FROM owned_organizations
      WHERE id=? AND slug=ANY(?::text[]) FOR SHARE`).get(cfg.ownedOrganizationId, ownedSlugs)) return false;
    if (initialize) await db.prepare(`INSERT INTO org_billing_modes (org_id,mode,updated_by)
      VALUES (?,'sandbox','owned-brotsky-sandbox-config') ON CONFLICT DO NOTHING`).run(org);
  }
  const row = await db.prepare('SELECT mode FROM org_billing_modes WHERE org_id=? FOR UPDATE').get(org);
  return cfg?.ownedOrganizationId && !row ? !initialize : row?.mode === 'sandbox';
}

const account = (org) => db.prepare('SELECT * FROM stripe_sandbox_accounts WHERE org_id=?').get(org);
const attempt = (org, a) => db.prepare('SELECT * FROM stripe_sandbox_attempts WHERE org_id=? AND id=?').get(org, a);

// With a Stripe client, a pending Checkout is reconciled on read so a returning customer
// sees the outcome even when the webhook is late or missing.
/** @param {any} access @param {any} cfg @param {any} [stripe] */
async function status(access, cfg, stripe) {
  const result = await readStatus(access, cfg);
  if (!stripe || !result.checkoutPending) return result;
  try {
    const h = await account(access.orgId);
    const a = h?.attempt_id && await attempt(access.orgId, h.attempt_id);
    if (!a?.checkout_id || a.state !== 'open') return result;
    const fetched = await fetchCheckout(stripe, a.checkout_id);
    await db.tx(async () => {
      if (!await lockMode(access.orgId, cfg)) return;
      const holder = await account(access.orgId);
      const current = await attempt(access.orgId, a.id);
      if (holder?.attempt_id === a.id) await applyCheckout(cfg, current, holder, fetched);
    });
  } catch {
    return result; // stored state still renders
  }
  return readStatus(access, cfg);
}

async function readStatus(access, cfg) {
  if (!cfg || !matchesMode(access, cfg)) return { enabled: false };
  return db.tx(async () => {
    let canManage = !!access.orgAdmin;
    if (cfg.ownedOrganizationId) {
      const currentMembership = await loadOwnedMembership(access.ownedActor, cfg, access.ownedSlug, true);
      if (!currentMembership) return { enabled: false };
      canManage = currentMembership.role === 'owner';
    }
    if (!await lockMode(access.orgId, cfg)) return { enabled: false };
    const a = await account(access.orgId);
    const available = !!(a?.plan && a?.subscription_status === 'active');
    const pending = a?.attempt_id && await attempt(access.orgId, a.attempt_id);
    return {
      enabled: true, ...(cfg.ownedOrganizationId ? { orgSlug: access.ownedSlug, availablePlans: Object.keys(cfg.prices) } : { orgId: access.orgId }), canManage, canPortal: !!(canManage && cfg.portal && a?.customer_id),
      checkoutPending: !a?.subscription_id && !!pending && ['reserved', 'open', 'complete'].includes(pending.state),
      pendingPlan: !a?.subscription_id && pending && ['reserved', 'open', 'complete'].includes(pending.state) ? pending.plan : null,
      subscription: a?.plan ? {
        plan: a.plan, status: a.subscription_status, cancelAtPeriodEnd: a.cancel_at_period_end,
        testCredits: available ? planCatalog(cfg)[a.plan].credits : 0, testProjects: available ? planCatalog(cfg)[a.plan].projects : 0,
      } : null,
    };
  });
}

function validPrice(price, plan, priceId, cfg = {}) {
  return price?.id === priceId && price.livemode === false && price.active === true &&
    price.currency === 'usd' && price.unit_amount === planCatalog(cfg)[plan]?.cents && price.type === 'recurring' &&
    price.recurring?.interval === 'month' && price.recurring.interval_count === 1 && price.recurring.usage_type === 'licensed' &&
    price.billing_scheme === 'per_unit' && !price.custom_unit_amount && !price.transform_quantity;
}

function validSession(s, a) {
  return s?.livemode === false && s.mode === 'subscription' && s.client_reference_id === a.org_id &&
    id(s.id, 'cs_test_') && (!a.checkout_id || a.checkout_id === s.id) && matches(s.metadata, a);
}

// Plan follows the subscription's current price, so a plan switched in the portal is kept.
function subscriptionPlan(cfg, a, holder, sub, subscriptionId, customerId) {
  const item = sub?.items?.data?.[0];
  const plan = planForPrice(cfg, item?.price?.id);
  if (sub?.id !== subscriptionId || sub.livemode !== false || sub.customer !== customerId ||
    !matches(sub.metadata, a) || !subscribableStatus.has(sub.status) || sub.items?.has_more !== false || sub.items?.data?.length !== 1 ||
    item?.quantity !== 1 || !plan || !validPrice({ ...item.price, active: true }, plan, item.price.id, cfg) ||
    (holder.customer_id && holder.customer_id !== customerId) ||
    (holder.subscription_id && holder.subscription_id !== subscriptionId)) throw no();
  return plan;
}

async function writeSubscription(cfg, a, holder, sub, subscriptionId, customerId) {
  const plan = subscriptionPlan(cfg, a, holder, sub, subscriptionId, customerId);
  await db.prepare(`UPDATE stripe_sandbox_accounts SET customer_id=?, subscription_id=?, plan=?, subscription_status=?,
    cancel_at_period_end=CASE WHEN ?=1 THEN TRUE ELSE FALSE END WHERE org_id=?`)
    .run(customerId, sub.id, plan, sub.status, sub.cancel_at_period_end === true, a.org_id);
  // Brotsky's app-owned test lane changes the organization's real plan and project limits,
  // exactly like a live subscription, so the whole upgrade path can be tested with test cards.
  if (cfg.ownedOrganizationId && a.org_id === ownedOrgKey(cfg.ownedOrganizationId)) {
    await applyEntitlement(cfg.ownedOrganizationId, sub.status, plan, sandboxActor);
  }
}

// Stripe reads happen before any transaction; apply* only validates and writes.
async function fetchCheckout(stripe, sessionId) {
  const s = await stripe.checkout.sessions.retrieve(sessionId);
  const sid = s?.status === 'complete' ? id(s.subscription, 'sub_') : null;
  return { s, sub: sid ? await stripe.subscriptions.retrieve(sid) : null };
}

async function applyCheckout(cfg, a, holder, { s, sub }) {
  if (!validSession(s, a)) throw no();
  if (s.status === 'expired' && (s.subscription || holder.subscription_id)) throw no();
  if (!['open', 'expired', 'complete'].includes(s.status)) throw no();
  if (s.status === 'complete') {
    const sid = id(s.subscription, 'sub_');
    const cid = id(s.customer, 'cus_');
    if (!sid || !cid || !sub) throw no();
    await writeSubscription(cfg, a, holder, sub, sid, cid);
  }
  await db.prepare('UPDATE stripe_sandbox_attempts SET checkout_id=?, state=? WHERE id=?').run(s.id, s.status, a.id);
}

const expireAttempt = (org, attemptId) => db.prepare(`UPDATE stripe_sandbox_attempts SET state='expired'
  WHERE org_id=? AND id=? AND state IN ('reserved','open')`).run(org, attemptId);

async function checkout(access, cfg, stripe, plan, now = () => Date.now(), retried = false) {
  if (!cfg) throw fail(404, 'Stripe sandbox billing is not enabled.');
  const org = assertScopedMember(access, cfg);
  if (typeof plan !== 'string' || !Object.hasOwn(cfg.prices, plan) || !Object.hasOwn(planCatalog(cfg), plan)) throw fail(400, 'Choose a valid sandbox plan.');
  const returnUrl = plansUrl(cfg, access);
  const again = (message) => {
    if (retried) throw fail(409, message);
    return checkout(access, cfg, stripe, plan, now, true);
  };
  // Read-only price check first, so a misconfigured price never replaces existing records.
  if (!validPrice(await stripe.prices.retrieve(cfg.prices[plan]), plan, cfg.prices[plan], cfg)) {
    throw fail(503, 'The Stripe sandbox price does not match this monthly plan.');
  }
  // Persist marker, price, and fixed expiry before requesting Stripe. A network failure
  // or DB rollback can never mint a fresh Checkout idempotency key for that reservation.
  const reserved = await db.tx(async () => {
    if (!await lockMode(org, cfg, access, true)) throw fail(404, 'This organization is not in Stripe sandbox mode.');
    await db.prepare('INSERT INTO stripe_sandbox_accounts (org_id) VALUES (?) ON CONFLICT DO NOTHING').run(org);
    const h = await account(org);
    const prior = h.attempt_id ? await attempt(org, h.attempt_id) : null;
    if (h.subscription_id && !terminal.has(h.subscription_status)) throw fail(409, 'Manage your existing sandbox subscription in Stripe.');
    if (prior && !h.subscription_id && prior.state !== 'expired') return { a: prior, customer: h.customer_id };
    const a = { id: randomUUID(), org_id: org, plan, price_id: cfg.prices[plan], return_url: returnUrl, expires_at: Math.floor(now() / 1000) + 3600 };
    await db.prepare('INSERT INTO stripe_sandbox_attempts (id, org_id, plan, price_id, return_url, expires_at) VALUES (?,?,?,?,?,?)')
      .run(a.id, org, plan, a.price_id, returnUrl, a.expires_at);
    await db.prepare(`UPDATE stripe_sandbox_accounts SET attempt_id=?, subscription_id=NULL, plan=NULL,
      subscription_status=NULL, cancel_at_period_end=FALSE WHERE org_id=?`).run(a.id, org);
    return { a, customer: h.customer_id };
  });
  const a = reserved.a;
  if (a.return_url !== returnUrl) throw no();

  // Stripe calls run without database locks held.
  let fetched;
  if (a.checkout_id) {
    fetched = await fetchCheckout(stripe, a.checkout_id);
  } else {
    try {
      fetched = { s: await stripe.checkout.sessions.create({
        mode: 'subscription', line_items: [{ price: a.price_id, quantity: 1 }],
        ...(reserved.customer && { customer: reserved.customer }),
        expires_at: a.expires_at, client_reference_id: org, metadata: meta(a),
        subscription_data: { metadata: meta(a) }, success_url: a.return_url, cancel_url: a.return_url,
      }, { idempotencyKey: 'mm-sandbox-' + a.id }) };
    } catch (e) {
      if (!rejectedByStripe(e)) throw e;
      await expireAttempt(org, a.id);
      return again('This sandbox checkout could not be started. Try again.');
    }
  }
  // Choosing another plan (or a catalog price change) replaces the open session.
  if (fetched.s?.status === 'open' && validSession(fetched.s, a) && (a.plan !== plan || a.price_id !== cfg.prices[a.plan])) {
    fetched = { s: await stripe.checkout.sessions.expire(fetched.s.id) };
  }
  const state = await db.tx(async () => {
    if (!await lockMode(org, cfg, access)) throw fail(404, 'This organization is not in Stripe sandbox mode.');
    const h = await account(org);
    const current = await attempt(org, a.id);
    if (h.attempt_id !== current.id) throw no();
    await applyCheckout(cfg, current, h, fetched);
    return fetched.s.status;
  });
  if (state === 'complete') throw fail(409, 'Your sandbox checkout has completed. Refresh your billing status.');
  if (state === 'expired') return again('Your previous sandbox checkout expired. Start again.');
  return { url: stripeUrl(fetched.s.url, 'checkout', fetched.s.id) };
}

// The portal may offer plan changes only between this lane's catalog prices; the
// webhook then records the new plan from customer.subscription.updated.
function portalConfigurationAllowed(p, cfg) {
  const allowed = new Set(Object.values(cfg.prices));
  const update = p?.features?.subscription_update;
  return p?.id === cfg.portal && p.livemode === false && p.active === true && !p.features?.customer_update?.enabled &&
    (!update?.enabled || (Array.isArray(update.products) && update.products.length > 0 &&
      update.products.every((x) => Array.isArray(x.prices) && x.prices.length > 0 && x.prices.every((price) => allowed.has(price)))));
}

async function portal(access, cfg, stripe, plan = null) {
  if (!cfg?.portal) throw fail(404, 'The Stripe sandbox portal is not configured.');
  const org = assertScopedMember(access, cfg);
  const h = await db.tx(async () => {
    if (!await lockMode(org, cfg, access)) throw fail(404, 'This organization is not in Stripe sandbox mode.');
    const holder = await account(org);
    if (!holder?.customer_id) throw fail(409, 'There is no test customer to manage yet.');
    return holder;
  });
  const customer = h.customer_id;
  let flow;
  if (plan != null) {
    if (typeof plan !== 'string' || !Object.hasOwn(cfg.prices, plan) || !Object.hasOwn(planCatalog(cfg), plan) ||
        !h.subscription_id || terminal.has(h.subscription_status)) throw fail(400, 'Choose a plan you can switch to.');
    const sub = await stripe.subscriptions.retrieve(h.subscription_id);
    const item = sub?.items?.data?.[0];
    if (sub?.id !== h.subscription_id || sub.livemode !== false || sub.customer !== customer || sub.items?.data?.length !== 1 ||
        !id(item?.id, 'si_')) throw no();
    if (item.price?.id === cfg.prices[plan]) throw fail(409, 'You are already on that test plan.');
    flow = planSwitchFlow({ subscription: sub.id, itemId: item.id, price: cfg.prices[plan], returnUrl: plansUrl(cfg, access) });
  }
  const configuration = await stripe.billingPortal.configurations.retrieve(cfg.portal, {
    expand: ['features.subscription_update.products'],
  });
  if (!portalConfigurationAllowed(configuration, cfg)) {
    throw fail(503, 'The sandbox portal may only offer changes between MentionMoth plans, with customer changes disabled.');
  }
  const s = await stripe.billingPortal.sessions.create({ customer, configuration: cfg.portal, return_url: plansUrl(cfg, access),
    ...(flow && { flow_data: flow }) });
  if (s.livemode !== false || s.customer !== customer) throw no();
  return { url: stripeUrl(s.url, 'portal') };
}

const sessionEvents = new Set(['checkout.session.completed', 'checkout.session.expired']);
const subEvents = new Set(['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'customer.subscription.paused', 'customer.subscription.resumed']);
function checkEventEnvelope(e) {
  if (e?.livemode !== false || (e.account != null && e.account !== sandboxAccount) ||
      (e.context != null && e.context !== sandboxAccount) || !id(e.id, 'evt_')) throw fail(400, 'Expected a Stripe sandbox account event.');
}

async function handleEvent(stripe, cfg, e) {
  checkEventEnvelope(e);
  if (!sessionEvents.has(e.type) && !subEvents.has(e.type)) return;
  const obj = e.data?.object;
  const m = obj?.metadata;
  const flow = cfg.ownedOrganizationId ? ownedMarker : marker;
  if (m?.mm_flow !== flow) return; // Stripe account traffic outside this enabled lane.
  const orgAllowed = cfg.ownedOrganizationId ? m.mm_org === ownedOrgKey(cfg.ownedOrganizationId) : acceptsOrg(m.mm_org);
  if (!uuid(m.mm_attempt) || !orgAllowed || obj.livemode !== false) throw fail(400, 'Invalid sandbox organization or checkout event.');
  // Canonical objects are fetched before any lock is taken.
  let fetched;
  if (sessionEvents.has(e.type)) {
    if (!id(obj.id, 'cs_test_')) throw no();
    fetched = await fetchCheckout(stripe, obj.id);
    if (fetched.s?.id !== obj.id) throw no();
  } else {
    if (!id(obj.id, 'sub_')) throw no();
    fetched = { sub: await stripe.subscriptions.retrieve(obj.id) };
  }
  await db.tx(async () => {
    // The org left sandbox mode: nothing to update, and retrying would never succeed.
    if (!await lockMode(m.mm_org, cfg)) return;
    const a = await attempt(m.mm_org, m.mm_attempt);
    if (!a) throw no();
    const h = await account(m.mm_org);
    if (h?.attempt_id !== a.id) return; // known historical attempt, not the current subscription
    if (subEvents.has(e.type)) {
      if (!h.subscription_id) return; // Checkout completion is required before accepting subscription updates.
      if (obj.id !== h.subscription_id || obj.customer !== h.customer_id) throw no();
    }
    // Claim the event inside the same transaction: a concurrent duplicate waits, then skips.
    const claimed = await db.prepare('INSERT INTO stripe_sandbox_events (id) VALUES (?) ON CONFLICT DO NOTHING').run(e.id);
    if (!claimed.changes) return;
    if (sessionEvents.has(e.type)) await applyCheckout(cfg, a, h, fetched);
    else await writeSubscription(cfg, a, h, fetched.sub, h.subscription_id, h.customer_id);
  });
}

async function handleRoutedEvent(stripe, cfg, event) {
  const lane = event?.data?.object?.metadata?.mm_flow === ownedMarker ? cfg.owned : cfg.legacy;
  if (lane) return handleEvent(stripe, lane, event);
  // Validate the account and test-mode envelope even for disabled/out-of-scope lanes.
  checkEventEnvelope(event);
}

async function verifiedEvent(stripe, cfg, bytes, signature) {
  if (!signature) throw fail(400, 'Missing Stripe webhook signature.');
  try { return await stripe.webhooks.constructEventAsync(bytes, signature, cfg.secret); }
  catch { throw fail(400, 'Invalid Stripe webhook signature.'); }
}

module.exports = { SandboxBillingError, config, ownedConfig, ownedAccess, webhookConfig, provider, assertOrigin, assertExpectedOrg, checkout, portal, status, verifiedEvent, handleEvent, handleRoutedEvent, validPrice, stripeUrl, portalConfigurationAllowed };
