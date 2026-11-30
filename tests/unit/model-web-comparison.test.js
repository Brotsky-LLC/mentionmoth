import { expect, test } from 'bun:test';
const { canCompareWebTool } = require('../../lib/searchComparison');

test('a model is eligible for a paired web-tool run only when web can be toggled', () => {
  expect(canCompareWebTool({ id: 'openai/matched', web_mode: 'tool', supports_tools: true })).toBe(true);
  expect(canCompareWebTool({ id: '~anthropic/matched', supports_tools: null })).toBe(true);
  for (const model of [
    { id: 'openai/matched', web_mode: 'none' },
    { id: 'openai/matched', web_mode: 'native' },
    { id: 'openai/matched', web_mode: 'tool', supports_tools: false },
    { id: 'auto:perplexity' },
    { id: '~perplexity/example' },
    { id: 'openrouter/example:online' },
  ]) expect(canCompareWebTool(model)).toBe(false);
});
