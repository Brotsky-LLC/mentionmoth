const { randomUUID } = require('node:crypto');
const { afterAll, expect, test } = require('bun:test');
const { db } = require('./helpers');
const { liveAccount, liveConfiguration, livePlans, livePlanPriceMatches } = require('../../lib/stripeLiveOrgConfig');
const { admitsPaidProviderRequests } = require('../../lib/paidCreditAdmission');
const { verifiedLiveBillingMembership } = require('../../lib/stripeLiveOwnedScope');
const { assertLiveCheckoutOrigin, startLiveOrganizationCheckout, verifiedLiveCheckoutUrl } = require('../../lib/stripeLiveOrgCheckout');
const route = require('../../app/api/billing/live/organization/route');
const orgId = randomUUID(), otherId = randomUUID();
const owner = { status: 200, userId: 'user_LiveOwner' };
const outsider = { status: 200, userId: 'user_LiveOutsider' };
const member = { status: 200, userId: 'user_LiveMember' };
const env = { MM_STRIPE_LIVE_SUBSCRIPTIONS: 'true', MM_STRIPE_LIVE_AEGIS_ORG_ID: orgId,
  STRIPE_LIVE_SECRET_KEY: 'rk_live_fixture_only', STRIPE_LIVE_WEBHOOK_SECRET: 'whsec_fixture_only',
  VERCEL_ENV: 'production' };
const cfg = liveConfiguration(env);

function priceFixture(plan = 'starter') {
  const p = livePlans[plan];
  return { id: p.price, active: true, livemode: true, currency: 'usd', unit_amount: p.cents, type: 'recurring',
    recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' }, billing_scheme: 'per_unit',
    product: { id: p.product, active: true, livemode: true,
      metadata: { mm_projects: String(p.projects), mm_monthly_check_credits: String(p.credits) } } };
}
async function setup() {
  for (const [id, slug] of [[orgId, 'aegis'], [otherId, 'brotsky-fixture']]) {
    await db.prepare('INSERT INTO owned_organizations(id,name,slug) VALUES (?,?,?)').run(id, slug, slug);
    await db.prepare("INSERT INTO org_billing_modes (org_id,mode,updated_by) VALUES (?,'live','fixture')").run(id);
  }
  for (const [id, userId, role] of [[orgId, owner.userId, 'owner'], [orgId, member.userId, 'admin'], [otherId, outsider.userId, 'owner']]) {
    await db.prepare('INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,?)').run(id, userId, role);
  }
}
afterAll(async () => {
  await db.prepare('DELETE FROM stripe_owned_live_checkout_attempts WHERE organization_id=?').run(orgId);
  await db.prepare('DELETE FROM org_billing_modes WHERE org_id IN (?,?)').run(orgId, otherId);
  await db.prepare('DELETE FROM owned_organizations WHERE id IN (?,?)').run(orgId, otherId);
});

test('live checkout is default-off and uses only an exact production live key and separate signing secret', async () => {
  expect(liveConfiguration({})).toBeNull();
  expect(cfg?.orgId).toBe(orgId);
  for (const patch of [{ VERCEL_ENV: 'preview' }, { STRIPE_LIVE_SECRET_KEY: 'sk_test_fixture_only' },
    { MM_STRIPE_LIVE_AEGIS_ORG_ID: 'aegis' }, { STRIPE_SANDBOX_WEBHOOK_SECRET: env.STRIPE_LIVE_WEBHOOK_SECRET }]) {
    expect(liveConfiguration({ ...env, ...patch })).toBeNull();
  }
  expect(admitsPaidProviderRequests()).toBe(false);
  expect((await route.POST(new Request('https://app.mentionmoth.com/api/billing/live/organization?org=aegis', { method: 'POST' }))).status).toBe(503);
  expect(() => assertLiveCheckoutOrigin(new Request('https://app.mentionmoth.com', {
    headers: { origin: 'https://unrelated.example', 'content-type': 'application/json' },
  }), cfg)).toThrow();
});

test('only the canonical live USD monthly price and product allotments are accepted; Agency remains blocked', () => {
  expect(livePlanPriceMatches('starter', priceFixture())).toBe(true);
  expect(livePlanPriceMatches('team', priceFixture('team'))).toBe(true);
  expect(livePlanPriceMatches('agency', priceFixture('agency'))).toBe(false);
  expect(livePlanPriceMatches('starter', { ...priceFixture(), livemode: false })).toBe(false);
  expect(livePlanPriceMatches('starter', priceFixture('team'))).toBe(false);
  expect(livePlanPriceMatches('team', { ...priceFixture('team'), product: { ...priceFixture('team').product, metadata: { mm_projects: '5' } } })).toBe(false);
});

test('only a verified AEGIS owner can start a live session; concurrent retries reuse one persisted reservation and Stripe key', async () => {
  await setup();
  expect(await verifiedLiveBillingMembership(outsider, 'aegis', cfg)).toBeNull();
  expect(await verifiedLiveBillingMembership(owner, 'brotsky', cfg)).toBeNull();
  expect(await verifiedLiveBillingMembership(member, 'aegis', cfg)).toMatchObject({ role: 'admin' });
  let s; const creates = [];
  const stripe = { accounts: { retrieve: async () => ({ id: liveAccount }) }, prices: { retrieve: async () => priceFixture() },
    checkout: { sessions: { create: async (body, options) => {
      creates.push({ body, options });
      return s ||= { id: 'cs_live_testStub', livemode: true, mode: 'subscription', status: 'open',
        client_reference_id: body.client_reference_id, metadata: body.metadata, url: 'https://checkout.stripe.com/c/pay/cs_live_testStub' };
    }, retrieve: async () => s } } };
  const args = { session: owner, slug: 'aegis', plan: 'starter', cfg, stripe, paidAdmissionReady: true };
  for (const patch of [{ session: outsider }, { session: member }, { paidAdmissionReady: false }, { slug: 'brotsky' }, { plan: 'agency' }]) {
    await expect(startLiveOrganizationCheckout({ ...args, ...patch })).rejects.toThrow();
  }
  expect(creates).toHaveLength(0);
  const [first, second] = await Promise.all([startLiveOrganizationCheckout(args), startLiveOrganizationCheckout(args)]);
  expect(first).toEqual(second);
  const attempts = await db.prepare('SELECT * FROM stripe_owned_live_checkout_attempts WHERE organization_id=?').all(orgId);
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toMatchObject({ checkout_id: s.id, state: 'open' });
  expect(new Set(creates.map(c => c.options.idempotencyKey)).size).toBe(1);
  expect(creates[0].body).toMatchObject({ client_reference_id: orgId, success_url: 'https://app.mentionmoth.com/app?org=aegis#/plans',
    line_items: [{ price: livePlans.starter.price, quantity: 1 }], subscription_data: { metadata: { mm_owned_org: orgId } } });
  expect(() => verifiedLiveCheckoutUrl({ ...s, url: 'https://checkout.stripe.com@other.example/c/pay/fake' }, attempts[0])).toThrow();
  expect(() => verifiedLiveCheckoutUrl({ ...s, livemode: false }, attempts[0])).toThrow();
});
