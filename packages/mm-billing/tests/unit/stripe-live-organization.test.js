const { randomUUID } = require('node:crypto');
const { afterAll, expect, test } = require('bun:test');
const { db } = require('../../../../tests/unit/helpers');
const { liveAccount, liveConfiguration, livePlans, livePlanPriceMatches } = require('../../server/stripeLiveOrgConfig');
const { admitsPaidProviderRequests } = require('../../server/paidCreditAdmission');
const { verifiedLiveBillingMembership } = require('../../server/stripeLiveOwnedScope');
const { assertLiveCheckoutOrigin, startLiveOrganizationCheckout, verifiedLiveCheckoutUrl } = require('../../server/stripeLiveOrgCheckout');
const route = require('../../server/routes/liveOrganization');
const orgId = randomUUID(), otherId = randomUUID();
const owner = { status: 200, userId: 'user_LiveOwner' };
const outsider = { status: 200, userId: 'user_LiveOutsider' };
const member = { status: 200, userId: 'user_LiveMember' };
const env = { STRIPE_LIVE_SECRET_KEY: 'rk_live_fixture_only', STRIPE_LIVE_WEBHOOK_SECRET: 'whsec_fixture_only',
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
    // No billing-mode row: the pilot organization is found by its hardcoded slug.
    await db.prepare('INSERT INTO owned_organizations(id,name,slug) VALUES (?,?,?)').run(id, slug, slug);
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

test('live billing needs only the two production Stripe secrets; everything else is hardcoded', async () => {
  expect(liveConfiguration({})).toBeNull();
  expect(cfg).toEqual({ key: env.STRIPE_LIVE_SECRET_KEY, secret: env.STRIPE_LIVE_WEBHOOK_SECRET, origin: 'https://app.mentionmoth.com' });
  for (const patch of [{ VERCEL_ENV: 'preview' }, { STRIPE_LIVE_SECRET_KEY: 'sk_test_fixture_only' }, { STRIPE_LIVE_WEBHOOK_SECRET: undefined },
    { STRIPE_SANDBOX_WEBHOOK_SECRET: env.STRIPE_LIVE_WEBHOOK_SECRET }]) {
    expect(liveConfiguration({ ...env, ...patch })).toBeNull();
  }
  expect(admitsPaidProviderRequests()).toBe(false);
  expect((await route.POST(new Request('https://app.mentionmoth.com/api/billing/live/organization?org=aegis', { method: 'POST' }), {})).status).toBe(503);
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
        client_reference_id: body.client_reference_id, metadata: body.metadata, url: 'https://checkout.stripe.com/g/pay/cs_live_testStub' };
    }, retrieve: async () => s } } };
  const args = { session: owner, slug: 'aegis', plan: 'starter', cfg, stripe, paidAdmissionReady: true };
  for (const patch of [{ session: outsider }, { session: member }, { paidAdmissionReady: false }, { slug: 'brotsky' }, { plan: 'agency' }]) {
    await expect(startLiveOrganizationCheckout({ ...args, ...patch })).rejects.toThrow();
  }
  expect(creates).toHaveLength(0);
  const [first, second] = await Promise.all([startLiveOrganizationCheckout(args), startLiveOrganizationCheckout(args)]);
  expect(first).toEqual(second);
  expect(first.url).toBe(s.url);
  const attempts = await db.prepare('SELECT * FROM stripe_owned_live_checkout_attempts WHERE organization_id=?').all(orgId);
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toMatchObject({ checkout_id: s.id, state: 'open' });
  expect(new Set(creates.map(c => c.options.idempotencyKey)).size).toBe(1);
  expect(creates[0].body).toMatchObject({ client_reference_id: orgId, success_url: 'https://app.mentionmoth.com/app?org=aegis#/plans',
    line_items: [{ price: livePlans.starter.price, quantity: 1 }], subscription_data: { metadata: { mm_owned_org: orgId } } });
  expect(() => verifiedLiveCheckoutUrl({ ...s, url: 'https://checkout.stripe.com@other.example/c/pay/fake' }, attempts[0])).toThrow();
  expect(() => verifiedLiveCheckoutUrl({ ...s, livemode: false }, attempts[0])).toThrow();
  for (const prefix of ['c', 'g']) {
    const url = `https://checkout.stripe.com/${prefix}/pay/${s.id}?locale=en#payment`;
    expect(verifiedLiveCheckoutUrl({ ...s, url }, attempts[0])).toBe(url);
    for (const id of ['cs_live_otherSession', 'cs_test_otherSession']) {
      expect(() => verifiedLiveCheckoutUrl({ ...s, url: url.replace(s.id, id) }, attempts[0])).toThrow();
    }
  }
});
