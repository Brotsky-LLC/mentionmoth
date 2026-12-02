// mm-billing as the app sees it through the billing extension point.
const { expect, test } = require('bun:test');
const { db } = require('../../../../tests/unit/helpers');
const billing = require('../../../../lib/extensions/billing');
const { publicPaths } = require('../../../../lib/extensions/manifest');
const manifest = require('../../manifest');

test('the app loads mm-billing as its billing provider', () => {
  expect(billing.billingProvider().id).toBe('mm-billing');
  expect(billing.features()).toEqual({ billing: true, creditBalance: true });
});

test('plan limits match the published plans', () => {
  expect(['free', 'starter', 'team', 'agency'].map(billing.projectLimit)).toEqual([1, 3, 10, null]);
  const { entitlements } = billing.billingProvider();
  expect(['free', 'starter', 'team', 'agency'].map(entitlements.monthlyCredits)).toEqual([null, 400, 1000, null]);
  expect(entitlements.projectLimit('unknown')).toBe(0);
});

test('billing keeps its existing URLs and only the two Stripe webhooks skip sign-in', () => {
  for (const [scope, path, method] of [
    ['billing', 'sandbox', 'GET'], ['billing', 'sandbox', 'POST'],
    ['billing', 'sandbox/organization', 'GET'], ['billing', 'sandbox/organization', 'POST'],
    ['billing', 'sandbox/webhook', 'POST'],
    ['billing', 'live/organization', 'GET'], ['billing', 'live/organization', 'POST'],
    ['billing', 'live/webhook', 'POST'],
    ['admin', 'organizations', 'GET'], ['admin', 'organizations', 'PUT'], ['admin', 'organizations/org_1', 'GET'],
  ]) expect(typeof billing.matchRoute(scope, path.split('/'), method)?.handler).toBe('function');
  expect(billing.matchRoute('billing', ['sandbox', 'webhook'], 'GET')?.handler).toBeNull();
  expect(publicPaths).toEqual(['/api/billing/sandbox/webhook', '/api/billing/live/webhook']);
  expect(publicPaths).toEqual(manifest.publicPaths);
});

test('a new database gets the billing tables from mm-billing, not from the core migrations', async () => {
  const core = (await db.prepare('SELECT version FROM schema_migrations WHERE version IN (13,17,19,27,28,29)').all()).map((r) => r.version);
  expect(core).toEqual([]);
  const own = (await db.prepare("SELECT version FROM extension_migrations WHERE extension='mm-billing' ORDER BY version").all()).map((r) => r.version);
  expect(own).toEqual([1, 2, 3, 4, 5, 6]);
  for (const table of ['org_billing_modes', 'stripe_sandbox_accounts', 'stripe_live_webhook_receipts', 'stripe_owned_live_subscriptions']) {
    expect(await db.prepare('SELECT to_regclass(?) AS t').get(table)).toEqual({ t: table });
  }
  expect(require('../../server/schema').map((m) => m.adoptsCoreVersion)).toEqual([13, 17, 19, 27, 28, 29]);
});
