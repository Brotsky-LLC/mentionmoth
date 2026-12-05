import { useState } from 'react';
import { Button, Pill } from '../components/ui';
import { Table, type Col } from '../components/Table';
import { qs, useApi } from '../lib/api';

type Entry = {
  id: string; kind: string; timestamp: string; project: string; runNumber: number | null; model: string | null;
  feature: string; status: string; inputTokens: number | null; outputTokens: number | null; webSearchRequested: boolean | null;
  recordedModelCostUsd: number | null; breakEvenRevenueUsd: number | null; revenueUsd: number | null; grossProfitUsd: number | null;
  creditsUsed?: number | null; creditSource?: CreditSource | null; revenuePerCreditUsd?: number | null; plan?: string | null;
};
type CreditSource = 'free' | 'subscription' | 'credit_pack' | 'over_allowance' | 'platform';
const sourceLabel: Record<CreditSource, string> = { free: 'Free tier', subscription: 'Subscription', credit_pack: 'Credit pack', over_allowance: 'Over allowance', platform: 'Platform cost' };
const sourceTone: Record<CreditSource, 'default' | 'ok' | 'info' | 'warn' | 'ai'> = { free: 'default', subscription: 'ok', credit_pack: 'info', over_allowance: 'warn', platform: 'ai' };
type History = { entries: Entry[]; nextCursor: string | null };
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });
const amount = (n: number | null) => n === null ? 'Unknown' : n < 0.000001 && n > 0 ? '<$0.000001' : dollars.format(n);
const timestamp = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const number = (n: number | null) => n === null ? '—' : n.toLocaleString('en-US');
const credits = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const perCredit = (n: number | null | undefined) => n == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(n);
const planName = (p: string | null | undefined) => p ? p.charAt(0).toUpperCase() + p.slice(1) : 'No plan';
const unknownRevenue = (r: Entry) => r.recordedModelCostUsd == null ? 'No cost recorded' : !r.plan ? 'Project has no organization' : 'No per-credit rate for this plan';

const columns: Col<Entry>[] = [
  { key: 'timestamp', header: 'Date (UTC)', width: 170, render: (_v, r) => <time className="whitespace-nowrap" dateTime={r.timestamp}>{timestamp.format(new Date(r.timestamp))}</time> },
  { key: 'project', header: 'Project', render: (_v, r) => <>{r.project}{r.runNumber !== null && <div className="text-muted-foreground text-xs">Run #{r.runNumber}</div>}</> },
  { key: 'feature', header: 'Request', render: (_v, r) => <>
    <span className="capitalize">{r.feature.replaceAll('_', ' ').replaceAll('-', ' ')}</span>
    {r.status === 'error' && <div className="text-destructive-foreground text-xs">{r.kind === 'attempt' ? 'Provider error' : 'Failed or interrupted'}</div>}
    {r.webSearchRequested && <div className="text-muted-foreground text-xs">Search requested</div>}
  </> },
  { key: 'model', header: 'Model', render: (_v, r) => <span className="font-mono text-xs">{r.model ?? 'Unknown'}</span> },
  { key: 'inputTokens', header: 'Tokens in / out', width: 130, render: (_v, r) => <span className="whitespace-nowrap tabular-nums">{number(r.inputTokens)} / {number(r.outputTokens)}</span> },
  { key: 'recordedModelCostUsd', header: 'Model cost', width: 120, render: (_v, r) => <span className="tabular-nums">{amount(r.recordedModelCostUsd)}</span> },
  { key: 'creditsUsed', header: 'Credits', width: 140, render: (_v, r) => <>
    <span className="tabular-nums">{r.creditsUsed == null ? 'Unknown' : credits(r.creditsUsed)}</span>
    {r.creditSource && <div className="mt-0.5"><Pill tone={sourceTone[r.creditSource]}>{sourceLabel[r.creditSource]}</Pill></div>}
  </> },
  { key: 'revenueUsd', header: 'Revenue (est.)', width: 150, render: (_v, r) => <>
    <span className="tabular-nums">{r.revenueUsd == null ? 'Unknown' : amount(r.revenueUsd)}</span>
    {r.revenueUsd == null ? <div className="text-muted-foreground text-xs">{unknownRevenue(r)}</div>
      : <div className="text-muted-foreground text-xs">@ {perCredit(r.revenuePerCreditUsd)}/credit · {planName(r.plan)}{r.creditSource === 'credit_pack' ? ' · pack price' : ''}</div>}
  </> },
  { key: 'grossProfitUsd', header: 'Gross profit (est.)', width: 140, render: (_v, r) => <span className={r.grossProfitUsd != null && r.grossProfitUsd < 0 ? 'tabular-nums text-destructive-foreground' : 'tabular-nums'}>{r.grossProfitUsd == null ? 'Unknown' : amount(r.grossProfitUsd)}</span> },
];

export function AiRequestEconomicsAdmin() {
  const [kind, setKind] = useState('');
  const [pages, setPages] = useState<string[]>([]);
  const { data, loading, error } = useApi<History>('/admin/billing/ai-requests' + qs({ kind, after: pages.at(-1) }));

  return (
    <section aria-labelledby="ai-request-history-heading" className="mb-6 rounded-xl border bg-card p-4 sm:p-6">
      <h2 id="ai-request-history-heading" className="text-lg font-semibold">AI request history</h2>
      <p className="mt-1 text-sm text-muted-foreground">Browse saved answers, scoring and AI features. Credits follow the check-credit policy: one credit per cent of model cost, rounded up to a quarter credit (scoring and summaries have minimums).</p>
      <p className="mt-2 text-sm text-muted-foreground">Revenue is an estimate: credits × what a credit earns from its source. Each organization’s usage is replayed in order each month: a paid plan’s monthly credits are used first (Subscription), then prepaid packs if it bought any (Credit pack), otherwise Over allowance (no revenue). Free-plan usage earns nothing, so it shows as a loss. Platform costs (question ideas, autofill, field suggestions, logo discovery, briefs, chat and actions) aren’t billed to customers: no credits, and their cost is ours. Uses each organization’s current plan. It isn’t matched to actual payments, and costs may include estimates and customer-paid usage. Scoring combines saved charges for an answer; new provider attempts are tracked separately and can overlap with saved activity.</p>
      <label className="mt-4 flex w-fit items-center gap-2 text-sm">
        Request type
        <select className="rounded-md border bg-background p-2" value={kind} onChange={(e) => {
          setKind(e.target.value); setPages([]);
        }}>
          <option value="">All saved activity</option>
          <option value="answer">Answers</option>
          <option value="scoring">Scoring</option>
          <option value="insight">AI features</option>
          <option value="attempt">Provider attempts (new)</option>
        </select>
      </label>
      {loading ? <p className="mt-3 text-sm" role="status">Loading AI request history…</p>
        : error ? <p className="mt-3 text-sm text-muted-foreground" role="alert">{error}</p>
        : data && (data.entries.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No matching AI requests were recorded.</p> : <>
          <div className="mt-4"><Table label="Saved AI requests" rows={data.entries} columns={columns} /></div>
        </>)}
      {(pages.length > 0 || data?.nextCursor) && <div className="mt-3 flex items-center gap-3 text-sm">
        <Button variant="default" size="sm" disabled={!pages.length || loading} onClick={() => setPages(pages.slice(0, -1))}>Newer</Button>
        <span>Page {pages.length + 1}</span>
        <Button variant="default" size="sm" disabled={!data?.nextCursor || loading} onClick={() => {
          if (data?.nextCursor) setPages([...pages, data.nextCursor]);
        }}>Older</Button>
      </div>}
    </section>
  );
}
