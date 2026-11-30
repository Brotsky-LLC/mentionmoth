// Read-only reporting over saved answer evidence. Never sends an answer to a provider.
const db = require('./db');

const notFound = (label) => Object.assign(new Error(label + ' not found'), { status: 404 });

// Canonicalize tracked aliases, consider dedicated alternative extraction stronger than older broad
// tool-name extraction, and count each competitor at most once per response. Keep evidence isolated
// to this project by joining both the response's project id and its owning run.
function evidence(scope) {
  return `WITH aliases AS (
    SELECT * FROM projects p, LATERAL mm_competitor_aliases(p.name,p.target_domain,p.brand_terms::jsonb,p.competitor_terms::jsonb) a WHERE p.id=?
  ), source AS (
    SELECT r.id, r.seq, r.model_id, r.competitors::jsonb tracked, r.judge::jsonb judge, r.tools_mentioned::jsonb tools,
      ru.id run_id, ru.seq run_seq, to_char(ru.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS run_day
    FROM responses r JOIN runs ru ON ru.id=r.run_id AND ru.project_id=r.project_id
    WHERE r.project_id=? AND r.status='ok' ${scope}
  ), named AS (
    SELECT s.id, s.seq, s.model_id, s.run_id, s.run_seq, s.run_day, f.name, f.raw_key, f.strong
    FROM source s CROSS JOIN LATERAL mm_competitor_names(s.tracked,s.judge,s.tools) f
  ), appearances AS (
    SELECT n.id, n.seq, n.model_id, n.run_id, n.run_seq, n.run_day,
      COALESCE(a.canonical, n.raw_key) key, COALESCE(a.label, min(n.name)) name,
      bool_or(n.strong) strong, a.canonical IS NOT NULL tracked
    FROM named n LEFT JOIN aliases a ON a.alias_key=n.raw_key
    WHERE NOT COALESCE(a.own, false) AND char_length(n.raw_key)>=2
    GROUP BY n.id, n.seq, n.model_id, n.run_id, n.run_seq, n.run_day, COALESCE(a.canonical, n.raw_key), a.label, a.canonical
  )`;
}

async function projectData(id) {
  const p = await db.prepare('SELECT id FROM projects WHERE id=?').get(id);
  if (!p) throw notFound('Project');
  return p;
}

// One lazy seed per report scope for answers written before the registry was introduced. Fast no-op
// when the live trigger has already stored every identity; no outbound calls.
async function seedIdentities(projectId, entries) {
  if (!entries.length) return [];
  await db.prepare(`INSERT INTO project_competitors (project_id,canonical_key,name)
    SELECT ?, v.key, v.name FROM jsonb_to_recordset(?::jsonb) AS v(key text,name text)
    WHERE NOT EXISTS (SELECT 1 FROM project_competitors c WHERE c.project_id=? AND c.canonical_key=v.key)
    ORDER BY v.key ON CONFLICT (project_id,canonical_key) DO NOTHING`).run(projectId, JSON.stringify(entries), projectId);
  return db.prepare('SELECT id, canonical_key, website_url, logo_url FROM project_competitors WHERE project_id=? AND canonical_key=ANY(?::text[])')
    .all(projectId, entries.map((r) => r.key));
}
const keyed = (entries) => new Map(entries.map((r) => [r.canonical_key, r]));
function withIdentity(item, identities) {
  const stored = identities.get(item.key);
  return { ...item, competitor_id: stored?.id || null, logo_available: !!(stored?.logo_url || stored?.website_url) };
}

async function forRun(runId) {
  const run = await db.prepare('SELECT id, project_id FROM runs WHERE id=?').get(runId);
  if (!run) throw notFound('Run');
  const args = [run.project_id, run.project_id];
  const [rows, coverage, modelNames] = await Promise.all([
    db.prepare(`${evidence('AND ru.id=?')} SELECT id, model_id, key, name, strong, tracked FROM appearances ORDER BY seq, name`).all(...args, run.id),
    db.prepare(`SELECT count(*) answers, count(*) FILTER (WHERE judged=1) scored, count(DISTINCT model_id) models
      FROM responses WHERE project_id=? AND run_id=? AND status='ok'`).get(run.project_id, run.id),
    db.prepare('SELECT id, name FROM tracked_models').all(),
  ]);
  const names = new Map(modelNames.map((m) => [m.id, m.name]));
  const grouped = new Map();
  for (const row of rows) {
    const g = grouped.get(row.key) || { key: row.key, name: row.name, tracked: false, strong: false, answers: 0, sources: new Map() };
    g.answers++;
    g.tracked ||= row.tracked;
    g.strong ||= row.strong;
    const model = g.sources.get(row.model_id);
    if (!model || (!model.strong && row.strong)) g.sources.set(row.model_id, { id: row.id, model: names.get(row.model_id) || row.model_id, strong: row.strong });
    grouped.set(row.key, g);
  }
  const prior = grouped.size ? await db.prepare(`${evidence('AND (ru.created_at,ru.seq)<(SELECT created_at,seq FROM runs WHERE id=?)')}
    SELECT key, min(run_day) first_seen FROM appearances WHERE key=ANY(?::text[]) GROUP BY key`).all(...args, run.id, [...grouped.keys()]) : [];
  const firstSeen = new Map(prior.map((r) => [r.key, r.first_seen]));
  const identities = keyed(await seedIdentities(run.project_id, [...grouped.values()].map(({key, name}) => ({key, name}))));
  const competitors = Array.from(grouped.values(), ({ sources, ...item }) => ({
    ...withIdentity(item, identities), models: sources.size, evidence: [...sources.values()], first_seen: firstSeen.get(item.key) || null,
  })).sort((a, b) => Number(b.strong) - Number(a.strong) || Number(!b.first_seen) - Number(!a.first_seen)
    || b.models - a.models || b.answers - a.answers || a.name.localeCompare(b.name));
  return { run_id: run.id, coverage, competitors };
}

const HISTORY_RANGES = new Set(['30', '90', '365', 'all']);
async function history(projectId, { range = '90', selected } = {}) {
  const p = await projectData(projectId);
  const args = [p.id, p.id];
  const days = HISTORY_RANGES.has(range) ? range : '90';
  const since = days === 'all' ? '0001-01-01' : new Date(Date.now() - (Number(days) - 1) * 86400_000).toISOString().slice(0, 10);
  const rows = await db.prepare(`${evidence('')}
    SELECT key, min(name) name, min(run_day) first_seen, max(run_day) last_seen,
      bool_or(strong) strong, bool_or(tracked) tracked, count(*) FILTER (WHERE run_day>=?) answers,
      count(DISTINCT model_id) FILTER (WHERE run_day>=?) models
    FROM appearances GROUP BY key
    ORDER BY bool_or(strong) DESC, answers DESC, min(name), key`).all(...args, since, since);
  const trackedNames = await db.prepare(`SELECT a.canonical key, min(a.label) name
    FROM projects p, LATERAL mm_competitor_aliases(p.name,p.target_domain,p.brand_terms::jsonb,p.competitor_terms::jsonb) a
    WHERE p.id=? AND NOT a.own AND a.alias_key=a.canonical GROUP BY a.canonical`).all(p.id);
  const known = new Map([...trackedNames, ...rows].map((r) => [r.key, { key: r.key, name: r.name }]));
  const identities = keyed(await seedIdentities(p.id, [...known.values()]));
  const rowByKey = new Map(rows.map((r) => [r.key, r]));
  const directory = [...known.values()].map(({ key, name }) => withIdentity(rowByKey.get(key) || { key, name,
    answers: 0, models: 0, strong: true, tracked: true, first_seen: null, last_seen: null }, identities)).sort((a, b) => b.answers - a.answers || a.name.localeCompare(b.name));
  const current = rows.filter((r) => r.answers > 0);
  const chosen = current.find((r) => r.key === selected) || current[0];
  if (!chosen) return { range: days, directory, competitors: [], selected: null, timeline: [] };
  const timeline = await db.prepare(`${evidence('AND ru.created_at>=?::date::timestamp AT TIME ZONE \'UTC\'')},
    days AS (SELECT run_day, count(*) total, count(*) FILTER (WHERE judge IS NOT NULL) scored FROM source GROUP BY run_day),
    mentions AS (SELECT run_day, count(*) answers, count(DISTINCT model_id) models,
      count(*) FILTER (WHERE strong) strong_answers FROM appearances WHERE key=? GROUP BY run_day)
    SELECT d.run_day AS "day", d.total, d.scored, COALESCE(m.answers, 0) answers, COALESCE(m.models,0) models,
      COALESCE(m.strong_answers,0) strong_answers
    FROM days d LEFT JOIN mentions m ON m.run_day=d.run_day ORDER BY d.run_day`).all(...args, since, chosen.key);
  return { range: days, directory, competitors: current.map((r) => withIdentity(r, identities)), selected: chosen.key, timeline };
}

module.exports = { forRun, history };
