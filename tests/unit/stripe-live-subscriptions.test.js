const { randomUUID } = require('node:crypto');
const { afterAll, beforeAll, expect, test } = require('bun:test');
const { db } = require('./helpers');
const { checkoutMarker, liveAccount, liveCheckoutOpen, liveConfiguration, livePlans } = require('../../lib/stripeLiveOrgConfig');
const { startLiveOrganizationCheckout } = require('../../lib/stripeLiveOrgCheckout');
const live = require('../../lib/stripeLiveSubscriptions');

const orgId = randomUUID();
const owner = { status: 200, userId: 'user_LiveSubscriptionOwner' };
const cfg = liveConfiguration({ MM_STRIPE_LIVE_SUBSCRIPTIONS: 'true', MM_STRIPE_LIVE_AEGIS_ORG_ID: orgId,
  STRIPE_LIVE_SECRET_KEY: 'rk_live_fixture_only', STRIPE_LIVE_WEBHOOK_SECRET: 'whsec_fixture_only',
  STRIPE_LIVE_PORTAL_CONFIG_ID: 'bpc_LiveFixture', VERCEL_ENV: 'production' });
const start = 1796083200;

function priceFixture(plan) {
  const p = livePlans[plan];
  return { id: p.price, active: true, livemode: true, currency: 'usd', unit_amount: p.cents, type: 'recurring',
    recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' }, billing_scheme: 'per_unit',
    product: { id: p.product, active: true, livemode: true,
      metadata: { mm_projects: String(p.projects), mm_monthly_check_credits: String(p.credits) } } };
}

// A small in-memory Stripe: one session per idempotency key, objects returned by value.
function fakeStripe() {
  const byKey = new Map(), sessions = new Map(), subs = new Map(), invoices = new Map(), creates = [], portals = [];
  let n = 0, rejectNext = false;
  const clone = (x) => structuredClone(x);
  return {
    creates, sessions, subs, portals,
    rejectNextCreate() { rejectNext = true; },
    accounts: { retrieve: async () => ({ id: liveAccount }) },
    prices: { retrieve: async (id) => priceFixture(Object.keys(livePlans).find((p) => livePlans[p].price === id)) },
    checkout: { sessions: {
      create: async (body, options) => {
        creates.push({ body, options });
        if (rejectNext) { rejectNext = false; throw Object.assign(Error('expires_at is too soon'), { statusCode: 400 }); }
        if (!byKey.has(options.idempotencyKey)) {
          const id = 'cs_live_Fixture' + (++n);
          byKey.set(options.idempotencyKey, id);
          sessions.set(id, { id, livemode: true, mode: 'subscription', status: 'open', client_reference_id: body.client_reference_id,
            metadata: body.metadata, url: 'https://checkout.stripe.com/c/pay/' + id, price: body.line_items[0].price, customer: body.customer });
        }
        return clone(sessions.get(byKey.get(options.idempotencyKey)));
      },
      retrieve: async (id) => clone(sessions.get(id)),
      expire: async (id) => { sessions.get(id).status = 'expired'; return clone(sessions.get(id)); },
    } },
    subscriptions: { retrieve: async (id) => clone(subs.get(id)) },
    invoices: { retrieve: async (id) => clone(invoices.get(id)) },
    billingPortal: {
      configurations: { retrieve: async (id) => ({ id, active: true, livemode: true, features: { customer_update: { enabled: false },
        subscription_update: { enabled: true, products: [{ product: 'prod_X', prices: [livePlans.starter.price, livePlans.team.price] }] } } }) },
      sessions: { create: async (p) => { portals.push(p); return { customer: p.customer, livemode: true, url: 'https://billing.stripe.com/p/session/live_fixture' }; } },
    },
    complete(sessionId, status = 'active') {
      const s = sessions.get(sessionId);
      const subId = 'sub_Fixture' + sessionId.slice(-1);
      Object.assign(s, { status: 'complete', customer: s.customer || 'cus_LiveFixture', subscription: subId });
      subs.set(subId, { id: subId, livemode: true, customer: s.customer, status, cancel_at_period_end: false, metadata: s.metadata,
        items: { has_more: false, data: [{ id: 'si_' + subId, quantity: 1, price: { id: s.price } }] } });
      return subId;
    },
    paidInvoice(subId, periodStart, reason) {
      const sub = subs.get(subId), p = Object.values(livePlans).find((x) => x.price === sub.items.data[0].price.id);
      const id = 'in_Fixture' + periodStart;
      invoices.set(id, { id, livemode: true, status: 'paid', billing_reason: reason, amount_paid: p.cents, currency: 'usd',
        collection_method: 'charge_automatically', parent: { subscription_details: { subscription: subId } }, customer: sub.customer,
        lines: { has_more: false, data: [{ livemode: true, amount: p.cents, quantity: 1, pricing: { price_details: { price: p.price } },
          parent: { type: 'subscription_item_details', subscription_item_details: { subscription: subId, subscription_item: 'si_' + subId, proration: false } },
          period: { start: periodStart, end: periodStart + 30 * 86400 } }] } });
      return id;
    },
  };
}
const stripe = fakeStripe(); // shared: attempts persist across tests like real Stripe sessions
const event = (type, object) => ({ id: 'evt_' + randomUUID().replaceAll('-', ''), type, livemode: true, data: { object } });
const plan = async () => (await db.prepare('SELECT project_plan FROM owned_organizations WHERE id=?').get(orgId)).project_plan;
const attempts = async () => db.prepare('SELECT plan, state FROM stripe_owned_live_checkout_attempts WHERE organization_id=? ORDER BY created_at, id').all(orgId);
const args = (stripe, p = 'starter') => ({ session: owner, slug: 'aegis', plan: p, cfg, stripe, paidAdmissionReady: true });

beforeAll(async () => {
  await db.prepare('INSERT INTO owned_organizations(id,name,slug) VALUES (?,?,?)').run(orgId, 'AEGIS fixture', 'aegis');
  await db.prepare("INSERT INTO org_billing_modes (org_id,mode,updated_by) VALUES (?,'live','fixture')").run(orgId);
  await db.prepare("INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,'owner')").run(orgId, owner.userId);
});
afterAll(async () => {
  for (const table of ['stripe_owned_live_invoice_grants', 'stripe_owned_live_subscriptions', 'stripe_owned_live_checkout_attempts',
    'owned_organization_project_plan_changes', 'owned_organization_members']) {
    await db.prepare(`DELETE FROM ${table} WHERE organization_id=?`).run(orgId);
  }
  await db.prepare('DELETE FROM org_billing_modes WHERE org_id=?').run(orgId);
  await db.prepare('DELETE FROM owned_organizations WHERE id=?').run(orgId);
});

test('abandoned, rejected and switched checkouts never lock the organization out', async () => {
  // Stripe rejects the first reservation outright: it is retired and a fresh one is used.
  stripe.rejectNextCreate();
  const first = await startLiveOrganizationCheckout(args(stripe));
  expect(first.url).toContain('https://checkout.stripe.com/c/');
  expect((await attempts()).map((a) => a.state).sort()).toEqual(['expired', 'open']);
  expect((await attempts()).filter((a) => a.state === 'open')).toHaveLength(1);
  expect(stripe.creates[0].body.payment_method_types).toBeUndefined();
  // Choosing another plan expires the open session and starts the new plan.
  const team = await startLiveOrganizationCheckout(args(stripe, 'team'));
  expect(team.url).not.toBe(first.url);
  expect([...stripe.sessions.values()].filter((s) => s.status === 'open').map((s) => s.price)).toEqual([livePlans.team.price]);
  // The customer abandons it; once Stripe expires it, the next click starts a new checkout.
  for (const s of stripe.sessions.values()) s.status = 'expired';
  expect((await startLiveOrganizationCheckout(args(stripe, 'team'))).url).toContain('https://checkout.stripe.com/c/');
  expect((await attempts()).filter((a) => a.state === 'open')).toEqual([{ plan: 'team', state: 'open' }]);
});

test('a completed checkout activates the plan, grants renewal credits, follows plan changes and ends cleanly', async () => {
  const { url } = await startLiveOrganizationCheckout(args(stripe, 'starter'));
  const sessionId = url.split('/').pop();
  const subId = stripe.complete(sessionId);
  // Status reconciles on read even before any webhook arrives.
  expect(await live.liveBillingStatus({ session: owner, slug: 'aegis', cfg, stripe })).toMatchObject({
    checkoutPending: false, canPortal: true, subscription: { plan: 'starter', status: 'active' } });
  expect(await plan()).toBe('starter');
  await expect(startLiveOrganizationCheckout(args(stripe, 'team'))).rejects.toMatchObject({ status: 409 });

  // Webhooks are idempotent: replaying checkout and invoice events changes nothing more.
  const completed = event('checkout.session.completed', stripe.sessions.get(sessionId));
  await live.handleLiveEvent(stripe, completed);
  const invoice = stripe.paidInvoice(subId, start, 'subscription_create');
  await live.handleLiveEvent(stripe, event('invoice.paid', { id: invoice }));
  await live.handleLiveEvent(stripe, event('invoice.paid', { id: invoice }));
  await live.handleLiveEvent(stripe, event('payment_intent.succeeded', { id: 'pi_x' }));

  // Switched to Team in the portal: plan follows the price and the next renewal grants Team credits.
  stripe.subs.get(subId).items.data[0].price = { id: livePlans.team.price };
  await live.handleLiveEvent(stripe, event('customer.subscription.updated', { id: subId }));
  expect(await plan()).toBe('team');
  await live.handleLiveEvent(stripe, event('invoice.paid', { id: stripe.paidInvoice(subId, start + 30 * 86400, 'subscription_cycle') }));
  expect(await db.prepare('SELECT plan, check_credits FROM stripe_owned_live_invoice_grants WHERE organization_id=? ORDER BY period_start').all(orgId))
    .toEqual([{ plan: 'starter', check_credits: 400 }, { plan: 'team', check_credits: 1000 }]);
  expect(await live.openLivePortal({ session: owner, slug: 'aegis', cfg, stripe })).toEqual({ url: 'https://billing.stripe.com/p/session/live_fixture' });
  // A plan card opens Stripe's confirmation page for that exact price.
  await live.openLivePortal({ session: owner, slug: 'aegis', cfg, stripe, plan: 'starter' });
  expect(stripe.portals.at(-1).flow_data).toEqual({ type: 'subscription_update_confirm',
    subscription_update_confirm: { subscription: subId, items: [{ id: 'si_' + subId, price: livePlans.starter.price, quantity: 1 }] },
    after_completion: { type: 'redirect', redirect: { return_url: 'https://app.mentionmoth.com/app?org=aegis#/plans' } } });
  await expect(live.openLivePortal({ session: owner, slug: 'aegis', cfg, stripe, plan: 'team' })).rejects.toMatchObject({ status: 409 });
  await expect(live.openLivePortal({ session: owner, slug: 'aegis', cfg, stripe, plan: 'agency' })).rejects.toMatchObject({ status: 400 });

  // Past due keeps access while Stripe retries; cancellation returns the org to Free.
  stripe.subs.get(subId).status = 'past_due';
  await live.handleLiveEvent(stripe, event('invoice.payment_failed', { id: 'in_failed', parent: { subscription_details: { subscription: subId } } }));
  expect(await plan()).toBe('team');
  stripe.subs.get(subId).status = 'canceled';
  await live.handleLiveEvent(stripe, event('customer.subscription.deleted', { id: subId }));
  expect(await plan()).toBe('free');

  // The organization can subscribe again, reusing its Stripe customer.
  const again = await startLiveOrganizationCheckout(args(stripe, 'starter'));
  expect(stripe.creates.at(-1).body.customer).toBe('cus_LiveFixture');
  const secondSub = stripe.complete(again.url.split('/').pop());
  await live.handleLiveEvent(stripe, event('checkout.session.completed', { id: again.url.split('/').pop() }));
  expect(await plan()).toBe('starter');
  // A late event for the old, canceled subscription does not downgrade the new one.
  await live.handleLiveEvent(stripe, event('customer.subscription.updated', { id: subId }));
  expect(await plan()).toBe('starter');
  stripe.subs.get(secondSub).status = 'canceled';
  await live.handleLiveEvent(stripe, event('customer.subscription.deleted', { id: secondSub }));
  expect(await plan()).toBe('free');
});

test('a plan an admin set by hand is never lowered by Stripe', async () => {
  await db.prepare("UPDATE owned_organizations SET project_plan='agency' WHERE id=?").run(orgId);
  await db.prepare(`INSERT INTO owned_organization_project_plan_changes (organization_id,actor_auth_user_id,prior_plan,new_plan)
    VALUES (?,?,'free','agency')`).run(orgId, 'user_PlatformAdmin');
  await db.tx(() => live.applyEntitlement(orgId, 'active', 'starter'));
  expect(await plan()).toBe('agency');
  await db.tx(() => live.applyEntitlement(orgId, 'canceled', 'starter'));
  expect(await plan()).toBe('agency');
});

test('ignores subscriptions from other flows and only allows portal plan changes between MentionMoth prices', async () => {
  expect(await live.applyLiveSubscription({ id: 'sub_Other', livemode: true, metadata: { mm_flow: 'other' } })).toBe(false);
  expect(await live.applyLiveSubscription({ id: 'sub_Test', livemode: false, metadata: { mm_flow: checkoutMarker } })).toBe(false);
  const p = (update) => ({ id: cfg.portal, active: true, livemode: true, features: { customer_update: { enabled: false }, subscription_update: update } });
  expect(live.portalConfigurationAllowed(p({ enabled: false }), cfg)).toBe(true);
  expect(live.portalConfigurationAllowed(p({ enabled: true, products: [{ prices: [livePlans.agency.price] }] }), cfg)).toBe(false);
  expect(live.portalConfigurationAllowed({ ...p({ enabled: false }), livemode: false }, cfg)).toBe(false);
});

test('new live checkouts open only when the production switch is set', () => {
  expect(liveCheckoutOpen({})).toBe(false);
  expect(liveCheckoutOpen({ MM_STRIPE_LIVE_CHECKOUT_OPEN: '1' })).toBe(false);
  expect(liveCheckoutOpen({ MM_STRIPE_LIVE_CHECKOUT_OPEN: 'true' })).toBe(true);
});
