// When the optional `mm-billing` package is not installed, its entry points resolve to these empty
// stand-ins, so bundlers and test runners still build the app (self-hosted). Used by
// next.config.ts, the bun test preload and the Playwright fixture builds.
const path = require('node:path');
const { createRequire } = require('node:module');

const root = path.join(__dirname, '..', '..');

function billingInstalled() {
  if (process.env.MM_BILLING_PROVIDER === 'none') return false;
  try {
    createRequire(path.join(root, 'package.json')).resolve('mm-billing/package.json');
    return true;
  } catch {
    return false;
  }
}

/** Module name → stand-in file (relative to the app root), or {} when mm-billing is installed. */
function billingStandIns() {
  return billingInstalled() ? {} : {
    'mm-billing': './lib/extensions/none.js',
    'mm-billing/manifest': './lib/extensions/none.js',
    'mm-billing/client': './src/extensions/none.ts',
  };
}

/** The same map with absolute paths, for tools that need them. */
const absoluteBillingStandIns = () => Object.fromEntries(Object.entries(billingStandIns()).map(([k, v]) => [k, path.join(root, v)]));

module.exports = { billingInstalled, billingStandIns, absoluteBillingStandIns };
