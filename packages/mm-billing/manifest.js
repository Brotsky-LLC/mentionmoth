// Static facts the app needs before any provider code loads (for example in proxy.ts).
// Keep this file free of imports.
module.exports = {
  id: 'mm-billing',
  // Exact paths that skip the sign-in gate. Each one verifies a Stripe signature over the raw body.
  publicPaths: ['/api/billing/sandbox/webhook', '/api/billing/live/webhook'],
  // The app page (#/<section> in an organization) that limit notices link to for upgrades.
  upgradeSection: 'plans',
};
