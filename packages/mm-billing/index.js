// mm-billing: MentionMoth's Stripe subscriptions, as a billing provider for the app's extension
// point (lib/extensions/billing.js in the app). Everything Stripe-specific lives in this package.
const host = require('./server/host');
const { entitlements } = require('./server/plans');
const { id } = require('./manifest');

// Route modules are TypeScript and load only when a request reaches them, so plain Node
// processes (the tracker, migrations) can create the provider.
const lazy = (load, methods) => Object.fromEntries(methods.map((m) => [m, (req, ctx) => load()[m](req, ctx)]));

function createBillingProvider(services) {
  host.install(services);
  return {
    id,
    entitlements,
    features: () => ({ billing: true, creditBalance: true }),
    migrations: require('./server/schema'),
    routes: {
      sandbox: lazy(() => require('./server/routes/sandbox'), ['GET', 'POST']),
      'sandbox/organization': lazy(() => require('./server/routes/sandboxOrganization'), ['GET', 'POST']),
      'sandbox/webhook': lazy(() => require('./server/routes/sandboxWebhook'), ['POST']),
      'live/organization': lazy(() => require('./server/routes/liveOrganization'), ['GET', 'POST']),
      'live/webhook': lazy(() => require('./server/routes/liveWebhook'), ['POST']),
    },
    adminRoutes: {
      organizations: lazy(() => require('./server/routes/adminOrganizations'), ['GET', 'PUT']),
      'organizations/:id': lazy(() => require('./server/routes/adminOrganization'), ['GET']),
    },
  };
}

module.exports = { createBillingProvider };
