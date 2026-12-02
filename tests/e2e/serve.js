// Playwright webServer: boots the fake OpenRouter + the app on a fresh temp DB.
// Never touches data/tracker.db or the real OpenRouter API.
const { spawn, execSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const PORT = process.env.E2E_PORT || '3838';
const MOCK_PORT = process.env.E2E_MOCK_PORT || '4998';

const pg = require('pg');
const admin = process.env.TEST_DATABASE_URL || 'postgres://mentionmoth:mentionmoth@127.0.0.1:5433/postgres';
const dbName = process.env.E2E_DB_NAME || `aqt_e2e_${process.pid}_${Date.now().toString(36)}`;
if (!/^aqt_e2e_\d+_[a-z0-9]+$/.test(dbName)) throw new Error('Invalid e2e database name');
const dbUrl = Object.assign(new URL(admin), { pathname: `/${dbName}` }).toString();
const adminQuery = async (sql) => { const c = new pg.Client({ connectionString: admin }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };

// Playwright may kill this process before cleanup runs, so each start also drops e2e databases left by earlier runs.
async function dropStale() {
  const c = new pg.Client({ connectionString: admin }); await c.connect();
  try {
    const { rows } = await c.query(`SELECT datname FROM pg_database WHERE datname LIKE 'aqt\\_e2e\\_%'`);
    for (const { datname } of rows) {
      const born = parseInt(datname.split('_').pop(), 36);
      if (Date.now() - born > 10 * 60 * 1000) await c.query(`DROP DATABASE IF EXISTS ${datname} WITH (FORCE)`).catch(() => {});
    }
  } finally { await c.end(); }
}

(async () => {
await dropStale();
await adminQuery(`CREATE DATABASE ${dbName}`);
const env = {
  ...process.env,
  MOCK_PORT,
  PORT,
  DATABASE_URL: dbUrl,
  DATABASE_URL_UNPOOLED: dbUrl,
  MM_MCP_ENABLED: 'true',
  MM_MCP_WRITE_ENABLED: 'true',
  OPENROUTER_BASE_URL: `http://127.0.0.1:${MOCK_PORT}/api/v1`,
  OPENROUTER_API_KEY: 'test-key',
  DISABLE_SCHEDULER: '1',
  CRON_SECRET: 'e2e-cron-secret',
  VERCEL_DEPLOYMENT_ID: '',
  VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40),
  // Dedicated test signature only; never inherit a real Stripe signing secret.
  STRIPE_LIVE_WEBHOOK_SECRET: 'whsec_playwright_fixture_only',
  PROJECT_ICON_TEST_BASE: `http://127.0.0.1:${MOCK_PORT}/site`,
  SITE_FETCH_BASE: `http://127.0.0.1:${MOCK_PORT}/site`,
  // Fake Tavily search. Settings → Web search still defaults to OpenRouter.
  TAVILY_BASE_URL: `http://127.0.0.1:${MOCK_PORT}/tavily`,
  TAVILY_API_KEY: 'tvly-test',
};
const kids = [
  spawn(process.execPath, [path.join(root, 'tests', 'mock-openrouter.js')], { env, stdio: 'inherit' }),
  spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'dev', '-p', PORT], { env: { ...env, NEXT_DIST_DIR: process.env.E2E_DIST_DIR || '.next-e2e' }, stdio: 'inherit', cwd: root }),
];
let stopping = false;
const stop = async () => {
  if (stopping) return; stopping = true;
  for (const k of kids) k.kill();
  await new Promise((r) => setTimeout(r, 300));
  await adminQuery(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch((e) => console.error('drop e2e db:', e.message));
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const k of kids) k.on('exit', (code) => { if (code) { console.error('e2e server process exited', code); stop(); } });
})().catch((e) => { console.error('e2e setup failed:', e.message, '\nStart Postgres with: docker compose up -d'); process.exit(1); });
