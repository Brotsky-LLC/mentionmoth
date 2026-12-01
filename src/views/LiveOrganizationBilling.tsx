import { useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Pill } from '../components/ui';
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
  if (!data?.enabled || !endpoint) return priceOnly;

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
      {data.canManage && currentPlan && currentPlan !== 'free' && <p className="mt-2 text-sm">Your organization already has a paid plan. Contact your MentionMoth representative to change it.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
    <PlanGrid currentPlan={currentPlan} actions={actions} busy={pending} onCheckout={(plan) => void subscribe(plan)} />
  </section>;
}
