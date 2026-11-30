// Separate read-only projections. Do not reuse app endpoints that return full rows or secrets.
const db = require('../db');
const DAY = 86_400_000;
const utc = (value) => value ? value.replace(' ', 'T') + 'Z' : null;
const page = (rows, limit, cursor) => ({
  items: rows.slice(0, limit),
  nextCursor: rows.length > limit ? cursor(rows[limit - 1]) : null,
});

function calendarDay(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new RangeError('Use UTC dates in YYYY-MM-DD format.');
  const timestamp = Date.parse(text + 'T00:00:00Z');
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== text || text.startsWith('0000')) {
    throw new RangeError('Use valid UTC dates in YYYY-MM-DD format.');
  }
  return timestamp;
}

/** @param {{from?: string, to?: string}} filter */
function dateWindow({ from, to }, now = Date.now()) {
  const end = to === undefined ? now : calendarDay(to);
  const start = from === undefined ? end - 30 * DAY : calendarDay(from);
  if (start >= end || end - start > 90 * DAY) throw new RangeError('Choose a positive date window of at most 90 days (end exclusive).');
  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
}

function projectList(projectIds) {
  return db.prepare(`
    SELECT id, left(name, 200) name, left(target_domain, 253) target_domain, created_at
    FROM projects WHERE id=ANY(?::text[]) ORDER BY seq
  `).all(projectIds).then((rows) => rows.map((p) => ({ ...p, created_at: utc(p.created_at) })));
}

/**
 * @param {string} projectId
 * @param {{ afterId?: string, limit: number, activeOnly?: boolean }} options
 */
async function questionList(projectId, options) {
  const { afterId, limit, activeOnly = true } = options;
  const rows = await db.prepare(`
    SELECT q.id, left(q.text, 4000) text, left(q.tags, 500) tags, q.active, parent.id parent_id, q.created_at
    FROM questions q
    LEFT JOIN questions parent ON parent.id=q.parent_id AND parent.project_id=q.project_id AND parent.ignored=0
    WHERE q.project_id=? AND q.ignored=0 AND q.seq > COALESCE((SELECT seq FROM questions WHERE id=?), 0) AND (?=0 OR q.active=1)
    ORDER BY q.seq LIMIT ?
  `).all(projectId, afterId ?? null, Number(activeOnly), limit + 1);
  return page(rows.map((q) => ({ ...q, active: Boolean(q.active), created_at: utc(q.created_at) })), limit, (q) => q.id);
}

// All matching successful answer samples, not the UI's latest sample per model/question.
// Split by configured web mode so the caller doesn't confuse different sample populations.
async function visibility(projectId, window, { questionId, modelId } = {}) {
  const rows = await db.prepare(`
    SELECT to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') day_utc, ru.web_search AS web_mode_enabled,
      COUNT(*) samples, COUNT(*) FILTER (WHERE r.brand_mentioned=1) mentions,
      COUNT(*) FILTER (WHERE r.brand_cited=1) brand_citations,
      COUNT(*) FILTER (WHERE r.judged=1 AND r.recommended IS NOT NULL) judged_samples,
      COUNT(*) FILTER (WHERE r.judged=1 AND r.recommended=1) recommendations,
      max(r.created_at) latest_observed_at
    FROM responses r
    JOIN questions q ON q.id=r.question_id AND q.project_id=r.project_id AND q.ignored=0
    JOIN runs ru ON ru.id=r.run_id AND ru.project_id=r.project_id
    WHERE r.project_id=? AND r.status='ok' AND r.created_at>=?::timestamptz AND r.created_at<?::timestamptz
      AND (?::text IS NULL OR r.question_id=?) AND (?::text IS NULL OR r.model_id=?)
    GROUP BY day_utc, ru.web_search ORDER BY day_utc, ru.web_search
  `).all(projectId, window.from, window.to, questionId, questionId, modelId, modelId);
  const totals = {};
  let latest = null;
  const fields = ['samples', 'mentions', 'brand_citations', 'judged_samples', 'recommendations'];
  const daily = rows.map((row) => {
    const key = row.web_mode_enabled === 1 ? 'enabled' : row.web_mode_enabled === 0 ? 'disabled' : 'unknown';
    const group = (totals[key] ||= Object.fromEntries(fields.map((f) => [f, 0])));
    for (const f of fields) group[f] += row[f];
    const at = utc(row.latest_observed_at);
    if (at && (!latest || at > latest)) latest = at;
    return { ...row, web_mode_enabled: row.web_mode_enabled === null ? null : Boolean(row.web_mode_enabled), latest_observed_at: at };
  });
  return { window, latest_observed_at: latest, totals_by_web_mode: totals, daily };
}

function citationLinks(raw) {
  const decoded = db.json(raw, []);
  if (!Array.isArray(decoded)) return [];
  const links = new Set();
  for (const citation of decoded.slice(0, 40)) {
    const url = citation?.url;
    if (typeof url !== 'string' || url.length > 2048) continue;
    try {
      const parsed = new URL(url);
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) continue;
      // Query parameters and fragments can contain tracking or access credentials.
      parsed.search = '';
      parsed.hash = '';
      links.add(parsed.href);
    } catch { /* Stored answers may contain malformed citations. */ }
    if (links.size === 10) break;
  }
  return [...links];
}

/** @param {string} projectId @param {{from: string, to: string}} window @param {{beforeId?: string, limit: number, questionId?: string, modelId?: string}} filters */
async function evidence(projectId, window, { beforeId, limit, questionId, modelId }) {
  const rows = await db.prepare(`
    SELECT r.id, r.question_id, r.run_id, r.created_at, left(r.model_id, 200) requested_model,
      left(r.resolved_model, 200) resolved_model, ru.web_search AS web_mode_enabled,
      r.brand_mentioned, r.brand_position, r.brand_cited, r.judged, r.recommended,
      CASE WHEN length(r.citations)<=32000 THEN r.citations END AS citations
    FROM responses r
    JOIN questions q ON q.id=r.question_id AND q.project_id=r.project_id AND q.ignored=0
    JOIN runs ru ON ru.id=r.run_id AND ru.project_id=r.project_id
    WHERE r.project_id=? AND r.status='ok' AND r.created_at>=?::timestamptz AND r.created_at<?::timestamptz
      AND (?::text IS NULL OR r.seq < (SELECT seq FROM responses WHERE id=?)) AND (?::text IS NULL OR r.question_id=?)
      AND (?::text IS NULL OR r.model_id=?)
    ORDER BY r.seq DESC LIMIT ?
  `).all(projectId, window.from, window.to, beforeId, beforeId, questionId, questionId, modelId, modelId, limit + 1);
  return page(rows.map(({ citations, ...r }) => ({
    ...r,
    created_at: utc(r.created_at),
    web_mode_enabled: r.web_mode_enabled === null ? null : Boolean(r.web_mode_enabled),
    recommended: r.judged === 1 && r.recommended !== null ? Boolean(r.recommended) : null,
    citation_urls: citationLinks(citations),
  })), limit, (r) => r.id);
}

module.exports = { projectList, questionList, visibility, evidence, dateWindow, citationLinks };
