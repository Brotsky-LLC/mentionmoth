import type { NextConfig } from 'next';
import { withWorkflow } from 'workflow/next';

const config: NextConfig = {
  // Server code in lib/ uses pg; keep it as a real Node dependency rather than bundling it.
  serverExternalPackages: ['pg'],
  // The Brotsky packages ship TypeScript sources.
  transpilePackages: ['@brotskyllc/prompt-this-spot', '@brotskyllc/react-data-table'],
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
