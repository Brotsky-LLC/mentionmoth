const { afterEach, beforeEach, expect, test } = require('bun:test');
const { createHmac } = require('node:crypto');
const billing = require('../../lib/stripeSandbox');
const db = require('../../lib/db');
const { catalog, subscriptionPrices } = require('../../lib/stripePriceCatalog');
const org = 'org_BillingFixture';
const access = { ok: true, orgId: org, orgAdmin: true };
const env = {
  MM_STRIPE_SANDBOX_SUBSCRIPTIONS: 'true', MM_STRIPE_SANDBOX_APP_ORIGIN: 'https://sandbox.example.com',
  STRIPE_SANDBOX_SECRET_KEY: 'rk_test_example', STRIPE_SANDBOX_WEBHOOK_SECRET: 'whsec_example',
  STRIPE_SANDBOX_PORTAL_CONFIG_ID: 'bpc_Test',
};
const cfg = billing.config(env);
const price = (id = cfg.prices.starter, cents = 3900) => ({
  id, unit_amount: cents, livemode: false, active: true, currency: 'usd', type: 'recurring',
  billing_scheme: 'per_unit', recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
});

function fake() {
  let session, sub;
  const calls = [];
  const requests = [];
  const stripe = {
    checkout: { sessions: {
      create: async (body, options) => {
        calls.push(options.idempotencyKey);
        requests.push(body);
        return session ||= {
          id: 'cs_test_Fixture', mode: 'subscription', livemode: false, client_reference_id: body.client_reference_id,
          url: 'https://checkout.stripe.com/c/pay/cs_test_Fixture', status: 'open', metadata: body.metadata,
        };
      },
      retrieve: async () => structuredClone(session),
    } },
    subscriptions: { retrieve: async () => structuredClone(sub) },
    prices: { retrieve: async (id) => price(id, id === cfg.prices.team ? 9900 : 3900) },
    billingPortal: {
      configurations: { retrieve: async () => ({ id: cfg.portal, active: true, livemode: false, features: { customer_update: { enabled: false }, subscription_update: { enabled: false } } }) },
      sessions: { create: async ({ customer }) => ({ customer, livemode: false, url: 'https://billing.stripe.com/p/session/test_X' }) },
    },
    calls, requests,
    expire: () => { session.status = 'expired'; },
    complete: () => {
      Object.assign(session, { status: 'complete', customer: 'cus_Fixture', subscription: 'sub_Fixture' });
      sub = {
        customer: session.customer, id: session.subscription, livemode: false, status: 'active', cancel_at_period_end: false,
        metadata: session.metadata, items: { has_more: false, data: [{ quantity: 1, price: price() }] },
      };
    },
    subStatus: (status) => { sub.status = status; sub.cancel_at_period_end = status === 'active'; },
    subPrice: (p) => { sub.items.data[0].price = p; },
    event: (suffix, type, object = structuredClone(type.startsWith('checkout.') ? session : sub)) => ({
      id: 'evt_' + suffix, livemode: false, type, data: { object },
    }),
  };
  return stripe;
}

let prevOrg;
beforeEach(async () => {
  prevOrg = process.env.MM_FREE_BYOK_ORG_ID;
  process.env.MM_FREE_BYOK_ORG_ID = org;
  await db.prepare("INSERT INTO org_billing_modes (org_id,mode,updated_by) VALUES (?,'sandbox','fixture')").run(org);
});
afterEach(async () => {
  if (prevOrg === undefined) delete process.env.MM_FREE_BYOK_ORG_ID;
  else process.env.MM_FREE_BYOK_ORG_ID = prevOrg;
  await db.exec('DELETE FROM stripe_sandbox_events; DELETE FROM stripe_sandbox_accounts; DELETE FROM stripe_sandbox_attempts;');
  await db.prepare('DELETE FROM org_billing_modes WHERE org_id=?').run(org);
});

test('sandbox is explicitly gated, excludes live keys and checks app origin and redirect hosts', () => {
  expect(billing.config({ ...env, MM_STRIPE_SANDBOX_SUBSCRIPTIONS: 'false' })).toBeNull();
  expect(billing.config({ ...env, STRIPE_SANDBOX_SECRET_KEY: 'sk_live_fixture' })).toBeNull();
  expect(billing.config({ ...env, MM_STRIPE_SANDBOX_APP_ORIGIN: 'https://sandbox.example.com/app' })).toBeNull();
  expect(() => billing.assertOrigin(new Request('https://sandbox.example.com', { headers: { origin: 'https://other.example', 'content-type': 'application/json' } }), cfg)).toThrow();
  expect(() => billing.stripeUrl('https://unrelated.example/checkout', 'checkout.stripe.com', '/c/')).toThrow();
  expect(() => billing.stripeUrl('https://abc@checkout.stripe.com/c/pay/', 'checkout.stripe.com', '/c/')).toThrow();
});

test('the versioned sandbox prices cannot be overridden by legacy environment values or used for live billing', () => {
  const staleEnv = { ...env, STRIPE_SANDBOX_PRICE_STARTER_MONTHLY: 'price_Old' };
  expect(billing.config(staleEnv).prices).toEqual({ starter: catalog.sandbox.starter, team: catalog.sandbox.team });
  expect(Object.values(billing.config(env).prices)).not.toContain(catalog.sandbox.credits100);
  expect(subscriptionPrices('live')).toBeNull();
  expect(subscriptionPrices('disabled')).toBeNull();
});

test('requires matching verified member and Clerk admin; a live-mode org cannot use sandbox', async () => {
  const stripe = fake();
  expect(await billing.status({ ok: true, local: true }, cfg)).toEqual({ enabled: false });
  await expect(billing.checkout({ ...access, orgId: 'org_Unrelated' }, cfg, stripe, 'starter')).rejects.toMatchObject({ status: 403 });
  await expect(billing.checkout({ ...access, orgAdmin: false, admin: true }, cfg, stripe, 'starter')).rejects.toMatchObject({ status: 403 });
  await db.prepare("UPDATE org_billing_modes SET mode='live' WHERE org_id=?").run(org);
  await expect(billing.checkout(access, cfg, stripe, 'starter')).rejects.toMatchObject({ status: 404 });
  expect(stripe.calls).toEqual([]);
});

test('only one test checkout exists across concurrent requests and other plans cannot overlap', async () => {
  const stripe = fake();
  const [a, b] = await Promise.all([billing.checkout(access, cfg, stripe, 'starter'), billing.checkout(access, cfg, stripe, 'starter')]);
  expect(a).toEqual(b);
  expect(stripe.calls).toHaveLength(1);
  expect(stripe.requests[0]).toMatchObject({ mode: 'subscription', line_items: [{ price: cfg.prices.starter, quantity: 1 }], success_url: cfg.origin + '/app#/plans' });
  await expect(billing.checkout(access, cfg, stripe, 'team')).rejects.toMatchObject({ status: 409 });
  const saved = await billing.status(access, cfg);
  expect(saved).toMatchObject({ checkoutPending: true, pendingPlan: 'starter', subscription: null });
  stripe.expire();
  await expect(billing.checkout(access, cfg, stripe, 'starter')).rejects.toMatchObject({ status: 409 });
  expect(await billing.status(access, cfg)).toMatchObject({ checkoutPending: false });
});

test('retries the exact reservation after an ambiguous response rather than creating a new attempt', async () => {
  const stripe = fake();
  const create = stripe.checkout.sessions.create;
  stripe.checkout.sessions.create = async (...args) => {
    const s = await create(...args);
    if (stripe.calls.length === 1) throw Error('test response lost');
    return s;
  };
  await expect(billing.checkout(access, cfg, stripe, 'starter')).rejects.toThrow('test response lost');
  await billing.checkout(access, cfg, stripe, 'starter');
  expect(stripe.calls).toHaveLength(2);
  expect(stripe.calls[0]).toBe(stripe.calls[1]);
  expect(stripe.requests[0]).toEqual(stripe.requests[1]);
});

test('webhook reconciles latest canonical subscription and refuses mode, tenant and price mismatches', async () => {
  const stripe = fake();
  await billing.checkout(access, cfg, stripe, 'starter');
  stripe.complete();
  await billing.handleEvent(stripe, cfg, stripe.event('early', 'customer.subscription.created'));
  expect((await billing.status(access, cfg)).subscription).toBeNull();
  const completed = stripe.event('completed', 'checkout.session.completed');
  await expect(billing.handleEvent(stripe, cfg, { ...completed, livemode: true })).rejects.toMatchObject({ status: 400 });
  await expect(billing.handleEvent(stripe, cfg, stripe.event('org', 'checkout.session.completed', {
    ...completed.data.object, metadata: { ...completed.data.object.metadata, mm_org: 'org_Unrelated' },
  }))).rejects.toMatchObject({ status: 400 });
  stripe.subPrice(price(cfg.prices.team, 9900));
  await expect(billing.handleEvent(stripe, cfg, completed)).rejects.toMatchObject({ status: 409 });
  expect((await billing.status(access, cfg)).subscription).toBeNull();
  stripe.subPrice(price());
  await billing.handleEvent(stripe, cfg, completed);
  expect((await billing.status(access, cfg)).subscription).toMatchObject({ plan: 'starter', status: 'active', testCredits: 400, testProjects: 1 });
  expect(await billing.portal(access, cfg, stripe)).toEqual({ url: 'https://billing.stripe.com/p/session/test_X' });
  await expect(billing.checkout(access, cfg, stripe, 'team')).rejects.toMatchObject({ status: 409 });
  const old = stripe.event('oldupdate', 'customer.subscription.updated');
  stripe.subStatus('canceled');
  await billing.handleEvent(stripe, cfg, stripe.event('deleted', 'customer.subscription.deleted'));
  await billing.handleEvent(stripe, cfg, old);
  await billing.handleEvent(stripe, cfg, completed);
  expect((await billing.status(access, cfg)).subscription).toMatchObject({ status: 'canceled', testCredits: 0, testProjects: 0 });
  expect((await db.prepare('SELECT count(*) AS n FROM stripe_sandbox_events').get()).n).toBe(3);
});

test('the Stripe SDK verifies exact raw bytes with its timestamp tolerance', async () => {
  const stripe = billing.provider(cfg);
  const body = Buffer.from('{"id":"evt_Test", "livemode":false}');
  const ts = Math.floor(Date.now() / 1000);
  const sign = (t) => 't=' + t + ',v1=' + createHmac('sha256', cfg.secret).update(t + '.').update(body).digest('hex');
  expect((await billing.verifiedEvent(stripe, cfg, body, sign(ts))).id).toBe('evt_Test');
  await expect(billing.verifiedEvent(stripe, cfg, Buffer.from('{"id":"evt_Test","livemode":false}'), sign(ts))).rejects.toThrow('Invalid Stripe');
  await expect(billing.verifiedEvent(stripe, cfg, body, sign(ts - 600))).rejects.toThrow('Invalid Stripe');
});

test('supports independent Stripe mode selection per verified org without a global BYOK binding', async () => {
  delete process.env.MM_FREE_BYOK_ORG_ID;
  const other = { ...access, orgId: 'org_SecondSandboxFixture' };
  await db.prepare("INSERT INTO org_billing_modes (org_id,mode,updated_by) VALUES (?,'live','fixture')").run(other.orgId);
  const firstStripe = fake(), otherStripe = fake();
  try {
    expect(await billing.status(other, cfg)).toEqual({ enabled: false });
    await expect(billing.checkout(other, cfg, otherStripe, 'starter')).rejects.toMatchObject({ status: 404 });
    expect(otherStripe.calls).toEqual([]);
    expect(() => billing.assertExpectedOrg(access, other.orgId)).toThrow(/active organization changed/);
    expect(() => billing.assertExpectedOrg(access, access.orgId)).not.toThrow();
    expect(() => billing.assertExpectedOrg(access, undefined)).toThrow(/active organization changed/);
    await billing.checkout(access, cfg, firstStripe, 'starter');
    expect((await billing.status(access, cfg)).orgId).toBe(access.orgId);
    expect((await billing.status(access, cfg)).checkoutPending).toBe(true);
    await db.prepare("UPDATE org_billing_modes SET mode='sandbox' WHERE org_id=?").run(other.orgId);
    expect(await billing.status(other, cfg)).toMatchObject({ orgId: other.orgId, checkoutPending: false, subscription: null });
    firstStripe.complete();
    const event = firstStripe.event('crossOrg', 'checkout.session.completed');
    await expect(billing.handleEvent(firstStripe, cfg, {
      ...event, data: { object: { ...event.data.object, metadata: { ...event.data.object.metadata, mm_org: other.orgId } } },
    })).rejects.toMatchObject({ status: 409 });
    expect((await billing.status(other, cfg)).subscription).toBeNull();
    await expect(billing.handleEvent(firstStripe, cfg, { ...event, account: 'acct_Other' })).rejects.toMatchObject({ status: 400 });
    await billing.handleEvent(firstStripe, cfg, { ...event, account: 'acct_1UhMhoEl3cj1C8zh' });
    expect((await billing.status(access, cfg)).subscription?.status).toBe('active');
    expect((await billing.status(other, cfg)).subscription).toBeNull();
  } finally {
    await db.prepare('DELETE FROM org_billing_modes WHERE org_id=?').run(other.orgId);
  }
});

test('same-host production sandbox still requires distinct sandbox signing secret and exact origin', () => {
  expect(billing.config({ ...env, VERCEL_ENV: 'production' })).toBeNull();
  const hosted = { ...env, VERCEL_ENV: 'production', MM_STRIPE_SANDBOX_APP_ORIGIN: 'https://app.mentionmoth.com' };
  expect(billing.config(hosted)?.origin).toBe('https://app.mentionmoth.com');
  expect(billing.config({ ...hosted, STRIPE_LIVE_WEBHOOK_SECRET: env.STRIPE_SANDBOX_WEBHOOK_SECRET })).toBeNull();
});
