import { useState } from 'react';
import { Button } from '../components/ui';
import { qs, useApi } from '../lib/api';

type Entry = {
  id: string; kind: string; timestamp: string; project: string; runNumber: number | null; model: string | null;
  feature: string; status: string; inputTokens: number | null; outputTokens: number | null; webSearchRequested: boolean | null;
  recordedModelCostUsd: number | null; breakEvenRevenueUsd: number | null; revenueUsd: number | null; grossProfitUsd: number | null;
};
type History = { entries: Entry[]; nextCursor: string | null };
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });
const amount = (n: number | null) => n === null ? 'Unknown' : n < 0.000001 && n > 0 ? '<$0.000001' : dollars.format(n);
const timestamp = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const number = (n: number | null) => n === null ? '—' : n.toLocaleString('en-US');

export function AiRequestEconomicsAdmin() {
  const [kind, setKind] = useState('');
  const [pages, setPages] = useState<string[]>([]);
  const { data, loading, error } = useApi<History>('/admin/billing/ai-requests' + qs({ kind, after: pages.at(-1) }));

  return (
    <section aria-labelledby="ai-request-history-heading" className="mb-6 rounded-xl border bg-card p-4 sm:p-6">
      <h2 id="ai-request-history-heading" className="text-lg font-semibold">AI request history</h2>
      <p className="mt-1 text-sm text-muted-foreground">Browse saved answers, scoring and AI features. Break-even covers the recorded model cost only, before fees or overhead. Costs may include estimates and customer-paid usage.</p>
      <p className="mt-2 text-sm text-muted-foreground">Saved activity does not include every historical provider attempt or which organization paid. Scoring combines saved charges for an answer. New provider attempts are tracked separately; they can overlap with saved activity. Revenue and profit are unknown until payments can be matched to usage.</p>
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
          <div role="region" aria-label="Saved AI requests" tabIndex={0} className="mt-4 overflow-x-auto rounded-lg border focus-visible:outline-2 focus-visible:outline-ring">
            <table className="w-full min-w-[940px] text-left text-xs">
              <thead className="bg-muted/50">
                <tr>{['Date (UTC)', 'Project', 'Request', 'Model', 'Tokens in / out', 'Model cost', 'Break-even', 'Revenue', 'Gross profit'].map((label) =>
                  <th key={label} scope="col" className="p-2.5 font-semibold">{label}</th>)}</tr>
              </thead>
              <tbody>
                {data.entries.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="whitespace-nowrap p-2.5"><time dateTime={r.timestamp}>{timestamp.format(new Date(r.timestamp))}</time></td>
                    <td className="p-2.5">{r.project}{r.runNumber !== null && <div className="text-muted-foreground">Run #{r.runNumber}</div>}</td>
                    <td className="p-2.5"><span className="capitalize">{r.feature.replaceAll('_', ' ').replaceAll('-', ' ')}</span>
                      {r.status === 'error' && <div className="text-destructive-foreground">{r.kind === 'attempt' ? 'Provider error' : 'Failed or interrupted'}</div>}
                      {r.webSearchRequested && <div className="text-muted-foreground">Search requested</div>}
                    </td>
                    <td className="p-2.5 font-mono">{r.model ?? 'Unknown'}</td>
                    <td className="whitespace-nowrap p-2.5 tabular-nums">{number(r.inputTokens)} / {number(r.outputTokens)}</td>
                    {[r.recordedModelCostUsd, r.breakEvenRevenueUsd, r.revenueUsd, r.grossProfitUsd].map((value, index) => (
                      <td key={index} className="p-2.5 tabular-nums">{amount(value)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
