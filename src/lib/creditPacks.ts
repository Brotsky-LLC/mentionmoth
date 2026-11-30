// Prepaid add-ons for subscribers. Amounts are one-time USD cents.
// This is a pricing preview, not a Stripe checkout or entitlement catalog.
const packAmounts = [
  { credits: 100, cents: 1000 },
  { credits: 500, cents: 4500 },
  { credits: 1000, cents: 8500 },
] as const;

const baselineCentsPerCredit = packAmounts[0].cents / packAmounts[0].credits;
export const creditPacks = packAmounts.map((pack) => ({
  ...pack,
  savingsPercent: Math.round(100 * (1 - pack.cents / (pack.credits * baselineCentsPerCredit))),
}));
