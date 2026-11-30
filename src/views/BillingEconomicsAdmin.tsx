import { useApi } from '../lib/api';

type Economics = {
  windowDays: number;
  currency: 'USD';
  unattributedModelCost: number | null;
};
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function BillingEconomicsAdmin() {
  const { data, loading, error } = useApi<Economics>('/admin/billing/economics');

  return (
    <section aria-labelledby="billing-economics-heading" className="mb-6 rounded-xl border bg-card p-4 sm:p-6">
      <h2 id="billing-economics-heading" className="text-lg font-semibold">Billing analytics</h2>
      <p className="mt-1 text-sm text-muted-foreground">Per-organization revenue, provider costs, and margin aren’t available yet. Sandbox activity is not revenue.</p>
      {loading ? <p className="mt-3 text-sm" role="status">Loading billing analytics…</p>
        : error ? <p className="mt-3 text-sm text-muted-foreground" role="status">{error}</p>
        : data && <dl className="mt-3">
          <dt className="text-sm font-medium">Recorded model costs without an organization · last {data.windowDays} days</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums">
            {data.unattributedModelCost === null ? 'No confirmed cost data'
              : data.unattributedModelCost < 0.01 ? 'Less than $0.01' : usd.format(data.unattributedModelCost)}
          </dd>
          <dd className="mt-1 text-sm text-muted-foreground">From stored answers, judging, and insights. These records may omit charges or include customer-paid usage. This is not our provider bill.</dd>
        </dl>}
    </section>
  );
}
