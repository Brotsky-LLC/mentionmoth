const { randomUUID } = require('node:crypto');
const { expect, test } = require('bun:test');
const db = require('../../../../lib/db');
const billing = require('../../server/stripeSandbox');

const owner = 'user_StripeOwnedSandboxOwner';
const member = 'user_StripeOwnedSandboxMember';
const a_user = 'user_StripeOtherOrgOwner';
const origin = 'https://app.mentionmoth.com';
const env = (org) => ({
  MM_STRIPE_SANDBOX_BROTSKY_ENABLED: 'true', MM_STRIPE_SANDBOX_BROTSKY_ORG_ID: org,
  MM_STRIPE_SANDBOX_APP_ORIGIN: origin, STRIPE_SANDBOX_SECRET_KEY: 'rk_test_fixture',
  STRIPE_SANDBOX_WEBHOOK_SECRET: 'whsec_fixture', STRIPE_SANDBOX_PORTAL_CONFIG_ID: 'bpc_Fixture',
});
const session = (userId) => ({ status: 200, userId, orgId: 'org_IgnoredClerkScope' });

function fake(cfg) {
  const logs = [];
  let s, sub, events = 0;
  const price = id => ({
    id, unit_amount: id === cfg.prices.agency ? 24900 : id === cfg.prices.team ? 9900 : 3900, livemode: false, active: true,
    currency: 'usd', type: 'recurring', billing_scheme: 'per_unit', recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
  });
  return {
    logs, prices: { retrieve: async (id) => price(id) },
    checkout: { sessions: {
      create: async (body, options) => {
        logs.push({ body, options });
        return s ||= {
          id: 'cs_test_OwnedFixture', mode: 'subscription', livemode: false, client_reference_id: body.client_reference_id,
          url: 'https://checkout.stripe.com/g/pay/cs_test_OwnedFixture#fixture', status: 'open', metadata: body.metadata, price: body.line_items[0].price,
        };
      },
      retrieve: async () => structuredClone(s),
    } },
    subscriptions: { retrieve: async () => structuredClone(sub) },
    billingPortal: {
      configurations: { retrieve: async (id, options) => ({
        id, active: true, livemode: false,
        features: {
          customer_update: { enabled: false },
          subscription_update: { enabled: true,
            ...(options?.expand?.includes('features.subscription_update.products') && {
              products: Object.values(cfg.prices).map(price => ({ prices: [price] })),
            }),
          },
        },
      }) },
      sessions: { create: async (params) => {
        logs.push({ portal: params });
        return { customer: params.customer, livemode: false, url: params.flow_data
          ? 'https://billing.stripe.com/p/session/test_owned' : 'https://billing.stripe.com/p/session?secret=test_fixture' };
      } },
    },
    complete() {
      Object.assign(s, { status: 'complete', customer: 'cus_OwnedFixture', subscription: 'sub_OwnedFixture' });
      sub = { id: s.subscription, customer: s.customer, livemode: false, status: 'active', cancel_at_period_end: false,
        metadata: s.metadata, items: { has_more: false, data: [{ id: 'si_OwnedFixture', quantity: 1, price: price(s.price) }] } };
    },
    setStatus(status) { sub.status = status; },
    subscriptionEvent(type = 'customer.subscription.updated') {
      return { id: 'evt_OwnedFixture' + (++events), livemode: false, type, data: { object: structuredClone(sub) } };
    },
    event() { return { id: 'evt_OwnedFixture' + (++events), livemode: false, type: 'checkout.session.completed', data: { object: structuredClone(s) } }; },
  };
}

async function setup(work) {
  const id = randomUUID();
  await db.tx(async () => {
    for (const [org, slug, who] of [[id, 'brotsky', owner], [randomUUID(), 'aegis-fixture', a_user]]) {
      await db.prepare('INSERT INTO owned_organizations (id,name,slug,project_plan) VALUES (?,?,?,?)').run(org, slug, slug, 'starter');
      await db.prepare("INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,'owner')").run(org, who);
    }
    await db.prepare("INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,'member')").run(id, member);
    try { await work(id); }
    finally {
      await db.prepare("DELETE FROM stripe_sandbox_events WHERE id LIKE 'evt_OwnedFixture%'").run();
      await db.prepare('DELETE FROM stripe_sandbox_accounts WHERE org_id=?').run('owned_' + id);
      await db.prepare('DELETE FROM stripe_sandbox_attempts WHERE org_id=?').run('owned_' + id);
      await db.prepare('DELETE FROM org_billing_modes WHERE org_id=?').run('owned_' + id);
      await db.prepare("DELETE FROM owned_organizations WHERE slug=ANY(?::text[])").run(['brotsky', 'aegis-fixture']);
    }
  });
}

test('owned sandbox is separately default-off, UUID-bound, on the correct account mode, with versioned paid plans', () => {
  const settings = env(randomUUID());
  expect(billing.config(settings)).toBeNull();
  expect(billing.ownedConfig({ ...settings, MM_STRIPE_SANDBOX_BROTSKY_ENABLED: undefined })).toBeNull();
  expect(billing.ownedConfig({ ...settings, MM_STRIPE_SANDBOX_BROTSKY_ORG_ID: 'brotsky' })).toBeNull();
  expect(billing.ownedConfig({ ...settings, STRIPE_SANDBOX_SECRET_KEY: 'sk_live_fixture' })).toBeNull();
  expect(billing.ownedConfig({ ...settings, STRIPE_LIVE_WEBHOOK_SECRET: settings.STRIPE_SANDBOX_WEBHOOK_SECRET })).toBeNull();
  expect(billing.ownedConfig(settings).prices).toEqual({
    starter: 'price_1UhMkIEl3cj1C8zhJWPsshgs', team: 'price_1UhMknEl3cj1C8zhcMJabf5C',
    agency: 'price_1UhbjDEl3cj1C8zhOZeblhZA',
  });
  expect(billing.webhookConfig(settings)).toMatchObject({ legacy: null, owned: expect.objectContaining({ ownedOrganizationId: settings.MM_STRIPE_SANDBOX_BROTSKY_ORG_ID }) });
});

test('only the verified bound Brotsky membership can read, and only a fresh owner can write', async () => setup(async id => {
  const cfg = billing.ownedConfig(env(id));
  await expect(billing.ownedAccess({ status: 401 }, cfg, 'brotsky')).rejects.toMatchObject({ status: 401 });
  await expect(billing.ownedAccess(session(a_user), cfg, 'brotsky')).rejects.toMatchObject({ status: 404 });
  await expect(billing.ownedAccess(session(a_user), cfg, 'aegis-fixture')).rejects.toMatchObject({ status: 404 });
  const wrongId = (await db.prepare("SELECT id FROM owned_organizations WHERE slug='aegis-fixture'").get()).id;
  await expect(billing.ownedAccess(session(owner), billing.ownedConfig(env(wrongId)), 'brotsky')).rejects.toMatchObject({ status: 404 });
  const basic = await billing.ownedAccess(session(member), cfg, 'brotsky');
  expect(await billing.status(basic, cfg)).toMatchObject({ enabled: true, orgSlug: 'brotsky', canManage: false, canPortal: false });
  const stripe = fake(cfg);
  await expect(billing.checkout(basic, cfg, stripe, 'starter')).rejects.toMatchObject({ status: 403 });
  await expect(billing.portal(basic, cfg, stripe)).rejects.toMatchObject({ status: 403 });
  const formerly = await billing.ownedAccess(session(owner), cfg, 'brotsky');
  await db.prepare("UPDATE owned_organization_members SET role='member' WHERE organization_id=? AND auth_user_id=?").run(id, owner);
  expect(await billing.status(formerly, cfg)).toMatchObject({ canManage: false });
  await expect(billing.checkout(formerly, cfg, stripe, 'starter')).rejects.toMatchObject({ status: 403 });
  await expect(billing.portal(formerly, cfg, stripe)).rejects.toMatchObject({ status: 403 });
  expect(stripe.logs).toEqual([]);
  expect(await db.prepare('SELECT 1 FROM org_billing_modes WHERE org_id=?').get('owned_' + id)).toBeUndefined();
}));

test('Agency test checkout and test portal return to the same owned org and change its plan like a live subscription', async () => setup(async id => {
  const settings = env(id), cfg = billing.ownedConfig(settings);
  const access = await billing.ownedAccess(session(owner), cfg, 'brotsky');
  const stripe = fake(cfg);
  const wanted = origin + '/app?org=brotsky#/plans';
  expect(await billing.checkout(access, cfg, stripe, 'agency')).toEqual({ url: 'https://checkout.stripe.com/g/pay/cs_test_OwnedFixture#fixture' });
  expect(await billing.checkout(access, cfg, stripe, 'agency')).toEqual({ url: 'https://checkout.stripe.com/g/pay/cs_test_OwnedFixture#fixture' });
  expect(stripe.logs).toHaveLength(1);
  expect(stripe.logs[0]).toMatchObject({ body: { line_items: [{ price: cfg.prices.agency, quantity: 1 }],
    client_reference_id: 'owned_' + id, metadata: { mm_flow: 'mentionmoth-owned-sandbox-subscription-v1' },
    success_url: wanted, cancel_url: wanted } });
  const pending = await billing.status(access, cfg);
  expect(pending).toMatchObject({ canManage: true, canPortal: false, pendingPlan: 'agency', availablePlans: ['starter', 'team', 'agency'] });
  expect(pending.orgId).toBeUndefined();
  stripe.complete();
  const evt = stripe.event();
  await expect(billing.handleRoutedEvent(stripe, billing.webhookConfig(settings), { ...evt, livemode: true })).rejects.toMatchObject({ status: 400 });
  await expect(billing.handleRoutedEvent(stripe, billing.webhookConfig(settings), { ...evt, account: 'acct_other' })).rejects.toMatchObject({ status: 400 });
  await billing.handleRoutedEvent(stripe, billing.webhookConfig(settings), evt);
  expect(await billing.status(access, cfg)).toMatchObject({ canPortal: true, subscription: { plan: 'agency', status: 'active', testCredits: null, testProjects: null } });
  // The test subscription sets Brotsky's real plan (raised from its manual Starter plan) and records who changed it.
  expect(await db.prepare('SELECT project_plan FROM owned_organizations WHERE id=?').get(id)).toEqual({ project_plan: 'agency' });
  expect(await db.prepare('SELECT actor_auth_user_id, prior_plan, new_plan FROM owned_organization_project_plan_changes WHERE organization_id=?').all(id))
    .toEqual([{ actor_auth_user_id: 'stripe:sandbox-subscription', prior_plan: 'starter', new_plan: 'agency' }]);
  expect(await billing.portal(access, cfg, stripe)).toEqual({ url: 'https://billing.stripe.com/p/session?secret=test_fixture' });
  expect(stripe.logs.at(-1)).toEqual({ portal: { customer: 'cus_OwnedFixture', configuration: cfg.portal, return_url: wanted } });
  // Switching plans opens Stripe's confirmation page for the exact catalog price.
  await billing.portal(access, cfg, stripe, 'team');
  expect(stripe.logs.at(-1).portal.flow_data).toEqual({ type: 'subscription_update_confirm',
    subscription_update_confirm: { subscription: 'sub_OwnedFixture', items: [{ id: 'si_OwnedFixture', price: cfg.prices.team, quantity: 1 }] },
    after_completion: { type: 'redirect', redirect: { return_url: wanted } } });
  await expect(billing.portal(access, cfg, stripe, 'agency')).rejects.toMatchObject({ status: 409 });
  await expect(billing.portal(access, cfg, stripe, 'enterprise')).rejects.toMatchObject({ status: 400 });
  // Canceling the test subscription returns the org to Free, since Stripe set its current plan.
  stripe.setStatus('canceled');
  await billing.handleRoutedEvent(stripe, billing.webhookConfig(settings), stripe.subscriptionEvent('customer.subscription.deleted'));
  expect(await db.prepare('SELECT project_plan FROM owned_organizations WHERE id=?').get(id)).toEqual({ project_plan: 'free' });
}));
