// Stand-in for the optional `mm-billing` package when it is not installed (next.config.ts aliases
// to it). The app then uses the self-hosted defaults in lib/extensions/billing.js.
module.exports = { publicPaths: [], upgradeSection: null };
