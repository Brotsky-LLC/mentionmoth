// Settings → AI features model selectors.
const { describe, test, expect } = require('bun:test');
const { modelOptions, assertKnownModel, priceLabel } = require('../../lib/modelOptions');

const m = (id, extra = {}) => ({ id, name: extra.name || id, provider: id.replace(/^~/, '').split('/')[0], alias: id.startsWith('~'), created: 0, prompt_price: 0.000001, completion_price: 0.000005, ...extra });
const catalog = [
  m('mistralai/mistral-large-3', { created: 5 }),
  m('anthropic/claude-haiku-5.5', { name: 'Anthropic: Claude Haiku 5.5', created: 10 }),
  m('anthropic/claude-opus-5.5', { name: 'Anthropic: Claude Opus 5.5', created: 20 }),
  m('~anthropic/claude-haiku-latest', { name: 'Anthropic: Claude Haiku Latest' }),
  m('~google/gemini-pro-latest'),
  m('openai/gpt-6-astra', { created: 30 }),
  m('deepseek/deepseek-v4.1:free', { prompt_price: 0, completion_price: 0 }),
  m('someco/tiny', { prompt_price: 0, completion_price: 0 }),
];

describe('modelOptions', () => {
  const groups = modelOptions(catalog);
  test('auto-updating aliases first, then popular providers in order, unknown providers last', () => {
    expect(groups.map((g) => g.label)).toEqual(['Always newest (auto-updating)', 'OpenAI', 'Anthropic', 'Mistral', 'someco']);
    expect(groups[0].items.map((i) => i.id)).toEqual(['~anthropic/claude-haiku-latest', '~google/gemini-pro-latest']);
  });
  test('newest model first within a provider', () => {
    expect(groups.find((g) => g.label === 'Anthropic').items.map((i) => i.id)).toEqual(['anthropic/claude-opus-5.5', 'anthropic/claude-haiku-5.5']);
  });
  test(':free duplicates are dropped', () => {
    expect(JSON.stringify(groups)).not.toContain(':free');
  });
  test('items carry name and price per million tokens', () => {
    expect(groups.find((g) => g.label === 'Anthropic').items[1]).toEqual({ id: 'anthropic/claude-haiku-5.5', name: 'Anthropic: Claude Haiku 5.5', price: '$1.00 in · $5.00 out /M', provider: 'anthropic' });
    expect(groups.at(-1).items[0].price).toBe('free');
  });
  test('a saved model that left the catalog is still selectable', () => {
    const g = modelOptions(catalog, { current: ['old/retired-model', '~anthropic/claude-haiku-latest', null] });
    expect(g[0]).toEqual({ label: 'Current (not in catalog)', items: [{ id: 'old/retired-model', name: 'old/retired-model', price: '', provider: '' }] });
  });
  test('empty or missing catalog', () => {
    expect(modelOptions(undefined)).toEqual([]);
    expect(modelOptions([], { current: ['x/y'] })[0].items[0].id).toBe('x/y');
  });
});

describe('priceLabel', () => {
  test('formats per-million prices', () => {
    expect(priceLabel({ prompt_price: 0.0000001, completion_price: 0.00006 })).toBe('$0.10 in · $60 out /M');
    expect(priceLabel({ prompt_price: 0, completion_price: 0 })).toBe('free');
  });
});

describe('assertKnownModel', () => {
  test('accepts catalog ids (trimmed)', () => {
    expect(assertKnownModel(' ~anthropic/claude-haiku-latest ', catalog)).toBe('~anthropic/claude-haiku-latest');
  });
  test('rejects unknown or empty ids with a 400', () => {
    for (const bad of ['gpt-4', '', null]) {
      try { assertKnownModel(bad, catalog); throw new Error('should throw'); } catch (e) { expect(e.status).toBe(400); }
    }
  });
  test('offline (no catalog) accepts any non-empty id', () => {
    expect(assertKnownModel('anything/goes', [])).toBe('anything/goes');
  });
});
