export type SandboxPlan = 'starter' | 'team' | 'agency';
export const sandboxPlanNames = { starter: 'Starter', team: 'Team', agency: 'Agency' } as const;
const legacyPlans: SandboxPlan[] = ['starter', 'team'];
const terminal = new Set(['canceled', 'incomplete_expired']);

export type SandboxBillingStatus = {
  enabled: boolean;
  orgId?: string;
  orgSlug?: string;
  availablePlans?: SandboxPlan[];
  canManage?: boolean;
  canPortal?: boolean;
  checkoutPending?: boolean;
  pendingPlan?: SandboxPlan | null;
  subscription?: { plan: SandboxPlan; status: string; cancelAtPeriodEnd: boolean; testCredits: number | null; testProjects: number | null } | null;
};

export function usesOwnedSandboxBilling(slug: string) {
  return slug === 'brotsky' || slug === 'brotsky-llc';
}

export function sandboxBillingView(
  data: SandboxBillingStatus | null,
  { loading, error, orgSlug, activeOrgId }: { loading: boolean; error: string | null; orgSlug?: string; activeOrgId?: string },
) {
  if (error) return { state: 'error' } as const;
  if (loading || !data) return { state: 'loading' } as const;
  if (!data.enabled) return { state: 'disabled' } as const;
  if ((orgSlug && data.orgSlug !== orgSlug) || (activeOrgId && data.orgId !== activeOrgId)) {
    return { state: 'mismatch' } as const;
  }

  const offered = [...new Set(data.availablePlans ?? (orgSlug ? [] : legacyPlans))]
    .filter(plan => Object.hasOwn(sandboxPlanNames, plan));
  const canStart = data.canManage && (!data.subscription || terminal.has(data.subscription.status));
  const choices = !canStart ? [] : data.checkoutPending
    ? offered.filter(plan => plan === data.pendingPlan)
    : offered;
  // A current test subscription changes plan on Stripe's confirmation page, not a second checkout.
  const current = data.subscription && !terminal.has(data.subscription.status) ? data.subscription.plan : null;
  const switchable = data.canManage && data.canPortal && current ? offered.filter(plan => plan !== current) : [];
  return { state: 'ready', choices, switchable } as const;
}
