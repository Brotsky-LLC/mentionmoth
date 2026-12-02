import { isStripeCheckoutUrl } from '../server/stripeCheckoutUrl';
import { projectPlanNames, type ProjectPlan, type ProjectUsage } from '@mentionmoth/host';

// Display catalog for the Plans & usage page. Prices and entitlements must match
// the server-side Stripe catalogs (server/stripeSandbox.js owned plans and
// server/stripeLiveOrgConfig.js), which re-verify every price before Checkout.
export type PaidPlan = Exclude<ProjectPlan, 'free'>;
export type BillingMode = 'sandbox' | 'live';

export type PlanOffer = { plan: ProjectPlan; name: string; price: string; cadence: string; summary: string; features: readonly string[] };

export const planOffers: readonly PlanOffer[] = [
  { plan: 'free', name: 'Free', price: '$0', cadence: 'forever', summary: 'Try MentionMoth on a single project.',
    features: ['1 project', '100 check credits'] },
  { plan: 'starter', name: 'Starter', price: '$39', cadence: 'per month', summary: 'For a small brand tracking a few products.',
    features: ['Up to 3 projects', '400 check credits each month'] },
  { plan: 'team', name: 'Team', price: '$99', cadence: 'per month', summary: 'For teams sharing one credit pool.',
    features: ['Up to 10 projects', '1,000 shared check credits each month'] },
  { plan: 'agency', name: 'Agency', price: '$249', cadence: 'per month', summary: 'For agencies running many client projects.',
    features: ['Unlimited projects', 'Included check credits to be announced'] },
];

/** Live Checkout only sells plans with an approved monthly credit grant (Agency has none yet). */
export const liveCheckoutPlans: readonly PaidPlan[] = ['starter', 'team'];

export type LiveBillingStatus = {
  enabled: boolean; configured?: boolean; canManage?: boolean; canPortal?: boolean; checkoutPending?: boolean; pendingPlan?: PaidPlan | null;
  subscription?: { plan: PaidPlan; status: string; cancelAtPeriodEnd: boolean } | null;
};
const endedStatuses = new Set(['canceled', 'incomplete_expired']);
export const planRank: Record<ProjectPlan, number> = { free: 0, starter: 1, team: 2, agency: 3 };
const hasCurrentSubscription = (status?: LiveBillingStatus | null) => !!status?.subscription && !endedStatuses.has(status.subscription.status);

/**
 * Plans a live owner may buy with a new Checkout: only plans above the current one, and
 * never while a Stripe subscription is current (that one is changed in the portal instead).
 */
export function liveCheckoutChoices(status: LiveBillingStatus | null | undefined, currentPlan?: ProjectPlan): PaidPlan[] {
  if (!status?.enabled || !status.canManage || hasCurrentSubscription(status)) return [];
  return liveCheckoutPlans.filter((plan) => planRank[plan] > planRank[currentPlan ?? 'free']);
}

/** Plans a current subscriber can switch to through Stripe's confirmation page. */
export function liveSwitchChoices(status: LiveBillingStatus | null | undefined): PaidPlan[] {
  if (!status?.canPortal || !hasCurrentSubscription(status)) return [];
  return liveCheckoutPlans.filter((plan) => plan !== status.subscription!.plan);
}

export type PlanCardAction =
  | { kind: 'checkout'; plan: PaidPlan; label: string }
  | { kind: 'switch'; plan: PaidPlan; label: string }
  | { kind: 'current'; label: string }
  | { kind: 'unavailable'; label: string }
  | null;

/**
 * One action per plan card. `currentPlan` is the organization's real plan; in sandbox mode
 * `testPlan` is the plan of a non-terminal Stripe test subscription, which never changes limits.
 */
export function planCardActions({ mode, choices, switchable = [], currentPlan, testPlan, checkoutPending, canManage }: {
  mode: BillingMode | null;
  choices: readonly string[];
  /** Plans reachable by changing the current subscription in Stripe. */
  switchable?: readonly string[];
  currentPlan?: ProjectPlan;
  testPlan?: string | null;
  checkoutPending?: boolean;
  canManage?: boolean;
}): Record<ProjectPlan, PlanCardAction> {
  const actions = {} as Record<ProjectPlan, PlanCardAction>;
  for (const { plan, name } of planOffers) {
    if (plan === currentPlan) actions[plan] = { kind: 'current', label: 'Current plan' };
    else if (mode === 'sandbox' && plan === testPlan) actions[plan] = { kind: 'current', label: 'Active test plan' };
    else if (plan !== 'free' && mode && switchable.includes(plan)) {
      const from = (testPlan as ProjectPlan | null | undefined) ?? currentPlan ?? 'free';
      actions[plan] = { kind: 'switch', plan, label: `${planRank[plan] > planRank[from] ? 'Upgrade' : 'Switch'} to ${name}` };
    } else if (plan !== 'free' && mode && choices.includes(plan)) {
      const upgrade = (currentPlan ?? 'free') !== 'free';
      actions[plan] = { kind: 'checkout', plan, label: mode === 'live' ? `${upgrade ? 'Upgrade' : 'Subscribe'} to ${name}`
        : checkoutPending ? `Resume ${name} test checkout` : `Test ${name} checkout` };
    } else if (plan !== 'free' && mode && canManage && !checkoutPending && !testPlan && (currentPlan ?? 'free') === 'free') {
      actions[plan] = { kind: 'unavailable', label: 'Not available for checkout yet' };
    } else actions[plan] = null;
  }
  return actions;
}

/** Only follow redirects to Stripe-hosted Checkout or the billing portal. */
export function verifiedStripeRedirect(url: string, kind: 'checkout' | 'portal'): string {
  let target: URL | null = null;
  try { target = new URL(url); } catch { /* rejected below */ }
  const ok = target && !target.username && !target.password && (kind === 'checkout'
    ? isStripeCheckoutUrl(target)
    : target.origin === 'https://billing.stripe.com' && target.pathname.startsWith('/p/'));
  if (!ok || !target) throw new Error(kind === 'checkout' ? 'Stripe checkout could not be verified.' : 'Stripe billing portal could not be verified.');
  return target.href;
}

/** Project slot meter for the usage summary. Over-limit organizations show a full, warning-toned bar. */
export function projectUsageMeter(usage: ProjectUsage) {
  const planName = projectPlanNames[usage.plan];
  if (usage.limit === null) return { planName, percent: null, over: false, label: `${usage.used} ${usage.used === 1 ? 'project' : 'projects'} · Unlimited projects` };
  const percent = usage.limit <= 0 ? 100 : Math.min(100, Math.round((usage.used / usage.limit) * 100));
  return { planName, percent, over: usage.used > usage.limit, label: `${usage.used} of ${usage.limit} project slots used` };
}
