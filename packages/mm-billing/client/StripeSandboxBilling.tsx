import { OrganizationSwitcher, useAuth } from '@clerk/nextjs';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ExternalLink, FlaskConical, RefreshCw } from 'lucide-react';
import { api, useApi } from '@mentionmoth/host';
import { useApp } from '@mentionmoth/host';
import { Button, Pill } from '@mentionmoth/host';
import type { ProjectPlan } from '@mentionmoth/host';
import { planCardActions, verifiedStripeRedirect, type PaidPlan } from './planCatalog';
import { PlanGrid } from './PlanGrid';
import { sandboxBillingView, sandboxPlanNames as names, type SandboxBillingStatus } from './sandboxBillingView';

const terminal = new Set(['canceled', 'incomplete_expired']);

/** Legacy Clerk-organization plans route (no app-owned organization selected). */
export function StripeSandboxPlans() {
  return process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ? <OrgSandboxPlans /> : <SandboxPlans />;
}

function OrgSandboxPlans() {
  const { isLoaded, orgId } = useAuth();
  if (!isLoaded) return <PlanGrid />;
  return <>
    <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
      <span className="font-medium">Billing organization</span>
      <OrganizationSwitcher hidePersonal afterSelectOrganizationUrl="/app#/plans" />
    </div>
    {orgId ? <SandboxPlans key={orgId} activeOrgId={orgId} /> : <>
      <p className="mb-4 text-sm text-muted-foreground">Select an organization to see its billing options.</p>
      <PlanGrid />
    </>}
  </>;
}

/** App-owned plans route; never uses or renders the Clerk organization switcher. */
export function OwnedSandboxPlans({ orgSlug, currentPlan }: { orgSlug: string; currentPlan?: ProjectPlan }) {
  return <SandboxPlans key={orgSlug} orgSlug={orgSlug} currentPlan={currentPlan} />;
}

function SandboxPlans({ activeOrgId, orgSlug, currentPlan }: { activeOrgId?: string; orgSlug?: string; currentPlan?: ProjectPlan } = {}) {
  const path = orgSlug ? '/billing/sandbox/organization?' + new URLSearchParams({ org: orgSlug }) : '/billing/sandbox';
  const { data, error, loading, reload } = useApi<SandboxBillingStatus>(path);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const inFlight = useRef(false);
  const view = sandboxBillingView(data, { error, loading, orgSlug, activeOrgId });

  // The server-rendered organization can predate checkout reconciliation or a portal webhook.
  // Read its actual entitlements again, preserving plans assigned manually by an admin.
  const { reloadProjects } = useApp();
  const refreshOrganization = useEffectEvent(() => reloadProjects());
  useEffect(() => {
    if (orgSlug && data?.enabled && data.orgSlug === orgSlug && data.subscription) refreshOrganization();
  }, [orgSlug, data]);


  if (view.state !== 'ready' || !data) {
    // Legacy route keeps a plain price list; the owned route explains a missing test upgrade.
    if (!orgSlug && view.state !== 'error' && view.state !== 'mismatch') return <PlanGrid currentPlan={currentPlan} actions={planCardActions({ mode: null, choices: [], currentPlan })} />;
    return <section aria-label="Stripe sandbox">
      <SandboxBanner owned={!!orgSlug}>
        <p className="mt-1 text-sm text-muted-foreground" role={view.state === 'error' ? 'alert' : 'status'}>
          {view.state === 'disabled' ? 'Test upgrades are not available for this organization right now.'
            : view.state === 'error' ? 'Sandbox billing status is unavailable.'
            : view.state === 'mismatch' ? 'Sandbox billing could not be verified for this organization.'
            : 'Checking test upgrade availability…'}
        </p>
        {view.state !== 'loading' && <Button type="button" size="sm" className="mt-3" icon={<RefreshCw aria-hidden className="size-3.5" />}
          onClick={() => void reload()}>Retry test availability</Button>}
      </SandboxBanner>
      <PlanGrid currentPlan={currentPlan} actions={planCardActions({ mode: null, choices: [], currentPlan })} />
    </section>;
  }

  async function go(action: 'checkout' | 'portal', plan?: PaidPlan) {
    // A plan on a portal request opens Stripe's confirmation page for switching to it.
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(plan || action);
    setActionError('');
    try {
      const result = await api<{ url: string }>(path, { body: { action, ...(!orgSlug && { orgId: data?.orgId }), ...(plan && { plan }) } });
      window.location.assign(verifiedStripeRedirect(result.url, action));
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not open Stripe sandbox.');
      void reload(true);
      setBusy(null);
      inFlight.current = false;
    }
  }

  const sub = data.subscription;
  const testPlan = sub && !terminal.has(sub.status) ? sub.plan : null;
  const actions = planCardActions({ mode: 'sandbox', choices: view.choices, switchable: view.switchable, currentPlan, testPlan,
    checkoutPending: data.checkoutPending, canManage: data.canManage });
  const owned = !!orgSlug;
  return <section aria-label="Stripe sandbox">
    <SandboxBanner owned={!!orgSlug}>
      <p className="mt-1 text-sm text-muted-foreground">{owned
        ? 'Pay with Stripe test cards. An active test subscription sets this organization’s plan and project limits, just like a real one. Check credits are simulated.'
        : 'Test payments only. Sandbox subscriptions do not change your usage limits or grant spendable credits.'}</p>
      <p className="mt-2 text-sm" role="status">
        {sub ? <>{names[sub.plan]} test subscription: {sub.status.replaceAll('_', ' ')}.
          {sub.cancelAtPeriodEnd && ' Cancels at the end of the billing period.'}
          {sub.status === 'active' && <> {owned ? 'Plan limit' : 'Simulated allowance'}: {sub.testProjects === null ? 'Unlimited projects' : `${sub.testProjects} ${sub.testProjects === 1 ? 'project' : 'projects'}`}
            {sub.testCredits === null ? '' : ` · ${sub.testCredits.toLocaleString()} check credits` }.</>}</>
          : data.checkoutPending ? 'Test checkout pending. Refresh after completing it in Stripe.' : 'No sandbox subscription.'}
      </p>
      {orgSlug && !data.canManage && <p className="mt-2 text-sm text-muted-foreground">Only an organization owner can manage test billing.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {data.canPortal && <Button size="sm" type="button" disabled={!!busy} icon={<ExternalLink aria-hidden className="size-3.5" />}
          loading={busy === 'portal'} onClick={() => void go('portal')}>Manage test billing in Stripe</Button>}
        <Button size="sm" type="button" variant="ghost" disabled={!!busy} icon={<RefreshCw aria-hidden className="size-3.5" />}
          onClick={() => void reload(true)}>Refresh test status</Button>
      </div>
      {actionError && <p className="mt-3 text-sm text-destructive" role="alert">{actionError}</p>}
    </SandboxBanner>
    <PlanGrid currentPlan={currentPlan} actions={actions} busy={busy} test onCheckout={(plan) => void go('checkout', plan)}
      onSwitch={(plan) => void go('portal', plan)} />
  </section>;
}

function SandboxBanner({ owned, children }: { owned: boolean; children: React.ReactNode }) {
  return <div className="mb-4 rounded-xl border border-warning/30 bg-warning/5 p-4">
    <div className="flex flex-wrap items-center gap-2">
      <FlaskConical aria-hidden className="size-4 text-warning-foreground" />
      <h3 className="font-semibold text-sm">{owned ? 'Test a plan upgrade' : 'Stripe sandbox'}</h3>
      <Pill tone="warn">Stripe sandbox · Test only</Pill>
    </div>
    {children}
  </div>;
}
