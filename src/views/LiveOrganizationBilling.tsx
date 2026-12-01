import { useRef, useState } from 'react';
import { ExternalLink, ShieldCheck } from 'lucide-react';
import { Button, Pill } from '../components/ui';
import { api, qs, useApi } from '../lib/api';
import type { ProjectPlan } from '../lib/projectPlan';
import { liveCheckoutChoices, planCardActions, verifiedStripeRedirect, type LiveBillingStatus, type PaidPlan } from '../lib/planCatalog';
import { PlanGrid } from './PlanGrid';

/** Live Stripe Checkout for the production pilot organization; other organizations see prices only. */
export function LivePlans({ orgSlug, currentPlan }: { orgSlug: string; currentPlan?: ProjectPlan }) {
  const endpoint = orgSlug === 'aegis' ? '/billing/live/organization' + qs({ org: orgSlug }) : null;
  const { data } = useApi<LiveBillingStatus>(endpoint);
  const loading = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const priceOnly = <PlanGrid currentPlan={currentPlan} actions={planCardActions({ mode: null, choices: [], currentPlan })} />;

  async function manage() {
    if (loading.current || !endpoint) return;
    loading.current = true;
    setPending('portal');
    setError('');
    try {
      const { url } = await api<{ url: string }>(endpoint, { body: { action: 'portal' } });
      window.location.assign(verifiedStripeRedirect(url, 'portal'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the Stripe billing portal.');
      loading.current = false;
      setPending(null);
    }
  }
  // Subscribers can always reach the portal (cancel, card, plan change), even while new checkouts are closed.
  const portal = data?.canPortal ? <Button type="button" size="sm" className="mt-3" disabled={!!pending} loading={pending === 'portal'}
    icon={<ExternalLink aria-hidden className="size-3.5" />} onClick={() => void manage()}>Manage billing in Stripe</Button> : null;
  if (!data?.enabled || !endpoint) {
    return portal ? <>
      <div className="mb-4 rounded-xl border bg-muted/30 p-4">
        <h3 className="font-semibold text-sm">Your subscription</h3>
        <p className="mt-1 text-sm text-muted-foreground">Change your plan, update your card or cancel in Stripe.</p>
        {portal}
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      </div>
      {priceOnly}
    </> : priceOnly;
  }

  async function subscribe(plan: PaidPlan) {
    if (loading.current || !endpoint) return;
    loading.current = true;
    setPending(plan);
    setError('');
    try {
      const { url } = await api<{ url: string }>(endpoint, { body: { plan } });
      window.location.assign(verifiedStripeRedirect(url, 'checkout'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open Stripe Checkout.');
      loading.current = false;
      setPending(null);
    }
  }

  const actions = planCardActions({ mode: 'live', choices: liveCheckoutChoices(data, currentPlan), currentPlan, canManage: data.canManage });
  return <section aria-label="Live subscription">
    <div className="mb-4 rounded-xl border bg-muted/30 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ShieldCheck aria-hidden className="size-4 text-success-foreground" />
        <h3 className="font-semibold text-sm">Subscribe with Stripe</h3>
        <Pill tone="ok">Live billing</Pill>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">This is live billing. Review the monthly price in Stripe before confirming.</p>
      {!data.canManage && <p className="mt-2 text-sm">An organization owner can start checkout.</p>}
      {data.canManage && currentPlan && currentPlan !== 'free' && <p className="mt-2 text-sm">{data.canPortal
        ? 'Change your plan, update your card or cancel in Stripe.'
        : 'Your organization already has a paid plan. Contact your MentionMoth representative to change it.'}</p>}
      {data.checkoutPending && <p className="mt-2 text-sm" role="status">Checkout pending. If you already paid, refresh in a moment.</p>}
      {portal}
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
    <PlanGrid currentPlan={currentPlan} actions={actions} busy={pending} onCheckout={(plan) => void subscribe(plan)} />
  </section>;
}
