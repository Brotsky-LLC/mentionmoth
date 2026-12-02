import type { NextConfig } from 'next';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withWorkflow } from 'workflow/next';

// The billing provider is the optional `mm-billing` package (lib/extensions/billing.js). When it
// is not installed, its entry points resolve to empty stand-ins so self-hosted builds still compile.
const { billingInstalled, billingStandIns: standIns } = createRequire(path.join(process.cwd(), 'package.json'))('./lib/extensions/standIns.js');
const billingStandIns: Record<string, string> = standIns();
// A deploy that fetched the private package must never ship without it (scripts/fetch-billing.mjs).
if (process.env.MM_BILLING_GITHUB_TOKEN && process.env.MM_BILLING_PROVIDER !== 'none' && !billingInstalled()) {
  throw new Error('MM_BILLING_GITHUB_TOKEN is set but mm-billing is not installed (node_modules/mm-billing is missing). Refusing to build without billing.');
}
console.log(`Billing provider: ${billingInstalled() ? 'mm-billing' : 'none (self-hosted)'}`);

const config: NextConfig = {
  // Server code in lib/ uses pg; keep it as a real Node dependency rather than bundling it.
  serverExternalPackages: ['pg'],
  // The Brotsky packages and the billing provider ship TypeScript sources.
  transpilePackages: ['@brotskyllc/prompt-this-spot', '@brotskyllc/react-data-table', ...(billingInstalled() ? ['mm-billing'] : [])],
  turbopack: { resolveAlias: billingStandIns },
  webpack(webpackConfig) {
    for (const [name, target] of Object.entries(billingStandIns)) {
      webpackConfig.resolve.alias[name + '$'] = path.join(process.cwd(), target);
    }
    return webpackConfig;
  },
  // Type checking runs separately (npm run typecheck).
  typescript: { ignoreBuildErrors: true },
  poweredByHeader: false,
  async headers() {
    return [{
      source: '/s/answer/:token',
      headers: [
        { key: 'Cache-Control', value: 'private, no-store, max-age=0' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
      ],
    }];
  },
  // Dev server is opened as localhost or 127.0.0.1 (old bookmarks, tests).
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  // Lets the e2e suite run its own dev server next to yours without sharing build output.
  distDir: process.env.NEXT_DIST_DIR || '.next',
};

// Durable runs (workflows/run-answers.ts): one step per answer, so no run depends on one function's time limit.
export default withWorkflow(config);
