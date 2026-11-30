const { expect, test } = require('bun:test');
const { estimateQuarterCredits } = require('../../lib/checkCreditQuote');

test('preview credits round per check, including cost changes due to search', () => {
  expect(estimateQuarterCredits(0.000536)).toBe(1);
  expect(estimateQuarterCredits(0.007536)).toBe(4);
  expect(estimateQuarterCredits(0.048)).toBe(20);
  expect(estimateQuarterCredits(0.055)).toBe(22);
  expect(estimateQuarterCredits(0.025 + 0.05)).toBe(30);
  expect(estimateQuarterCredits(0.00250001)).toBe(2);
  expect(estimateQuarterCredits(0)).toBe(0);
  expect(estimateQuarterCredits(-1)).toBeNull();
  expect(estimateQuarterCredits(Infinity)).toBeNull();
  expect(estimateQuarterCredits(Number.MAX_SAFE_INTEGER)).toBeNull();
});
