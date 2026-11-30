#!/usr/bin/env node
// Headless runner for cron / CI:  node track.js [--project <id|name>] [--web] [--samples N] [--tag TAG] [--gaps]
// The app also has a built-in scheduler (project Settings → Schedule); use this when you prefer cron.
const { runReference } = require('./lib/runLabels');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
if (fs.existsSync(path.join(__dirname, '.env'))) process.loadEnvFile(path.join(__dirname, '.env'));

const db = require('./lib/db');
const { startRun } = require('./lib/runner');
const ai = require('./lib/ai');
const { evaluateAlerts } = require('./lib/automation');

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const filter = arg('--project');

(async () => {
  await db.init();
  let projects = await db.prepare('SELECT * FROM projects ORDER BY seq').all();
  if (filter) projects = projects.filter((p) => String(p.id) === filter || p.name.toLowerCase() === filter.toLowerCase());
  if (!projects.length) { console.error('No matching projects.'); process.exit(1); }

  let failedAny = false;
  for (const p of projects) {
    try {
      const { runId, number, total, done, replayed } = await startRun(p.id, {
        webSearch: args.includes('--web'), samples: Number(arg('--samples') || 1), tags: arg('--tag') ? [arg('--tag')] : undefined,
        gapsOnly: args.includes('--gaps'), trigger: 'cli', requestKey: arg('--request-key') ? `${arg('--request-key')}:${p.id}` : randomUUID(),
      });
      if (replayed) { console.log(`▶ ${p.name}: ${runReference(number, 'existing run')} (${total} calls)`); continue; }
      console.log(`▶ ${p.name}: ${runReference(number, 'run')} (${total} calls)`);
      await done;
      const r = await db.prepare('SELECT * FROM runs WHERE id=?').get(runId);
      const s = await db.prepare(`SELECT COUNT(*) ok, SUM(brand_mentioned) hits FROM responses WHERE run_id=? AND status='ok'`).get(runId);
      const vis = s.ok ? Math.round((100 * (s.hits || 0)) / s.ok) : 0;
      console.log(`  ✓ ${s.ok}/${r.total} answered, ${r.failed} failed, visibility ${vis}%, cost $${r.cost.toFixed(4)}`);
      try { const sum = await ai.runSummary(runId); if (sum) console.log(`  ${sum.replace(/\n/g, '\n  ')}`); } catch {}
      await evaluateAlerts(runId);
      if (r.failed) failedAny = true;
    } catch (e) {
      console.log(`  ✗ ${p.name}: ${e.message}`);
      failedAny = true;
    }
  }
  process.exit(failedAny ? 2 : 0);
})();
