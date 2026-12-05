// Scheduler (#43), alerts (#44), new-model checks (#36) and start-at-login (#50).
const { runReference } = require('./runLabels');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const db = require('./db');
const R = require('./reports');
const or = require('./openrouter');
const { parseJSON } = require('./analyze');

const J = (s, f) => parseJSON(s, f);
const pct = (v) => (v == null ? 'n/a' : `${Math.round(v * 100)}%`);

// ---------- scheduler ----------
// When runs are due lives in src/lib/schedule.ts, shared with the Settings preview.
const SCH = require('../src/lib/schedule.ts');
const isDue = (schedule, lastAt, now = new Date()) => SCH.isDue(schedule || {}, lastAt, +now);
const nextRunAt = (schedule, now = new Date()) => SCH.nextRunAt(schedule || {}, +now);

/** What a scheduled run asks: web search off / on / both (two runs), samples, and optional tag, model and gap filters. */
function scheduledRunOptions(sched) {
  const base = { samples: sched.samples || 1, trigger: 'schedule', personas: sched.personas?.length ? sched.personas : undefined,
    tags: sched.tags?.length ? sched.tags : undefined, modelIds: sched.model_ids?.length ? sched.model_ids : undefined, gapsOnly: !!sched.gaps_only };
  const webs = sched.web === 'both' ? [false, true] : [!!sched.web];
  return webs.map((webSearch) => ({ ...base, webSearch }));
}

/** One scheduler pass: start due scheduled runs, and check for new flagship models once a day.
 *  Locally startScheduler calls it every minute; on Vercel the cron route (app/api/cron/route.ts) does. */
async function schedulerTick(startRun) {
  {
    const now = new Date();
    // Archived projects, and projects of blocked or archived organizations, get no scheduled runs.
    for (const p of (await db.prepare(`SELECT p.* FROM projects p LEFT JOIN owned_organizations o ON o.id=p.owned_organization_id
      WHERE p.archived_at IS NULL AND (o.id IS NULL OR (o.blocked_at IS NULL AND o.archived_at IS NULL))`).all())) {
      const sched = J(p.schedule, {});
      if (!isDue(sched, p.last_scheduled_at, now)) continue;
      if ((await db.prepare(`SELECT 1 FROM runs WHERE project_id=? AND status='running'`).get(p.id))) continue;
      const slot = new Date(SCH.previous(sched, +now)).toISOString();
      // Claim this slot once, even if two scheduler ticks overlap.
      const claim = await db.prepare(`UPDATE projects SET last_scheduled_at=? WHERE id=?
        AND archived_at IS NULL AND schedule=? AND owned_organization_id IS NOT DISTINCT FROM ?::uuid
        AND (last_scheduled_at IS NULL OR last_scheduled_at < ?)`).run(now.toISOString(), p.id, p.schedule, p.owned_organization_id, slot);
      if (!claim.changes) continue;
      for (const opts of scheduledRunOptions(sched)) {
        try {
          const { runId, number, replayed } = await startRun(p.id, { ...opts, expectedOrganizationId: p.owned_organization_id, expectedSchedule: p.schedule, requestKey: `schedule:${p.id}:${Date.parse(slot)}:${Number(opts.webSearch)}` });
          if (!replayed) await db.notify(p.id, 'info', `${runReference(number, 'Scheduled run')} started${opts.webSearch && sched.web === 'both' ? ' (web search)' : ''}`, '', `#/p/${p.id}/runs/${runId}`);
        } catch (e) {
          await db.notify(p.id, 'error', `Scheduled run for ${p.name} didn't start`, e.message, `#/p/${p.id}/settings`);
        }
      }
    }
    // New-model check once a day
    const last = await db.getSetting('catalog_checked_at');
    if (!last || Date.now() - Date.parse(last) > 20 * 3600 * 1000) {
      await db.setSetting('catalog_checked_at', new Date().toISOString());
      try {
        const models = await or.getCatalog(true);
        const fresh = (await or.newModels(models)).filter((m) => m.flagship);
        if (fresh.length) await db.notify(null, 'info', `${fresh.length} new flagship model${fresh.length > 1 ? 's' : ''} on OpenRouter`, fresh.slice(0, 5).map((m) => m.name).join(', '), '#/models');
      } catch {}
    }
  }
}

function startScheduler(startRun) {
  const safeTick = () => schedulerTick(startRun).catch((e) => console.warn('scheduler:', e.message));
  setTimeout(safeTick, 15000);
  return setInterval(safeTick, 60 * 1000);
}

// ---------- alerts ----------
async function postWebhook(url, payload) {
  if (!url) return;
  try {
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
  } catch (e) { console.warn('webhook failed:', e.message); }
}

async function evaluateAlerts(runId) {
  const run = await db.prepare('SELECT * FROM runs WHERE id=?').get(runId);
  if (!run || run.status !== 'done') return [];
  const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(run.project_id);
  const rules = { drop_pts: 10, new_competitor: true, inaccuracy: true, run_complete: false, ...J(p.alerts, {}) };
  const prev = await db.prepare(`SELECT * FROM runs WHERE project_id=? AND seq < (SELECT seq FROM runs WHERE id=?) AND web_search=? AND status='done' ORDER BY seq DESC LIMIT 1`).get(p.id, runId, run.web_search);
  const alerts = [];
  const link = `#/p/${p.id}/runs/${runId}`;
  if (prev) {
    const d = await R.diff(p.id, prev.id, runId, { persona: '*' });
    const delta = ((d.after.visibility ?? 0) - (d.before.visibility ?? 0)) * 100;
    if (rules.drop_pts > 0 && delta <= -rules.drop_pts) alerts.push({ level: 'warn', title: `${p.name}: visibility dropped ${Math.abs(delta).toFixed(0)} pts`, body: `${pct(d.before.visibility)} → ${pct(d.after.visibility)} (${runReference(prev.number, 'run')} → ${runReference(run.number, 'run')}). Lost: ${d.lost.slice(0, 5).map((x) => `${x.model} / ${x.question}`).join('; ')}` });
    if (rules.new_competitor) {
      const prevComps = new Set((await R.loadResponses(p.id, { runId: prev.id, persona: '*' })).flatMap((r) => J(r.competitors, [])));
      const nowComps = new Set((await R.loadResponses(p.id, { runId, persona: '*' })).flatMap((r) => J(r.competitors, [])));
      const fresh = [...nowComps].filter((c) => !prevComps.has(c));
      if (fresh.length) alerts.push({ level: 'info', title: `${p.name}: new competitor appearances`, body: `${fresh.join(', ')} now appear in answers (${runReference(run.number, 'run')}).` });
    }
  }
  if (rules.inaccuracy) {
    const n = (await db.prepare('SELECT COUNT(*) n FROM responses WHERE run_id=? AND inaccurate=1').get(runId)).n;
    if (n) alerts.push({ level: 'warn', title: `${p.name}: ${n} answer${n > 1 ? 's' : ''} with inaccurate claims`, body: `${runReference(run.number)}. Open the Accuracy report to review.`, link: `#/p/${p.id}/reports/accuracy` });
  }
  if (rules.run_complete) alerts.push({ level: 'info', title: `${p.name}: ${runReference(run.number, 'run')} finished`, body: run.summary || '' });

  // Links open the dashboard, which lives at /app (hash routes like #/p/1).
  const appUrl = `${((await db.getSetting('app_url')) || process.env.NEXT_PUBLIC_SITE_URL || `http://localhost:${process.env.PORT || 3737}`).replace(/\/(app\/?)?$/, '')}/app`;
  // Legacy outbound webhooks are shared installation settings, not destination-org integrations.
  const transferred = await db.prepare('SELECT 1 FROM owned_project_transfers WHERE project_id=? LIMIT 1').get(p.id);
  for (const a of alerts) {
    await db.notify(p.id, a.level, a.title, a.body, a.link || link);
    if (transferred) continue;
    const text = `*${a.title}*\n${a.body}\n<${appUrl}${a.link || link}|Open in MentionMoth>`;
    await postWebhook((await db.getSetting('slack_webhook_url')), { text });
    await postWebhook((await db.getSetting('webhook_url')), { project: p.name, run_id: runId, ...a, url: appUrl + (a.link || link) });
  }
  return alerts;
}

// ---------- start at login (macOS launchd) ----------
const LABEL = 'com.brotsky.ai-question-tracker';
const plistPath = () => path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
function autostartStatus() {
  return { supported: process.platform === 'darwin', enabled: process.platform === 'darwin' && fs.existsSync(plistPath()), managed_by_launchd: !!process.env.XPC_SERVICE_NAME?.includes(LABEL) };
}
function run(cmd, args) { return new Promise((resolve) => execFile(cmd, args, (err, stdout, stderr) => resolve({ ok: !err, out: (stdout + stderr).trim() }))); }
async function setAutostart(enable) {
  if (process.platform !== 'darwin') throw Object.assign(new Error('Start at login is only supported on macOS'), { status: 400 });
  const appDir = path.resolve(__dirname, '..');
  const uid = process.getuid();
  if (!enable) {
    await run('launchctl', ['bootout', `gui/${uid}/${LABEL}`]);
    if (fs.existsSync(plistPath())) fs.unlinkSync(plistPath());
    return autostartStatus();
  }
  fs.mkdirSync(path.dirname(plistPath()), { recursive: true });
  fs.mkdirSync(path.join(appDir, 'data'), { recursive: true });
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  fs.writeFileSync(plistPath(), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array>
    <string>${esc(process.execPath)}</string><string>--no-warnings=ExperimentalWarning</string><string>${esc(path.join(appDir, 'server.js'))}</string>
  </array>
  <key>WorkingDirectory</key><string>${esc(appDir)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>15</integer>
  <key>StandardOutPath</key><string>${esc(path.join(appDir, 'data', 'server.log'))}</string>
  <key>StandardErrorPath</key><string>${esc(path.join(appDir, 'data', 'server.log'))}</string>
</dict></plist>
`);
  // If this process isn't launchd's, launchd's copy will take over the port once this one exits.
  await run('launchctl', ['bootstrap', `gui/${uid}`, plistPath()]);
  return autostartStatus();
}

module.exports = { scheduledRunOptions, schedulerTick, startScheduler, evaluateAlerts, autostartStatus, setAutostart, nextRunAt, postWebhook };
