import { useRef, useState } from 'react';
import { ExternalLink, ShieldCheck } from 'lucide-react';
import { Button, Pill } from '@mentionmoth/host';
import { api, qs, useApi } from '@mentionmoth/host';
import type { ProjectPlan } from '@mentionmoth/host';
import { liveCheckoutChoices, liveSwitchChoices, planCardActions, verifiedStripeRedirect, type LiveBillingStatus, type PaidPlan } from './planCatalog';
import { PlanGrid } from './PlanGrid';

/**
 * Live Stripe billing for the production pilot organization. Owners subscribe or upgrade from
 * inside each plan card; subscribers switch plans on Stripe's confirmation page.
 */
export function LivePlans({ orgSlug, currentPlan, isOwner }: { orgSlug: string; currentPlan?: ProjectPlan; isOwner?: boolean }) {
  const endpoint = orgSlug === 'aegis' ? '/billing/live/organization' + qs({ org: orgSlug }) : null;
  const { data } = useApi<LiveBillingStatus>(endpoint);
  const loading = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');
  if (!endpoint) return <PlanGrid currentPlan={currentPlan} actions={planCardActions({ mode: null, choices: [], currentPlan })} />;

  async function go(body: Record<string, string>, kind: 'checkout' | 'portal', busyKey: string) {
    if (loading.current || !endpoint) return;
    loading.current = true;
    setPending(busyKey);
    setError('');
    try {
      const { url } = await api<{ url: string }>(endpoint, { body });
      window.location.assign(verifiedStripeRedirect(url, kind));
    } catch (e) {
      setError(e instanceof Error ? e.message : kind === 'checkout' ? 'Could not open Stripe Checkout.' : 'Could not open the Stripe billing portal.');
      loading.current = false;
      setPending(null);
    }
  }

  const choices = liveCheckoutChoices(data, currentPlan);
  const switchable = liveSwitchChoices(data);
  const actions = planCardActions({ mode: data?.enabled || switchable.length ? 'live' : null, choices, switchable, currentPlan, canManage: data?.canManage });
  const canManage = data?.canManage ?? isOwner;
  const sub = data?.subscription;
  return <section aria-label="Live subscription">
    <div className="mb-4 rounded-xl border bg-muted/30 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ShieldCheck aria-hidden className="size-4 text-success-foreground" />
        <h3 className="font-semibold text-sm">{sub ? 'Your subscription' : 'Subscribe with Stripe'}</h3>
        <Pill tone="ok">Live billing</Pill>
      </div>
      {sub ? <p className="mt-1 text-sm" role="status">
        {sub.plan === 'team' ? 'Team' : 'Starter'} plan · {sub.status.replaceAll('_', ' ')}{sub.cancelAtPeriodEnd ? ' · cancels at the end of the billing period' : ''}.
        {' '}Upgrade or switch plans from the cards below; Stripe shows the prorated price before you confirm.
      </p> : <p className="mt-1 text-sm text-muted-foreground">This is live billing. Review the monthly price in Stripe before confirming.</p>}
      {data && !data.enabled && !switchable.length && canManage && <p className="mt-2 text-sm" role="status">
        Online upgrades aren’t switched on for this organization yet. Contact your MentionMoth representative to change plans.
      </p>}
      {data?.enabled && data.canManage === false && <p className="mt-2 text-sm">An organization owner can start checkout.</p>}
      {data?.checkoutPending && <p className="mt-2 text-sm" role="status">Checkout pending. If you already paid, refresh in a moment.</p>}
      {data?.canPortal && <Button type="button" size="sm" className="mt-3" disabled={!!pending} loading={pending === 'portal'}
        icon={<ExternalLink aria-hidden className="size-3.5" />} onClick={() => void go({ action: 'portal' }, 'portal', 'portal')}>Manage billing in Stripe</Button>}
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
    <PlanGrid currentPlan={currentPlan} actions={actions} busy={pending}
      onCheckout={(plan: PaidPlan) => void go({ plan }, 'checkout', plan)}
      onSwitch={(plan: PaidPlan) => void go({ action: 'portal', plan }, 'portal', plan)} />
  </section>;
}
