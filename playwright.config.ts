import { defineConfig, devices } from '@playwright/test';

const PORT = process.env.E2E_PORT || '3838';
// Share the throwaway database name with the web server and the MCP fixture test.
process.env.E2E_DB_NAME ||= `aqt_e2e_${process.pid}_${Date.now().toString(36)}`;

// Uses your installed Google Chrome (no browser download needed).
// Set PW_CHROME_PATH to point at a specific Chrome/Chromium binary.
export default defineConfig({
  testDir: './tests/e2e',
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
  projects: [{
    name: 'chrome',
    use: {
      ...devices['Desktop Chrome'],
      viewport: { width: 1440, height: 900 },
      ...(process.env.PW_CHROME_PATH ? { launchOptions: { executablePath: process.env.PW_CHROME_PATH } } : { channel: 'chrome' }),
    },
  }],
  webServer: {
    command: 'node tests/e2e/serve.js',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: { E2E_PORT: PORT },
  },
});
