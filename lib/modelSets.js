// Curated model sets and cost estimates for the Models page and the run dialog. Pure functions (no I/O) so they're
// easy to test; lib/api.js feeds them the live OpenRouter catalog and usage from past answers.
const { POPULAR_PROVIDERS, providerLabel } = require('./openrouter');

// Price bands for the size sets, by output price per 1M tokens (what dominates an answer's cost).
const TIERS = {
  small: { label: 'Small', max: 1, blurb: 'Fast, cheap models (under $1 per 1M output tokens)' },
  medium: { label: 'Medium', min: 1, max: 10, blurb: 'Mid-price models ($1–$10 per 1M output tokens)' },
  large: { label: 'Large', min: 10, blurb: 'Flagship models ($10+ per 1M output tokens)' },
};

const SKIP = /(^|[-/:._])(beta|extended|thinking|batch|embed|vision|audio|realtime|image|codex|coder|code|guard|distill|online|research|tts|exp|agent|preview)([-/:._]|$)/i;
const isFree = (m) => m.id.endsWith(':free') || (m.prompt_price === 0 && m.completion_price === 0);
const outPerM = (m) => (m.completion_price || 0) * 1e6;
const usable = (m) => !m.alias && !String(m.id).startsWith('auto:') && !SKIP.test(m.id.replace(/:free$/, ''));
const newest = (list) => [...list].sort((a, b) => (b.created || 0) - (a.created || 0))[0] || null;

/** Newest usable model per popular company that passes `test`. One per company, in POPULAR_PROVIDERS order. */
function perCompany(models, test) {
  const out = [];
  for (const p of POPULAR_PROVIDERS) {
    if (p === 'meta-llama' && out.some((m) => m.provider === 'meta')) continue;
    const m = newest(models.filter((x) => x.provider === p && usable(x) && test(x)));
    if (m) out.push(m);
  }
  return out;
}

/**
 * Curated sets: free, popular (flagships people ask), and small / medium / large by price.
 * `popular` is the existing flagship pick (openrouter.pickPopular) so both pages agree.
 */
function curatedSets(models, popular = []) {
  const inTier = (t) => (m) => !isFree(m) && outPerM(m) >= (t.min ?? 0) && (t.max == null || outPerM(m) < t.max);
  return [
    { key: 'free', label: 'Free', blurb: 'Free variants on OpenRouter (rate-limited, $0)', models: perCompany(models, isFree) },
    { key: 'popular', label: 'Popular', blurb: 'The flagship assistant from each major AI company', models: popular },
    ...Object.entries(TIERS).map(([key, t]) => ({ key, label: t.label, blurb: t.blurb, models: perCompany(models, inTier(t)) })),
  ].map((s) => ({ ...s, ids: s.models.map((m) => m.id) }));
}

/** Companies in the catalog, popular ones first, with display names and model counts (for the company filter). */
function companies(models) {
  const counts = new Map();
  for (const m of models) counts.set(m.provider, (counts.get(m.provider) || 0) + 1);
  const rank = (p) => { const i = POPULAR_PROVIDERS.indexOf(p); return i < 0 ? 999 : i; };
  return [...counts.entries()].map(([id, count]) => ({ id, label: providerLabel(id), count, popular: rank(id) < 999 }))
    .sort((a, b) => rank(a.id) - rank(b.id) || a.label.localeCompare(b.label));
}

// Estimates live in src/lib/estimates.ts so the browser and the server compute the same numbers.
const { perAnswer, runCost, DEFAULT_PROMPT_TOKENS, DEFAULT_COMPLETION_TOKENS } = require('../src/lib/estimates.ts');

module.exports = { curatedSets, companies, perAnswer, runCost, isFree, TIERS, DEFAULT_PROMPT_TOKENS, DEFAULT_COMPLETION_TOKENS };
