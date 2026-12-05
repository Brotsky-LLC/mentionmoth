const db = require('./db');
const { estimateQuarterCredits, featureQuarterCredits } = require('./checkCreditQuote');
const { assertAdmin, AdminError } = require('./adminAccess');

const PAGE_SIZE = 50;

// Saved AI activity: one row per answer, per answer's combined scoring, and per AI feature.
const HISTORY = `
      SELECT 'answer' AS kind, r.seq, r.created_at, r.project_id, r.run_id,
        COALESCE(NULLIF(r.resolved_model,''),r.model_id) AS model, 'Answer' AS feature, r.status,
        r.prompt_tokens, r.completion_tokens, ru.web_search <> 0 AS web_search, r.cost
      FROM responses r JOIN runs ru ON ru.id = r.run_id
      WHERE r.status IN ('ok','error')
      UNION ALL
      SELECT 'scoring', r.seq, r.created_at, r.project_id, r.run_id,
        NULLIF(r.judge_model,''), 'Answer scoring (combined)', 'recorded', r.judge_prompt_tokens, r.judge_completion_tokens, NULL, r.judge_cost
      FROM responses r WHERE r.judged = 1 OR r.judge_cost > 0
      UNION ALL
      SELECT 'insight', i.seq, i.created_at, i.project_id, NULL,
        NULLIF(i.model,''), i.kind, 'recorded', NULL, NULL, NULL, i.cost
      FROM insights i WHERE NULLIF(i.model,'') IS NOT NULL OR i.cost > 0
`;
const KINDS = ['answer', 'scoring', 'insight', 'attempt'];
const invalid = () => new AdminError(400, 'Invalid AI request filter or page.');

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

// What customers pay credits for, by the check-credit policy (lib/checkCreditQuote.js): answers, answer
// scoring and run summaries. Everything else (question ideas and variants, briefs, chat, actions, field
// suggestions, logo discovery, project autofill) is a platform cost: no credits, no revenue.
const BILLED_INSIGHTS = { run_summary: 'summary' };
function billable(kind, feature) {
  if (kind === 'answer' || kind === 'scoring') return true;
  if (kind === 'insight') return Object.hasOwn(BILLED_INSIGHTS, feature);
  if (kind === 'attempt') return feature === 'Answer' || feature === 'Answer scoring';
  return false;
}

// Check credits a request used: one credit per cent of model cost, rounded up to a quarter, with minimums
// for scoring and summaries. Platform-cost requests use none.
function creditsUsed(kind, feature, cost) {
  if (cost == null) return null;
  if (!billable(kind, feature)) return 0;
  const quarters = kind === 'scoring' || feature === 'Answer scoring' ? featureQuarterCredits('scoring', cost)
    : kind === 'insight' ? featureQuarterCredits(BILLED_INSIGHTS[feature], cost)
      : estimateQuarterCredits(cost);
  return quarters == null ? null : quarters / 4;
}

/**
 * Estimated revenue and gross profit: credits used × what a credit earns on the organization's current
 * plan (from the billing provider). Free plans earn nothing, so their requests show the model cost as a loss.
 * Unknown without a cost, a plan, or a provider rate.
 */
function estimateEconomics({ kind, feature, cost, plan, exact, source = null }, rateFor = defaultRate) {
  const base = summarizeCost(cost, exact);
  const credits = creditsUsed(kind, feature, base.recordedModelCostUsd);
  // Platform costs are ours whatever the organization's plan: no credits, no revenue.
  if (!billable(kind, feature)) {
    return { ...base, creditsUsed: credits, creditSource: 'platform', revenuePerCreditUsd: 0, plan: plan ?? null,
      revenueUsd: base.recordedModelCostUsd == null ? null : 0, grossProfitUsd: base.recordedModelCostUsd == null ? null : round(-base.recordedModelCostUsd) };
  }
  const creditSource = plan ? source ?? (plan === 'free' ? 'free' : 'subscription') : null;
  const rate = !plan ? null : creditSource === 'free' || creditSource === 'over_allowance' ? 0 : rateFor(plan, creditSource);
  const revenue = credits != null && typeof rate === 'number' && Number.isFinite(rate) ? round(credits * rate) : null;
  return {
    ...base, creditsUsed: credits, creditSource, revenuePerCreditUsd: typeof rate === 'number' ? rate : null, plan: plan ?? null,
    revenueUsd: revenue, grossProfitUsd: revenue != null && base.recordedModelCostUsd != null ? round(revenue - base.recordedModelCostUsd) : null,
  };
}
const round = (n) => Math.round(n * 1e8) / 1e8;
function defaultRate(plan, source) {
  const rate = require('./extensions/billing').billingProvider().entitlements?.revenuePerCredit?.(plan, source);
  return typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 ? rate : null;
}

/**
 * Where each request's credits came from. Credits aren't debited yet, so this replays each organization's
 * usage in order within its calendar month (UTC): a paid plan's monthly allowance is used first
 * ('subscription'), then prepaid packs if the organization bought any ('credit_pack'), else 'over_allowance'.
 * Free-plan organizations use 'free'. Uses the organization's current plan.
 */
async function creditSources(page, { monthlyCredits = defaultMonthlyCredits, hasPacks = defaultHasPacks } = {}) {
  const keyed = page.filter((r) => r.organization_id && r.plan && r.plan !== 'free' && r.kind !== 'attempt' && r.cost > 0 && billable(r.kind, r.feature));
  const out = new Map();
  if (!keyed.length) return out;
  const orgs = [...new Set(keyed.map((r) => r.organization_id))];
  const months = [...new Set(keyed.map((r) => r.timestamp.slice(0, 7)))];
  // Same quarter-credit policy as creditsUsed(), in SQL, so the running total matches the rows.
  const usage = await db.prepare(`
    WITH history AS (${HISTORY}), priced AS (
      SELECT h.kind, h.seq, p.owned_organization_id AS org,
        CASE WHEN h.kind = 'insight' AND h.feature <> 'run_summary' THEN 0
          ELSE GREATEST(CASE WHEN h.kind = 'scoring' THEN 1 WHEN h.kind = 'insight' THEN 4 ELSE 0 END, CEIL(h.cost * 400 - 1e-9)) END::int AS quarters,
        to_char(h.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, h.created_at
      FROM history h JOIN projects p ON p.id = h.project_id
      WHERE h.cost > 0 AND p.owned_organization_id = ANY(?::uuid[])
        AND to_char(h.created_at AT TIME ZONE 'UTC', 'YYYY-MM') = ANY(?::text[])
    )
    SELECT kind, seq, org, SUM(quarters) OVER (PARTITION BY org, month ORDER BY created_at, kind, seq) AS running
    FROM priced`).all(orgs, months);
  const running = new Map(usage.map((u) => [u.kind + ':' + u.seq, Number(u.running) / 4]));
  const packs = await hasPacks(orgs);
  for (const r of keyed) {
    const used = running.get(r.kind + ':' + r.seq);
    const allowance = monthlyCredits(r.plan);
    if (used == null || allowance == null) continue;
    out.set(r.kind + ':' + r.seq, used <= allowance ? 'subscription' : packs.has(r.organization_id) ? 'credit_pack' : 'over_allowance');
  }
  return out;
}
function defaultMonthlyCredits(plan) {
  const n = require('./extensions/billing').billingProvider().entitlements?.monthlyCredits?.(plan);
  return typeof n === 'number' && n > 0 ? n : null;
}
async function defaultHasPacks(orgs) {
  // credit_pack_grants belongs to the billing provider; without it nobody has packs.
  const rows = await db.prepare(`SELECT DISTINCT organization_id FROM credit_pack_grants WHERE mode='live' AND organization_id = ANY(?::uuid[])`).all(orgs).catch(() => []);
  return new Set(rows.map((r) => r.organization_id));
}

async function aiRequestEconomics(access, params = new URLSearchParams()) {
  assertAdmin(access);
  const { kind, after } = parseQuery(params);
  const rows = await db.prepare(`
    WITH history AS (
${HISTORY}    ), page AS (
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
      p.name AS project, o.project_plan AS plan, o.id AS organization_id, ru.number AS run_number, page.model, page.feature, page.status, page.prompt_tokens,
      page.completion_tokens, page.web_search, page.cost
    FROM page LEFT JOIN projects p ON p.id = page.project_id
    LEFT JOIN owned_organizations o ON o.id = p.owned_organization_id
    LEFT JOIN runs ru ON ru.id = page.run_id
    ORDER BY page.created_at DESC, page.kind DESC, page.seq DESC
  `).all(kind, kind, kind, kind, after?.[0] ?? null, after?.[0] ?? null, after?.[1] ?? null, after?.[2] ?? null, PAGE_SIZE + 1);

  const page = rows.slice(0, PAGE_SIZE);
  const sources = await creditSources(page);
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
      ...estimateEconomics({ kind: row.kind, feature: row.feature, cost: row.cost, plan: row.plan, exact: row.kind === 'attempt',
        source: sources.get(row.kind + ':' + row.seq) }),
    })),
    nextCursor: last && rows.length > PAGE_SIZE
      ? Buffer.from(JSON.stringify([last.timestamp, last.kind, last.seq])).toString('base64url') : null,
  };
}

module.exports = { aiRequestEconomics, summarizeCost, billable, creditsUsed, creditSources, estimateEconomics, parseQuery };
