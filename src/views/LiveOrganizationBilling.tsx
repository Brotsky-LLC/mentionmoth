import { useRef, useState } from 'react';
import { Button } from '../components/ui';
import { api, qs, useApi } from '../lib/api';

type LiveStatus = { enabled: boolean; canManage?: boolean };
const choices = [['starter', 'Starter'], ['team', 'Team']] as const;

export function LiveOrganizationBilling({ orgSlug }: { orgSlug: string }) {
  const endpoint = orgSlug === 'aegis' ? '/billing/live/organization' + qs({ org: orgSlug }) : null;
  const { data } = useApi<LiveStatus>(endpoint);
  const loading = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');
  if (!data?.enabled || !endpoint) return null;

  async function subscribe(plan: (typeof choices)[number][0]) {
    if (loading.current || !endpoint) return;
    loading.current = true;
    setPending(plan);
    setError('');
    try {
      const { url } = await api<{ url: string }>(endpoint, { body: { plan } });
      const target = new URL(url);
      if (target.origin !== 'https://checkout.stripe.com' || !target.pathname.startsWith('/c/') || target.username || target.password) {
        throw new Error('Stripe checkout could not be verified.');
      }
      window.location.assign(target.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open Stripe Checkout.');
      loading.current = false;
      setPending(null);
    }
  }
  return <section aria-label="Live subscription" className="mt-5 rounded-lg border p-4">
    <h3 className="font-semibold">Subscribe with Stripe</h3>
    <p className="mt-1 text-sm text-muted-foreground">This is live billing. Review the monthly price in Stripe before confirming.</p>
    {data.canManage ? <div className="mt-3 flex flex-wrap gap-2">
      {choices.map(([plan, name]) => <Button key={plan} type="button" disabled={!!pending} loading={pending === plan}
        onClick={() => void subscribe(plan)}>Subscribe to {name}</Button>)}
    </div> : <p className="mt-2 text-sm">An organization owner can start checkout.</p>}
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
  </section>;
}
