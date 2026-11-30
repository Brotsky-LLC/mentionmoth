// Server startup, called once from instrumentation.ts.
const db = require('./db');
const schema = require('./schema');

async function waitForDb(tries = 60) {
  for (let i = 0; ; i++) {
    try { await db.query('SELECT 1'); return; } catch (e) {
      // At login Docker may still be starting: wait up to ~2 minutes for Postgres.
      if (i >= tries || !/ECONNREFUSED|ENOTFOUND|starting up|Connection terminated|ECONNRESET/i.test(e.message)) throw e;
      if (i === 0) console.log('Waiting for Postgres…');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function boot() {
  try {
    await waitForDb();
    await db.init();
    // On Vercel many short-lived instances share the database, so a cold start must not mark another
    // instance's runs as interrupted. Stale runs there are handled by the runner's own timeout.
    if (!process.env.VERCEL) await schema.markInterrupted(db);
    else await schema.markStale(db);
    await require('./sqliteImport').autoImport(db);
  } catch (e) {
    console.error(`\nCan't reach Postgres at ${db.url.replace(/:[^:@/]+@/, ':****@')}\n  ${e.message}\n`
      + '  Start it with:  docker compose up -d   (from the app folder), or set DATABASE_URL.\n');
    return;
  }
  const or = require('./openrouter');
  if (!(await or.getKey()).key) console.log('→ Open the app and add your OpenRouter key under Settings.');
  if (!process.env.DISABLE_SCHEDULER && !process.env.VERCEL) require('./automation').startScheduler(require('./runner').startRun);
  try { require('./spot').pruneScreenshots(); } catch {}
  require('./api'); // registers run listeners (AI summary + alerts) even before the first API request
}

module.exports = { boot, waitForDb };
