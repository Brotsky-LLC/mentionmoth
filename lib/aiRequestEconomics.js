const db = require('./db');
const { assertAdmin, BillingAdminError } = require('./orgBilling');

const PAGE_SIZE = 50;
const KINDS = ['answer', 'scoring', 'insight', 'attempt'];
const invalid = () => new BillingAdminError(400, 'Invalid AI request filter or page.');

function parseQuery(params) {
  const kind = params.get('kind') || null;
  if (kind && !KINDS.includes(kind)) throw invalid();
  const cursor = params.get('after');
  let after = null;
  if (cursor !== null) {
    if (!/^[\w-]{1,240}$/.test(cursor)) throw invalid();
    try {
      after = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    } catch { throw invalid(); }
    if (!Array.isArray(after) || after.length !== 3
      || typeof after[0] !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(after[0])
      || !Number.isFinite(Date.parse(after[0])) || !KINDS.includes(after[1])
      || !Number.isSafeInteger(after[2]) || after[2] < 1 || after[2] > 2_147_483_647) throw invalid();
  }
  return { kind, after };
}

// We only have saved results, not historical provider attempts. In particular,
// scoring is a cumulative cost per answer (rescoring increments the same row).
// Zero is ambiguous in these legacy fields: the app stored 0 when no cost arrived.
function summarizeCost(value, exact = false) {
  const cost = typeof value === 'number' && Number.isFinite(value) && (exact ? value >= 0 : value > 0) ? value : null;
  return { recordedModelCostUsd: cost, breakEvenRevenueUsd: cost, revenueUsd: null, grossProfitUsd: null };
}

async function aiRequestEconomics(access, params = new URLSearchParams()) {
  assertAdmin(access);
  const { kind, after } = parseQuery(params);
  const rows = await db.prepare(`
    WITH history AS (
      SELECT 'answer' AS kind, r.seq, r.created_at, r.project_id, r.run_id,
        COALESCE(NULLIF(r.resolved_model,''),r.model_id) AS model, 'Answer' AS feature, r.status,
        r.prompt_tokens, r.completion_tokens, ru.web_search <> 0 AS web_search, r.cost
      FROM responses r JOIN runs ru ON ru.id = r.run_id
      WHERE r.status IN ('ok','error')
      UNION ALL
      SELECT 'scoring', r.seq, r.created_at, r.project_id, r.run_id,
        NULL, 'Answer scoring (combined)', 'recorded', NULL, NULL, NULL, r.judge_cost
      FROM responses r WHERE r.judged = 1 OR r.judge_cost > 0
      UNION ALL
      SELECT 'insight', i.seq, i.created_at, i.project_id, NULL,
        NULLIF(i.model,''), i.kind, 'recorded', NULL, NULL, NULL, i.cost
      FROM insights i WHERE NULLIF(i.model,'') IS NOT NULL OR i.cost > 0
    ), page AS (
      SELECT * FROM (
        SELECT * FROM history WHERE ?::text IS DISTINCT FROM 'attempt'
        UNION ALL
        SELECT 'attempt', a.seq, a.created_at, a.project_id, NULL, a.model, a.feature,
          CASE WHEN a.succeeded THEN 'ok' ELSE 'error' END, a.input_tokens, a.output_tokens, a.web_search_requested, a.cost_usd
        FROM ai_provider_attempts a WHERE ?::text = 'attempt'
      ) source
      WHERE created_at IS NOT NULL AND (?::text IS NULL OR kind = ?)
        AND (?::timestamptz IS NULL OR (created_at, kind, seq) < (?::timestamptz, ?::text, ?::int))
      ORDER BY created_at DESC, kind DESC, seq DESC
      LIMIT ?
    )
    SELECT page.kind, page.seq,
      to_char(page.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS timestamp,
      p.name AS project, ru.number AS run_number, page.model, page.feature, page.status, page.prompt_tokens,
      page.completion_tokens, page.web_search, page.cost
    FROM page LEFT JOIN projects p ON p.id = page.project_id
    LEFT JOIN runs ru ON ru.id = page.run_id
    ORDER BY page.created_at DESC, page.kind DESC, page.seq DESC
  `).all(kind, kind, kind, kind, after?.[0] ?? null, after?.[0] ?? null, after?.[1] ?? null, after?.[2] ?? null, PAGE_SIZE + 1);

  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    entries: page.map((row) => ({
      id: row.kind + ':' + row.seq,
      kind: row.kind,
      timestamp: row.timestamp,
      project: row.project ?? 'No project recorded',
      runNumber: row.run_number,
      model: row.model,
      feature: row.feature,
      status: row.status,
      inputTokens: row.prompt_tokens,
      outputTokens: row.completion_tokens,
      webSearchRequested: row.web_search,
      ...summarizeCost(row.cost, row.kind === 'attempt'),
    })),
    nextCursor: last && rows.length > PAGE_SIZE
      ? Buffer.from(JSON.stringify([last.timestamp, last.kind, last.seq])).toString('base64url') : null,
  };
}

module.exports = { aiRequestEconomics, summarizeCost, parseQuery };
