import { expect, test } from 'bun:test';
import { openRouterKeyCard } from '../../src/lib/openrouterKeyCard';

const quota = { defaultLimit: 10, overrideLimit: null, limit: 10, used: 0, remaining: 10 };

test('the hosted app does not show the global OpenRouter key card', () => {
  expect(openRouterKeyCard({ hosted: true, free_quota: null })).toBeNull();
});

test('a self-hosted install keeps the global key card (it is also the first-run screen)', () => {
  expect(openRouterKeyCard({ hosted: false, free_quota: null })).toBe('global');
  expect(openRouterKeyCard({})).toBe('global');
  // Before /api/status loads, nothing tells us the app is hosted.
  expect(openRouterKeyCard(null)).toBe('global');
});

test('a bring-your-own-key organization always sees its own key card', () => {
  expect(openRouterKeyCard({ hosted: true, free_quota: quota })).toBe('organization');
  expect(openRouterKeyCard({ hosted: false, free_quota: quota })).toBe('organization');
});
