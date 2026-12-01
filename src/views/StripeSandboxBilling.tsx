import { OrganizationSwitcher, useAuth } from '@clerk/nextjs';
import { useRef, useState } from 'react';
import { api, useApi } from '../lib/api';
import { Button } from '../components/ui';

type Plan = 'starter' | 'team' | 'agency';
type Billing = {
  enabled: boolean;
  orgId?: string;
  orgSlug?: string;
  availablePlans?: Plan[];
  canManage?: boolean;
  canPortal?: boolean;
  checkoutPending?: boolean;
  pendingPlan?: Plan | null;
  subscription?: { plan: Plan; status: string; cancelAtPeriodEnd: boolean; testCredits: number | null; testProjects: number | null } | null;
};
const names = { starter: 'Starter', team: 'Team', agency: 'Agency' };
const terminal = new Set(['canceled', 'incomplete_expired']);

export function StripeSandboxBilling() {
  return process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ? <OrgSandboxBilling /> : <SandboxBillingControls />;
}

function OrgSandboxBilling() {
  const { isLoaded, orgId } = useAuth();
  if (!isLoaded) return null;
  return <>
    <div className="mt-5 flex flex-wrap items-center gap-3 text-sm">
      <span className="font-medium">Billing organization</span>
      <OrganizationSwitcher hidePersonal afterSelectOrganizationUrl="/app#/plans" />
    </div>
    {orgId ? <SandboxBillingControls key={orgId} activeOrgId={orgId} /> : <p className="mt-2 text-sm text-muted-foreground">Select an organization to see its billing options.</p>}
  </>;
}

/** App-owned plans route; never uses or renders the Clerk organization switcher. */
export function OwnedStripeSandboxBilling({ orgSlug }: { orgSlug: string }) {
  return <SandboxBillingControls key={orgSlug} orgSlug={orgSlug} />;
}

function SandboxBillingControls({ activeOrgId, orgSlug }: { activeOrgId?: string; orgSlug?: string } = {}) {
  const path = orgSlug ? '/billing/sandbox/organization?' + new URLSearchParams({ org: orgSlug }) : '/billing/sandbox';
  const { data, error, reload } = useApi<Billing>(path);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const inFlight = useRef(false);
  if (data?.enabled && ((activeOrgId && data.orgId !== activeOrgId) || (orgSlug && data.orgSlug !== orgSlug))) return <p className="mt-3 text-sm text-muted-foreground">Switching billing organization…</p>;
  if (!data?.enabled) return error ? <p className="mt-3 text-sm text-muted-foreground">Sandbox billing status is unavailable.</p> : null;

  async function go(action: 'checkout' | 'portal', plan?: Plan) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(plan || action);
    setActionError('');
    try {
      const result = await api<{ url: string }>(path, { body: { action, ...(!orgSlug && { orgId: data?.orgId }), ...(plan && { plan }) } });
      window.location.assign(result.url);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not open Stripe sandbox.');
      void reload(true);
      setBusy(null);
      inFlight.current = false;
    }
  }

  const sub = data.subscription;
  const available = !sub || terminal.has(sub.status);
  const choices: Plan[] = data.pendingPlan ? [data.pendingPlan] : data.availablePlans ?? ['starter', 'team'];
  return <section aria-label="Stripe sandbox" className="mt-5 rounded-lg border border-border p-4">
    <h3 className="font-semibold">Stripe sandbox{orgSlug && ' · TEST ONLY'}</h3>
    <p className="mt-1 text-sm text-muted-foreground">Test payments only. Sandbox subscriptions do not change your usage limits or grant spendable credits.</p>
    <p className="mt-2 text-sm" role="status">
      {sub ? <>{names[sub.plan]} test subscription: {sub.status.replaceAll('_', ' ')}.
        {sub.cancelAtPeriodEnd && ' Cancels at the end of the billing period.'}
        {sub.status === 'active' && <> Simulated allowance: {sub.testProjects === null ? 'Unlimited projects' : `${sub.testProjects} ${sub.testProjects === 1 ? 'project' : 'projects'}`}
          {sub.testCredits === null ? '' : ` · ${sub.testCredits.toLocaleString()} check credits` }.</>}</>
        : data.checkoutPending ? 'Test checkout pending. Refresh after completing it in Stripe.' : 'No sandbox subscription.'}
    </p>
    {orgSlug && !data.canManage && <p className="mt-2 text-sm text-muted-foreground">Only an organization owner can manage test billing.</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      {data.canManage && available && choices.map((plan) => <Button key={plan} size="sm" type="button"
        disabled={!!busy} loading={busy === plan} onClick={() => void go('checkout', plan)}>
        {data.checkoutPending ? `Resume ${names[plan]} test checkout` : `Test ${names[plan]} checkout`}
      </Button>)}
      {data.canPortal && <Button size="sm" type="button" disabled={!!busy}
        loading={busy === 'portal'} onClick={() => void go('portal')}>Manage test billing in Stripe</Button>}
      <Button size="sm" type="button" disabled={!!busy} onClick={() => void reload(true)}>Refresh test status</Button>
    </div>
    {actionError && <p className="mt-3 text-sm text-destructive" role="alert">{actionError}</p>}
  </section>;
}
