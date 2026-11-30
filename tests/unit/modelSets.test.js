import { describe, expect, test } from 'bun:test';
const { curatedSets, companies, perAnswer, runCost } = require('../../lib/modelSets');

const M = (id, created, inPerM, outPerM, extra = {}) => ({ id, name: id, provider: id.replace(/^~/, '').split('/')[0], alias: id.startsWith('~'),
  created, prompt_price: inPerM / 1e6, completion_price: outPerM / 1e6, ...extra });
const catalog = [
  M('openai/gpt-6-astra', 20, 3, 12), M('openai/gpt-6-astra-nano', 30, 0.05, 0.4), M('openai/gpt-6-astra-mini', 25, 0.3, 1.2),
  M('anthropic/claude-opus-5.5', 10, 5, 25), M('anthropic/claude-haiku-5.5', 11, 1, 5),
  M('deepseek/deepseek-v4.1', 5, 0.5, 2), M('deepseek/deepseek-v4.1:free', 5, 0, 0), M('deepseek/deepseek-r9-thinking', 50, 1, 4),
  M('google/gemini-4-flash-lite', 12, 0.1, 0.4), M('~openai/gpt-astra-latest', 99, 3, 12), M('acme/tiny-1', 1, 0.1, 0.2),
];

describe('curated model sets', () => {
  const sets = Object.fromEntries(curatedSets(catalog, [catalog[0], catalog[3]]).map((s) => [s.key, s]));
  test('free: free variants only, one per company', () => {
    expect(sets.free.ids).toEqual(['deepseek/deepseek-v4.1:free']);
  });
  test('popular: the flagship pick passed in', () => {
    expect(sets.popular.ids).toEqual(['openai/gpt-6-astra', 'anthropic/claude-opus-5.5']);
  });
  test('small / medium / large: newest model per major company in each output-price band; skips aliases, free and thinking variants', () => {
    expect(sets.small.ids).toEqual(['openai/gpt-6-astra-nano', 'google/gemini-4-flash-lite']); // < $1 / 1M out
    expect(sets.medium.ids).toEqual(['openai/gpt-6-astra-mini', 'anthropic/claude-haiku-5.5', 'deepseek/deepseek-v4.1']); // $1–$10
    expect(sets.large.ids).toEqual(['openai/gpt-6-astra', 'anthropic/claude-opus-5.5']); // $10+
    expect(Object.values(sets).every((s) => !s.ids.some((id) => id.startsWith('~') || id.includes('thinking')))).toBe(true);
    expect(sets.small.ids).not.toContain('acme/tiny-1'); // not a major AI company
  });
});

describe('company filter', () => {
  test('major companies first with display names and counts, then the rest', () => {
    const c = companies(catalog);
    expect(c.slice(0, 4).map((x) => x.label)).toEqual(['OpenAI', 'Anthropic', 'Google', 'DeepSeek']);
    expect(c.find((x) => x.id === 'openai')).toMatchObject({ count: 4, popular: true });
    expect(c.at(-1)).toMatchObject({ id: 'acme', label: 'acme', popular: false });
  });
});

describe('cost per answer and per run', () => {
  const model = M('openai/gpt-6-astra', 1, 3, 12);
  test('no history: typical tokens × list prices', () => {
    expect(perAnswer(model)).toMatchObject({ prompt_tokens: 120, completion_tokens: 750, source: 'default' });
    expect(perAnswer(model).cost).toBeCloseTo(120 * 3e-6 + 750 * 12e-6, 10);
  });
  test("history: this model's average tokens and billed cost", () => {
    const usage = { byModel: { 'openai/gpt-6-astra': { answers: 12, prompt_tokens: 200, completion_tokens: 1000, cost: 0.02 } } };
    expect(perAnswer(model, usage)).toMatchObject({ prompt_tokens: 200, completion_tokens: 1000, cost: 0.02, source: 'history', answers: 12 });
  });
  test('other models only: average tokens × this model price', () => {
    const usage = { byModel: {}, overall: { answers: 40, prompt_tokens: 100, completion_tokens: 500, cost: 0.001 } };
    const a = perAnswer(model, usage);
    expect(a.source).toBe('average');
    expect(a.cost).toBeCloseTo(100 * 3e-6 + 500 * 12e-6, 10);
  });
  test('run cost = per answer × questions, summed over models', () => {
    const r = runCost([model, M('x/y', 1, 0, 0)], 25);
    expect(r.per_answer).toBeCloseTo(perAnswer(model).cost, 10);
    expect(r.total).toBeCloseTo(perAnswer(model).cost * 25, 10);
    expect(r.tokens).toBe((120 + 750) * 25 * 2);
  });
});
