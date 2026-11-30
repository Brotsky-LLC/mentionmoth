import { usageDisplay } from '../lib/usageDisplay';
import { useApp } from '../lib/app';
import { runNumberLabel, runReference } from '../../lib/runLabels';
import { useLive } from '../lib/realtime';
import { useMemo } from 'react';
import { Mote } from '../components/mote/Mote';
import { MothMark } from '../components/MothLogo';
import { RotateCcw, Sparkles } from 'lucide-react';
import { qs, api, useApi, usePoll } from '../lib/api';
import { href } from '../lib/router';
import { fmtDate } from '../lib/format';
import { Markdown } from '../components/Markdown';
import { Table, type Col } from '../components/Table';
import { Button, Card, CardHead, Crumbs, Empty, ErrorBox, Loading, Pill, useAction } from '../components/ui';

import { RunCompetitors } from './CompetitorHistory';

const statusTone = (s: string) => (s === 'done' || s === 'ok' ? 'ok' : s === 'running' ? 'info' : s === 'pending' ? 'warn' : 'err') as any;

/** Pending reads as a warning at a glance: a solid amber badge, not the faint default tint. */
export const PENDING_PILL = 'border-warning/45 bg-warning/22 font-medium text-warning-foreground dark:bg-warning/28';

/** An answer's status. Pending answers get the warning tone and the brand moth flapping as a loader. */
function AnswerStatus({ status, error }: { status: string; error?: string }) {
  return (
    <Pill tone={statusTone(status)} title={error || ''} className={status === 'pending' ? PENDING_PILL : undefined}>
      {status === 'pending' && <MothMark tone="current" size={16} loop title={null} className="-ms-1" />}
      {status}
    </Pill>
  );
}

export function Runs({ id, runs }: { id: string; runs: any[] }) {
  const { canViewProviderCosts } = useApp();
  const rows = useMemo(() => runs.map((r) => ({ ...r, id: String(r.id) })), [runs]);
  if (!runs.length) return <Empty title="No runs yet" mote="launch">Each run asks every selected question to every selected model and stores the answers.</Empty>;
  const columns: Col<any>[] = [
    { key: 'number', header: 'Run', sortable: true, width: 70, render: (v) => runNumberLabel(v) },
    { key: 'created_at', header: 'Started', sortable: true, render: (v) => fmtDate(v) },
    { key: 'status', header: 'Status', sortable: true, render: (v, r) => <><Pill tone={statusTone(v)}>{v}</Pill>{r.budget_stopped ? <Pill tone="warn" className="ml-1">budget cap</Pill> : null}</> },
    { key: 'trigger', header: 'Source', sortable: true, render: (v) => <span className="text-muted-foreground">{v}</span> },
    { key: 'settings', header: 'Settings', render: (s: any, r) => (
      <div className="flex flex-wrap gap-1 text-xs">
        {r.web_search ? <Pill tone="info">web</Pill> : null}
        {s.samples > 1 && <Pill>{s.samples}× samples</Pill>}
        {s.personas?.filter(Boolean).length > 0 && <Pill>{s.personas.filter(Boolean).length} persona</Pill>}
        {s.tags?.length > 0 && <Pill>tags: {s.tags.join(', ')}</Pill>}
        {s.gapsOnly && <Pill>gaps only</Pill>}
        {s.temperature != null && <Pill>t={s.temperature}</Pill>}
      </div>
    ) },
    { key: 'completed', header: 'Answered', className: 'text-right tabular-nums', render: (_v, r) => `${r.completed - r.failed}/${r.total}` },
    { key: 'failed', header: 'Failed', sortable: true, className: 'text-right tabular-nums', render: (v) => v || '' },
    { key: canViewProviderCosts ? 'cost' : 'check_credits', header: canViewProviderCosts ? 'Cost' : 'Check credits', sortable: true, className: 'text-right tabular-nums', render: (_v, x) => usageDisplay(canViewProviderCosts, x.cost, x.check_credits) },
  ];
  return <Table label="Runs" rows={rows} columns={columns} onRowClick={(r) => (location.hash = href('p', id, 'runs', r.id))}
    expand={(r) => r.summary ? <div className="px-4 py-3"><Markdown md={r.summary} /></div> : <div className="px-4 py-3 text-muted-foreground">No AI summary for this run.</div>} />;
}

export function RunDetail({ id, runId, onChange }: { id: string; runId: string; onChange: () => void }) {
  const { canViewProviderCosts } = useApp();
  const { data, error, reload } = useApi<any>(`/runs/${runId}`);
  const { busy, run } = useAction();
  const live = useLive('run', runId, () => { reload(true); });
  usePoll(() => reload(true), 2000, data?.run.status === 'running' && !live);
  const rows = useMemo(() => (data?.responses || []).map((r: any) => ({ ...r, id: String(r.id) })), [data]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const r = data.run;
  const failed = data.responses.filter((x: any) => x.status === 'error').length;
  const columns: Col<any>[] = [
    { key: 'question', header: 'Question', sortable: true, render: (v) => <span className="line-clamp-2">{v}</span> },
    { key: 'model', header: 'Model', sortable: true, render: (v, x) => <span title={x.resolved_model || x.model_id}>{v}</span> },
    { key: 'persona', header: 'Persona / sample', render: (v, x) => <span className="text-muted-foreground">{v || 'default'}{r.settings.samples > 1 ? ` · #${x.sample_idx + 1}` : ''}</span> },
    { key: 'status', header: 'Status', sortable: true, render: (v, x) => (
      <div className="flex flex-col items-start gap-1">
        <div className="flex items-center gap-1.5">
          <AnswerStatus status={v} error={x.error} />
          {v === 'error' && (
            <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs" aria-label={`Retry answer #${x.id}`} loading={busy === `retry-${x.id}`}
              onClick={(e: any) => { e.stopPropagation(); run(`retry-${x.id}`, () => api(`/responses/${x.id}/retry`, { body: {} }), 'Asking again').then(() => { reload(true); onChange(); }); }}>
              <RotateCcw className="size-3" />Retry
            </Button>
          )}
        </div>
        {v === 'error' && x.error && <span className="line-clamp-2 max-w-64 text-xs text-muted-foreground" title={x.error}>{x.error}</span>}
      </div>
    ) },
    { key: 'brand_mentioned', header: 'You', sortable: true, render: (v, x) => (x.status !== 'ok' ? '' : v ? <Pill tone="ok">#{x.brand_position ?? '?'}{x.brand_cited ? ' ★' : ''}</Pill> : <span className="text-muted-foreground">—</span>) },
    { key: 'competitors', header: 'Competitors', render: (v: string[]) => <div className="flex flex-wrap gap-1">{v.map((c) => <Pill key={c} tone="warn">{c}</Pill>)}</div> },
    { key: 'latency_ms', header: 'Latency', sortable: true, className: 'text-right tabular-nums', render: (v) => (v ? `${(v / 1000).toFixed(1)}s` : '') },
    { key: canViewProviderCosts ? 'cost' : 'check_credits', header: canViewProviderCosts ? 'Cost' : 'Check credits', sortable: true, className: 'text-right tabular-nums', render: (_v, x) => x.status === 'pending' ? '' : usageDisplay(canViewProviderCosts, x.cost == null ? null : x.cost + (x.judge_cost || 0), x.check_credits) },
  ];
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Crumbs items={[{ label: 'Runs', href: href('p', id, 'runs') }, { label: runReference(r.number) }]} />
          <h2 className="text-lg font-semibold">{runReference(r.number)} <Pill tone={statusTone(r.status)}>{r.status}</Pill></h2>
          <div className="text-xs text-muted-foreground">{fmtDate(r.created_at)} · {r.web_search ? 'web search on · ' : r.settings.searchComparison ? 'no web search requested · ' : ''}{r.trigger} · {usageDisplay(canViewProviderCosts, r.cost, r.check_credits)}
            {r.settings.resolved && Object.keys(r.settings.resolved).length > 0 && <> · auto models: {Object.entries(r.settings.resolved).map(([k, v]) => `${k} → ${v}`).join(', ')}</>}</div>
        </div>
        <div className="flex gap-2">
          {failed > 0 && r.status !== 'running' && <Button icon={<RotateCcw className="size-4" />} loading={busy === 'retry'} onClick={() => run('retry', () => api(`/runs/${r.id}/retry`, { body: {} }), (x: any) => `Retrying ${x.retrying} failed`).then(() => { reload(true); onChange(); })}>Retry {failed} failed</Button>}
          {r.status !== 'running' && <Button variant="ai" icon={<Sparkles className="size-4" />} loading={busy === 'sum'} onClick={() => run('sum', () => api(`/runs/${r.id}/summary`, { body: {} }), 'Summary updated').then(() => reload(true))}>{r.summary ? 'Re-summarize' : 'Summarize'}</Button>}
          {r.status === 'running' && <Button onClick={() => api(`/runs/${r.id}/cancel`, { body: {} })}>Cancel</Button>}
        </div>
      </div>
      {r.settings.searchComparison && <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
        <p>This is one run in a web-search comparison. Compare the results once both runs finish.</p>
        <a className="font-medium" href={`${href('p', id, 'reports', 'diff')}${qs({ a: r.settings.searchComparison.offRunId, b: r.settings.searchComparison.onRunId })}`}>Compare paired runs</a>
      </div>}
      <RunMote run={r} responses={data.responses} />
      {r.summary && (
        <Card data-testid="run-summary" className="mb-4 border-ai/20 bg-ai-soft/50 dark:border-violet-400/30 dark:bg-card">
          <CardHead title={<span className="inline-flex items-center gap-1.5"><Sparkles aria-hidden="true" className="size-4 text-ai" /> Summary</span>} />
          <Markdown md={r.summary} />
        </Card>
      )}
      {data.run.id === runId && r.status !== 'running' && <RunCompetitors key={runId} projectId={id} runId={runId} revision={[r.completed, r.failed, data.responses.length].join(':')} />}
      <Table label="Run answers" rows={rows} columns={columns} onRowClick={(x) => (location.hash = href('p', id, 'a', x.id))} />
    </>
  );
}

/** Mote on a finished run that found mentions. (While a run is going, the project's run banner shows Mote listening.)
 *  The text next to Mote states the result, so the art stays decorative. Nothing for runs without mentions. */
function RunMote({ run, responses }: { run: any; responses: any[] }) {
  const answered = responses.filter((x) => x.status === 'ok');
  const mentioned = answered.filter((x) => x.brand_mentioned).length;
  if (run.status !== 'done' || mentioned === 0) return null;
  return (
    <div className="mb-4 flex items-center gap-3 rounded-lg border border-success/30 bg-success/8 px-4 py-2.5 text-sm" data-testid="run-mote">
      <Mote pose="found" size={44} motion={['blink']} />
      <span><strong>Mentioned in {mentioned} of {answered.length} answers.</strong></span>
    </div>
  );
}
