import { describe, expect, test } from 'bun:test';
const { normalizeSuggestions, mergeCompetitors } = require('../../lib/competitors');

const existing = [{ name: 'TrackTik', terms: ['TrackTik', 'Track Tik'] }];
const brand = ['MyGuardForce', 'myguardforce.com'];

describe('competitors found in an answer', () => {
  test('drops the brand and duplicates, marks ones already tracked, keeps aliases', () => {
    const out = normalizeSuggestions([
      { name: 'Track Tik' }, { name: 'MyGuardForce' }, { name: 'Silvertrac', aliases: ['silvertrac.com', 'Silvertrac Software'] },
      { name: 'silvertrac' }, 'Deputy', { name: '' }, null,
    ], existing, brand);
    expect(out).toEqual([
      { name: 'Track Tik', terms: ['Track Tik'], existing: 'TrackTik' },
      { name: 'Silvertrac', terms: ['Silvertrac', 'silvertrac.com', 'Silvertrac Software'] },
      { name: 'Deputy', terms: ['Deputy'] },
    ]);
  });
  test('handles a missing or malformed reply', () => {
    expect(normalizeSuggestions(undefined, existing, brand)).toEqual([]);
    expect(normalizeSuggestions({ competitors: 'x' }, existing, brand)).toEqual([]);
  });
});

describe('merging into the project', () => {
  test('adds new competitors and folds matches into the existing entry as extra terms', () => {
    const { list, added } = mergeCompetitors(existing, [
      { name: 'Silvertrac', terms: ['Silvertrac', 'silvertrac.com'] },
      { name: 'Track-Tik', terms: ['Track-Tik', 'tracktik.com', 'TrackTik'] },
    ]);
    expect(added).toBe(1);
    expect(list).toEqual([
      { name: 'TrackTik', terms: ['TrackTik', 'Track Tik', 'tracktik.com'] },
      { name: 'Silvertrac', terms: ['Silvertrac', 'silvertrac.com'] },
    ]);
    expect(existing[0].terms).toEqual(['TrackTik', 'Track Tik']); // input not mutated
  });
});
