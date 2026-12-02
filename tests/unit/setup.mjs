// Preloaded by `bun test` (bunfig.toml): every run gets its own empty Postgres database,
// created on the server from TEST_DATABASE_URL (default: the docker-compose Postgres) and dropped afterwards.
import { afterAll } from 'bun:test';
import pg from 'pg';
import { plugin } from 'bun';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

// Without the optional mm-billing package, resolve its entry points to the self-hosted stand-ins.
const standIns = require('../../lib/extensions/standIns.js').absoluteBillingStandIns();
if (Object.keys(standIns).length) {
  plugin({ name: 'mm-billing-stand-ins', setup(build) {
    // Virtual modules: bun's runtime onResolve does not fire for bare specifiers that fail to resolve.
    // The server entry point stays missing, so lib/extensions/billing.js takes its not-installed path.
    for (const [specifier, file] of Object.entries(standIns)) {
      if (specifier !== 'mm-billing') build.module(specifier, () => { const m = require(file); return { exports: { default: m.default ?? m, ...m }, loader: 'object' }; });
    }
  } });
}

const admin = process.env.TEST_DATABASE_URL || 'postgres://mentionmoth:mentionmoth@127.0.0.1:5433/postgres';
const name = `aqt_test_${process.pid}_${Date.now().toString(36)}`;

const c = new pg.Client({ connectionString: admin });
try {
  await c.connect();
} catch (e) {
  console.error(`\nUnit tests need Postgres at ${admin.replace(/:[^:@/]+@/, ':****@')} (${e.message}).\nStart it with: docker compose up -d   — or set TEST_DATABASE_URL.\n`);
  process.exit(1);
}
// drop databases left by crashed runs (older than an hour)
for (const { datname } of (await c.query(`SELECT datname FROM pg_database WHERE datname LIKE 'aqt\\_test\\_%'`)).rows) {
  if (Date.now() - parseInt(datname.split('_').pop(), 36) > 3600_000) await c.query(`DROP DATABASE IF EXISTS ${datname} WITH (FORCE)`).catch(() => {});
}
await c.query(`CREATE DATABASE ${name}`);
await c.end();

const url = new URL(admin);
url.pathname = `/${name}`;
process.env.DATABASE_URL = url.toString();
delete process.env.OPENROUTER_API_KEY;

const { default: db } = await import('../../lib/db.js');
await db.init();

afterAll(async () => {
  await db.close();
  const d = new pg.Client({ connectionString: admin });
  await d.connect();
  await d.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await d.end();
});
