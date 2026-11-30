import { expect, test } from 'bun:test';
import { creditPacks } from '../../src/lib/creditPacks';

test('credit pack prices apply a 10% and 15% discount against the 100-credit baseline', () => {
  expect(creditPacks).toEqual([
    { credits: 100, cents: 1000, savingsPercent: 0 },
    { credits: 500, cents: 4500, savingsPercent: 10 },
    { credits: 1000, cents: 8500, savingsPercent: 15 },
  ]);
});
