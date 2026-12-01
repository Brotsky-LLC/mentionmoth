// Neon Realtime (live SQL queries): the browser subscribes to a few small queries and refetches a view the moment its
// rows change, instead of polling. The server "seals" each query with NEON_REALTIME_SECRET; a sealed query is a
// 60-second bearer credential for exactly those rows, renewed by the client through POST /api/realtime/seal (which,
// like every /api route, requires a signed-in, allowed user). Without NEON_REALTIME_URL + NEON_REALTIME_SECRET
// (local dev, tests) realtime is off and the frontend keeps polling.
const db = require('./db');
const { memberFilter } = require('./projectAccess');

/** Live queries the frontend may subscribe to. Keep them small: they only signal "this view changed". */
const TOPICS = {
  // runs of one project: the run banner, the Runs tab, "run finished" toasts
  'project-runs': { needsId: true, sql: `SELECT id, status, completed, failed, total, cost, budget_stopped, summary IS NOT NULL AS summarized
    FROM runs WHERE project_id = $1 ORDER BY seq DESC LIMIT 25` },
  // answers of one run (status, scoring) for the run page
  run: { needsId: true, sql: `SELECT id, status, judged, brand_mentioned, brand_position FROM responses WHERE run_id = $1` },
  // one answer, for its page while it's being asked or scored
  response: { needsId: true, sql: `SELECT id, status, judged, brand_mentioned FROM responses WHERE id = $1` },
  // AI scoring progress for one project
  'project-scoring': { needsId: true, sql: `SELECT count(*) FILTER (WHERE judged = 1)::int AS judged, count(*)::int AS answered
    FROM responses WHERE project_id = $1 AND status = 'ok'` },
  // unread alerts (sidebar badge, alerts page)
  notifications: { sql: `SELECT id, read FROM notifications ORDER BY seq DESC LIMIT 50` },
  // people at /admin (admins only)
  members: { adminOnly: true, sql: `SELECT email, name, admin, access, last_seen_at FROM members` },
  // project list in the sidebar
  projects: { sql: `SELECT p.id, p.name, count(q.id)::int AS questions
    FROM projects p LEFT JOIN questions q ON q.project_id = p.id AND q.active = 1 GROUP BY p.id, p.name, p.seq ORDER BY p.seq` },
};

const url = () => process.env.NEON_REALTIME_URL || '';
const enabled = () => !!(url() && process.env.NEON_REALTIME_SECRET);

let server; // created lazily: `next build` loads this module without runtime secrets
async function realtime() {
  if (server) return server;
  const { createRealtime } = await import('@neon/realtime/server');
  server = createRealtime({ secret: process.env.NEON_REALTIME_SECRET, db: new URL(db.directUrl).pathname.slice(1) || 'neondb' });
  return server;
}

/** Seal one topic for the browser. Returns { enabled:false } when realtime isn't configured. */
// For hosted users, permission is part of the live SQL, not just the sealing
// request: a subscription created before the transfer must stop seeing rows.
function scopedTopic(topic, t, params, userId) {
  if (!userId || t.adminOnly) return t.sql;
  params.push(userId);
  const member = memberFilter('p', '$' + params.length);
  if (topic === 'projects') return `SELECT p.id, p.name, count(q.id)::int AS questions
    FROM projects p LEFT JOIN questions q ON q.project_id=p.id AND q.active=1
    WHERE ${member} GROUP BY p.id, p.name, p.seq ORDER BY p.seq`;
  if (topic === 'notifications') return `SELECT n.id, n.read FROM notifications n
    WHERE n.project_id IS NULL OR EXISTS (SELECT 1 FROM projects p WHERE p.id=n.project_id AND ${member})
    ORDER BY n.seq DESC LIMIT 50`;
  if (topic === 'project-runs') return `SELECT r.id, r.status, r.completed, r.failed, r.total, r.budget_stopped, r.summary IS NOT NULL AS summarized
    FROM runs r JOIN projects p ON p.id=r.project_id WHERE p.id=$1 AND ${member} ORDER BY r.seq DESC LIMIT 25`;
  if (topic === 'project-scoring') return `SELECT count(*) FILTER (WHERE r.judged = 1)::int AS judged, count(*)::int AS answered
    FROM responses r JOIN projects p ON p.id=r.project_id WHERE p.id=$1 AND r.status='ok' AND ${member}`;
  const column = topic === 'run' ? 'r.run_id' : 'r.id';
  return `SELECT r.id, r.status, r.judged, r.brand_mentioned, r.brand_position
    FROM responses r JOIN projects p ON p.id=r.project_id WHERE ${column}=$1 AND ${member}`;
}

async function seal(topic, id, userId = null) {
  if (!enabled()) return { enabled: false };
  const t = Object.hasOwn(TOPICS, topic) ? TOPICS[topic] : null;
  if (!t) throw Object.assign(new Error('Unknown live topic'), { status: 400 });
  const params = [];
  if (t.needsId) {
    const n = String(id ?? '');
    if (!/^[a-z]+_[A-Za-z0-9]{8}$/.test(n)) throw Object.assign(new Error('This live topic needs an id'), { status: 400 });
    params.push(n);
  }
  const { rawSql } = await import('@neon/realtime/server');
  const sql = scopedTopic(topic, t, params, userId);
  const sealed = await (await realtime()).seal({ query: rawSql(sql, params) });
  return { enabled: true, url: url(), sealed };
}

module.exports = { seal, enabled, TOPICS, scopedTopic };
