// Billing extension point (server side).
//
// The open-source app never talks to a payment processor. It asks the installed billing provider
// for limits, features, routes and schema, and falls back to the self-hosted default below:
// unlimited projects, no credits, no billing routes, and no billing UI.
//
// A provider is the npm package `mm-billing` (optional). It exports
//   createBillingProvider(host) -> BillingProvider
// and is created once per process with the host services below. See docs/extensions.md.
//
// @typedef {object} BillingProvider
// @property {string} id
// @property {{ projectLimit(plan: string): number | null, monthlyCredits?(plan: string): number | null, revenuePerCredit?(plan: string): number | null }} [entitlements]
//   What each organization plan allows. `null` means unlimited (projects) or none (credits).
//   revenuePerCredit: estimated USD earned per check credit on that plan (0 for free plans, null if unknown),
//   for the admin's AI request economics.
// @property {(ctx: { organizationId?: string | null }) => Record<string, boolean>} [features]
//   Feature flags sent to the client in /api/status (for example { billing: true }).
// @property {Record<string, RouteHandlers>} [routes] Handlers mounted under /api/billing/<path>.
// @property {Record<string, RouteHandlers>} [adminRoutes] Handlers mounted under /api/admin/billing/<path>.
//   A path segment written `:name` matches one segment and is passed as ctx.params.name.
// @property {Array<string | { sql: string, adoptsCoreVersion?: number }>} [migrations]
//   Run in order after the core migrations and tracked under the provider id.
//
// @typedef {Record<string, (req: Request, ctx: RouteContext) => Promise<Response>>} RouteHandlers  keyed by HTTP method
// @typedef {{ params: Record<string, string>, currentAccess: Function, organizationSession: Function }} RouteContext

const PACKAGE = 'mm-billing';

const selfHosted = Object.freeze({
  id: 'self-hosted',
  entitlements: Object.freeze({ projectLimit: () => null }),
});

// Core services a provider may use. Keep this surface small and stable: it is the contract
// the private package is written against.
function host() {
  const { AdminError, assertAdmin } = require('../adminAccess');
  return Object.freeze({
    db: require('../db'),
    freeQuota: require('../freeQuota'),
    admin: Object.freeze({ AdminError, assertAdmin }),
  });
}

function loadPackage() {
  if (process.env.MM_BILLING_PROVIDER === 'none') return null;
  try {
    return require(PACKAGE);
  } catch (e) {
    // Only "not installed" falls back. A provider that fails to load is a deploy error.
    if (e?.code === 'MODULE_NOT_FOUND' && String(e.message).includes(`'${PACKAGE}'`)) return null;
    throw e;
  }
}

let current;
/** @returns {BillingProvider} */
function billingProvider() {
  if (current) return current;
  const mod = loadPackage();
  const create = mod?.createBillingProvider ?? mod?.default?.createBillingProvider;
  current = typeof create === 'function' ? validate(create(host())) : selfHosted;
  return current;
}

function validate(provider) {
  if (!provider || typeof provider.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(provider.id)) {
    throw new Error('The billing provider must have an id of lowercase letters, digits and dashes.');
  }
  if (provider.entitlements && typeof provider.entitlements.projectLimit !== 'function') {
    throw new Error('The billing provider entitlements need a projectLimit(plan) function.');
  }
  return Object.freeze({ ...provider });
}

/** Test hook: install a provider (or null for the self-hosted default) for this process. */
function setBillingProvider(provider) {
  current = provider ? validate(provider) : selfHosted;
}

function projectLimit(plan) {
  const limit = billingProvider().entitlements?.projectLimit(plan);
  return Number.isSafeInteger(limit) && limit >= 0 ? limit : null;
}

/** Check credits a plan includes each month, or null when the provider grants none (self-hosted). */
function monthlyCredits(plan) {
  const credits = billingProvider().entitlements?.monthlyCredits?.(plan);
  return Number.isFinite(credits) && credits >= 0 ? credits : null;
}

function features(ctx = {}) {
  const out = billingProvider().features?.(ctx) ?? {};
  return Object.fromEntries(Object.entries(out).filter(([k, v]) => /^[a-zA-Z][a-zA-Z0-9]{0,40}$/.test(k) && typeof v === 'boolean'));
}

// Finds the handler for /api/<scope>/<path>, matching `:name` segments.
function matchRoute(scope, segments, method) {
  const table = billingProvider()[scope === 'admin' ? 'adminRoutes' : 'routes'] ?? {};
  for (const [pattern, handlers] of Object.entries(table)) {
    const parts = pattern.split('/');
    if (parts.length !== segments.length) continue;
    const params = {};
    if (!parts.every((p, i) => p.startsWith(':') ? ((params[p.slice(1)] = segments[i]), true) : p === segments[i])) continue;
    const handler = handlers[method];
    return handler ? { handler, params } : { handler: null, params, allowed: Object.keys(handlers) };
  }
  return null;
}

function schemaExtensions() {
  const p = billingProvider();
  return p.migrations?.length ? [{ name: p.id, migrations: p.migrations }] : [];
}

module.exports = { billingProvider, setBillingProvider, projectLimit, monthlyCredits, features, matchRoute, schemaExtensions, selfHosted };
