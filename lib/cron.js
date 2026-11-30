// Work the local server does on its own timer, done on Vercel by a cron request (app/api/cron/route.ts, vercel.json):
//   1. mark runs whose function was stopped as interrupted (schema.markStale)
//   2. start due scheduled runs and check for new flagship models (automation.schedulerTick)
//   3. carry on runs that were cut off: retry their unfinished answers, at most MAX_RESUMES times per run
//   4. score answers left unscored when a function stopped mid-scoring
//   5. delete old Prompt this spot screenshots
const db = require('./db');
const schema = require('./schema');
const { sendNotificationDigest } = require('./notificationEmail');

const MAX_RESUMES = 3;
const INTERRUPTED = 'Interrupted (the server stopped before this answer finished)';

/** Interrupted runs from the last day that still have interrupted answers and haven't been resumed too often. */
async function resumableRuns() {
  return db.prepare(`
    SELECT r.id, r.settings FROM runs r
    WHERE r.status='interrupted' AND r.created_at > now() - interval '1 day'
      AND EXISTS (SELECT 1 FROM responses x WHERE x.run_id=r.id AND x.status='error' AND x.error=?)
      AND NOT EXISTS (SELECT 1 FROM runs o WHERE o.project_id=r.project_id AND o.status='running')
    ORDER BY r.seq`).all(INTERRUPTED);
}

async function resumeOne(runner) {
  for (const run of await resumableRuns()) {
    const settings = db.json(run.settings, {});
    const resumes = settings.resumes || 0;
    if (resumes >= MAX_RESUMES) continue;
    await db.prepare('UPDATE runs SET settings=? WHERE id=?').run(JSON.stringify({ ...settings, resumes: resumes + 1 }), run.id);
    const r = await runner.retryFailed(run.id);
    return { runId: run.id, retrying: r.retrying, resume: resumes + 1 };
  }
  return null;
}

async function scoreLeftovers(judge) {
  const rows = await db.prepare(`
    SELECT DISTINCT x.project_id FROM responses x
    WHERE x.status='ok' AND x.judged=0 AND x.created_at < now() - interval '10 minutes'
      AND NOT EXISTS (SELECT 1 FROM runs o WHERE o.project_id=x.project_id AND o.status='running')`).all();
  if (!rows.length || (await db.getSetting('judge_enabled')) === '0') return [];
  for (const { project_id } of rows) await judge.rejudgeProject(project_id, { onlyUnjudged: true });
  return rows.map((r) => r.project_id);
}

async function cronTick() {
  const runner = require('./runner');
  const out = { stale: await schema.markStale(db) };
  out.notificationEmail = await sendNotificationDigest().catch(() => 'failed');
  await require('./automation').schedulerTick(runner.startRun);
  out.resumed = await resumeOne(runner).catch((e) => ({ error: e.message }));
  out.scored = await scoreLeftovers(require('./judge')).catch((e) => ({ error: e.message }));
  // 5. delete Prompt this spot screenshots past their 30 days (once an hour is plenty)
  if (new Date().getUTCMinutes() < 5) out.prunedScreenshots = await require('./spot').pruneScreenshots().catch((e) => ({ error: e.message }));
  return out;
}

module.exports = { cronTick, resumeOne, scoreLeftovers, MAX_RESUMES, INTERRUPTED };
