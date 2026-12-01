import { OrganizationSwitcher, useAuth } from '@clerk/nextjs';
import { useRef, useState } from 'react';
import { api, useApi } from '../lib/api';
import { Button } from '../components/ui';

import { sandboxBillingView, sandboxPlanNames as names, type SandboxBillingStatus, type SandboxPlan } from '../lib/sandboxBillingView';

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
  const { data, error, loading, reload } = useApi<SandboxBillingStatus>(path);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const inFlight = useRef(false);
  const view = sandboxBillingView(data, { error, loading, orgSlug, activeOrgId });
  if (view.state !== 'ready' || !data) {
    // Keep the legacy preview unobtrusive; the owned Plans page must explain a missing upgrade.
    if (!orgSlug && view.state !== 'error' && view.state !== 'mismatch') return null;
    return <section aria-label="Stripe sandbox" className="my-4 rounded-lg border border-border p-4">
      <h3 className="font-semibold">{orgSlug ? 'Test a plan upgrade' : 'Stripe sandbox'}</h3>
      <p className="mt-1 text-sm text-muted-foreground" role={view.state === 'error' ? 'alert' : 'status'}>
        {view.state === 'disabled' ? 'Test upgrades are not available for this organization right now.'
          : view.state === 'error' ? 'Sandbox billing status is unavailable.'
          : view.state === 'mismatch' ? 'Sandbox billing could not be verified for this organization.'
          : 'Checking test upgrade availability…'}
      </p>
      {view.state !== 'loading' && <Button type="button" size="sm" className="mt-3"
        onClick={() => void reload()}>Retry test availability</Button>}
    </section>;
  }

  async function go(action: 'checkout' | 'portal', plan?: SandboxPlan) {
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
  return <section aria-label="Stripe sandbox" className={orgSlug ? 'my-4 rounded-lg border border-primary/30 bg-primary/5 p-4' : 'mt-5 rounded-lg border border-border p-4'}>
    <h3 className="font-semibold">{orgSlug ? 'Test a plan upgrade' : 'Stripe sandbox'}</h3>
    {orgSlug && <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-primary">Stripe sandbox · Test only</p>}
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
      {view.choices.map((plan) => <Button key={plan} size="sm" type="button"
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
