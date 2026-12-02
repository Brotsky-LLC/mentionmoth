import { defineConfig, devices } from '@playwright/test';

const PORT = process.env.E2E_PORT || '3838';
// Share the throwaway database name with the web server and the MCP fixture test.
process.env.E2E_DB_NAME ||= `aqt_e2e_${process.pid}_${Date.now().toString(36)}`;
// A second app runs without the billing provider (MM_BILLING_PROVIDER=none), as a self-hosted
// install would, for tests/e2e/self-hosted.spec.ts. Two dev servers are slow, so it only starts
// with E2E_SELF_HOSTED=1 (npm run test:e2e:self-hosted).
const SELF_HOSTED_PORT = process.env.E2E_SELF_HOSTED_PORT || '3839';
const selfHosted = process.env.E2E_SELF_HOSTED === '1';
const chrome = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1440, height: 900 },
  ...(process.env.PW_CHROME_PATH ? { launchOptions: { executablePath: process.env.PW_CHROME_PATH } } : { channel: 'chrome' as const }),
};

// Uses your installed Google Chrome (no browser download needed).
// Set PW_CHROME_PATH to point at a specific Chrome/Chromium binary.
export default defineConfig({
  // App tests, plus the billing provider's own tests (packages/mm-billing/tests/e2e).
  testDir: '.',
  testMatch: ['tests/e2e/**/*.spec.ts', 'packages/*/tests/e2e/**/*.spec.ts'],
  testIgnore: ['**/node_modules/**'],
  globalSetup: './tests/e2e/warmup.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chrome', testIgnore: ['**/node_modules/**', '**/self-hosted.spec.ts'], use: chrome },
    ...(selfHosted ? [{ name: 'self-hosted', testMatch: 'tests/e2e/self-hosted.spec.ts', use: { ...chrome, baseURL: `http://127.0.0.1:${SELF_HOSTED_PORT}` } }] : []),
  ],
  webServer: [{
    command: 'node tests/e2e/serve.js',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: { E2E_PORT: PORT },
  }, ...(selfHosted ? [{
    command: 'node tests/e2e/serve.js',
    url: `http://127.0.0.1:${SELF_HOSTED_PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: {
      E2E_PORT: SELF_HOSTED_PORT, E2E_MOCK_PORT: '4997', E2E_DIST_DIR: '.next-e2e-self-hosted', MM_BILLING_PROVIDER: 'none',
      E2E_DB_NAME: process.env.E2E_DB_NAME.replace(/_([a-z0-9]+)$/, '_$1s'),
    },
  }] : [])],
});
