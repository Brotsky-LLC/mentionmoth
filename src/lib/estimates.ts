// Cost estimates shared by the server (lib/modelSets.js, lib/runner.js) and the browser (Models page). No imports.
// Prices are per token (OpenRouter's pricing fields), so an answer costs tokens in × input price + tokens out × output price.

/** Tokens per answer when there's no history yet: a question plus system prompt in, a typical recommendation answer out. */
export const DEFAULT_PROMPT_TOKENS = 120;
export const DEFAULT_COMPLETION_TOKENS = 750;

export type UsageRow = { answers: number; prompt_tokens: number | null; completion_tokens: number | null; cost: number | null };
export type Usage = { byModel?: Record<string, UsageRow>; overall?: UsageRow };
export type PricedModel = { id: string; prompt_price?: number; completion_price?: number };

/**
 * Expected tokens and cost of one answer from `model`. Uses this model's own past answers when there are any,
 * else the average across all models, else defaults. With history, the billed cost (web search and reasoning
 * included) beats list price.
 */
export function perAnswer(model: PricedModel, usage: Usage = {}) {
  const own = usage.byModel?.[model.id];
  const base = own?.answers ? own : usage.overall?.answers ? usage.overall : null;
  const prompt_tokens = Math.round(base?.prompt_tokens || DEFAULT_PROMPT_TOKENS);
  const completion_tokens = Math.round(base?.completion_tokens || DEFAULT_COMPLETION_TOKENS);
  const priced = prompt_tokens * (model.prompt_price || 0) + completion_tokens * (model.completion_price || 0);
  const cost = own?.answers && own.cost != null ? own.cost : priced;
  const source: 'history' | 'average' | 'default' = own?.answers ? 'history' : base ? 'average' : 'default';
  return { prompt_tokens, completion_tokens, cost, source, answers: own?.answers || 0 };
}

/** Cost of asking `questions` questions once to each of `models`: per model and in total. */
export function runCost(models: PricedModel[], questions: number, usage?: Usage) {
  const rows = models.map((m) => {
    const a = perAnswer(m, usage);
    return { id: m.id, ...a, per_run: a.cost * questions, tokens_per_run: (a.prompt_tokens + a.completion_tokens) * questions };
  });
  return {
    questions, rows,
    per_answer: rows.reduce((s, r) => s + r.cost, 0),
    total: rows.reduce((s, r) => s + r.per_run, 0),
    tokens: rows.reduce((s, r) => s + r.tokens_per_run, 0),
  };
}
