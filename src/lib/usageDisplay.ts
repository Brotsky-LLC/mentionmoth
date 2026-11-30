import { money } from './format';

const credits = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });

// Only metered credits are customer usage. Do not turn a historical provider
// bill or an estimated dollar cost into a claimed credit debit.
export function checkCredits(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 'Check credits unavailable';
  return `${value > 0 && value < 0.001 ? '<0.001' : credits.format(value)} check ${value === 1 ? 'credit' : 'credits'}`;
}

export function usageDisplay(showProviderCosts: boolean, cost: number | null | undefined, meteredCredits: unknown): string {
  return showProviderCosts && cost != null ? money(cost) : checkCredits(meteredCredits);
}


export function organizationBalanceLabel(balance: unknown): string {
  return typeof balance === 'number' && Number.isFinite(balance) && balance >= 0
    ? `${checkCredits(balance)} remaining` : 'Balance not available yet';
}
