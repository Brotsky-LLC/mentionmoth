import { useApp } from '../lib/app';
import { runNumberLabel, runReference } from '../../lib/runLabels';
import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, FileText, Plus, Sparkles } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { href, setQuery, type Route } from '../lib/router';
import { cn } from '../lib/cn';
import { delta, favicon, fmtDate, fmtDay, money, pct, shortModel } from '../lib/format';
import { runLabel, Bars, Heatmap, Legend, LineChart, SERIES, StackBar } from '../components/charts';
import { Markdown } from '../components/Markdown';
import { Table, type Col } from '../components/Table';
import { Button, Card, CardHead, Empty, Kpi, Loading, Pill, Select, useAction } from '../components/ui';
import { FilterBar, filterQuery, useFilters } from './Overview';
import { CitationDrill } from '../components/CitationDrill';
import { CompetitorHistory } from './CompetitorHistory';

const REPORTS: [string, string][] = [
  ['digest', 'Weekly digest'], ['diff', 'Run diff'], ['gaps', 'Gaps'], ['head-to-head', 'Head-to-head'], ['competitors', 'Competitor trends'],
  ['heatmap', 'Model heatmap'], ['tags', 'By tag'], ['positions', 'Positions'], ['web', 'Web search on vs. off'], ['citations', 'Citations & outreach'],
  ['framing', 'How you’re described'], ['accuracy', 'Accuracy & broken links'], ['discovery', 'Competitor discovery'], ['competitor-history', 'Competitor history'], ['cost', 'Cost'],
];

export function Reports({ id, project, report, route }: { id: string; project: any; report: string; route: Route }) {
  const { canViewProviderCosts } = useApp();
  const f = useFilters(route);
  const { data: s } = useApi<any>(report === 'competitor-history' ? null : `/projects/${id}/summary${filterQuery(f)}`);
  const fq = (extra: Record<string, any> = {}) => filterQuery(f, extra);
  const noFilter = ['digest', 'diff', 'cost', 'competitor-history'].includes(report);
  return (
    <div className="grid gap-5 lg:grid-cols-[200px_1fr]">
      <nav className="flex flex-col gap-0.5 lg:sticky lg:top-4 lg:self-start">
        {REPORTS.filter(([k]) => k !== 'cost' || canViewProviderCosts).map(([k, l]) => (
          <a key={k} href={`${href('p', id, 'reports', k)}${route.raw.includes('?') ? '?' + route.raw.split('?')[1] : ''}`}
            className={cn('rounded-md px-2.5 py-1.5 text-sm no-underline', report === k ? 'bg-accent font-semibold text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>{l}</a>
        ))}
      </nav>
      <div className="min-w-0">
        {!noFilter && s && <FilterBar s={s} f={f} />}
        {report === 'digest' && <Digest id={id} />}
        {report === 'diff' && <Diff id={id} route={route} />}
        {report === 'gaps' && <Gaps id={id} fq={fq} />}
        {report === 'head-to-head' && <HeadToHead id={id} project={project} fq={fq} route={route} />}
        {report === 'competitors' && <CompetitorTrends id={id} fq={fq} />}
        {report === 'heatmap' && <ModelHeatmap id={id} fq={fq} />}
        {report === 'tags' && <ByTag id={id} fq={fq} />}
        {report === 'positions' && <Positions id={id} fq={fq} names={s?.models} />}
        {report === 'web' && <WebCompare id={id} fq={fq} />}
        {report === 'citations' && <Citations id={id} fq={fq} project={project} />}
        {report === 'framing' && <Framing id={id} fq={fq} />}
        {report === 'accuracy' && <Accuracy id={id} fq={fq} />}
        {report === 'discovery' && <Discovery id={id} fq={fq} project={project} />}
        {report === 'competitor-history' && <CompetitorHistory key={id} projectId={id} />}
        {report === 'cost' && (canViewProviderCosts ? <Cost id={id} /> : <Empty title="Check credits">Credits are not recorded for these runs yet.</Empty>)}
      </div>
    </div>
  );
}

const withIds = (rows: any[], key = (r: any, i: number) => String(i)) => rows.map((r, i) => ({ ...r, id: key(r, i) }));
const Delta = ({ a, b, suffix = ' pts' }: { a?: number | null; b?: number | null; suffix?: string }) => {
  const d = delta(a, b);
  if (d == null || Math.abs(d) < 0.5) return <span className="text-muted-foreground">no change</span>;
  return <span className={d > 0 ? 'text-hit' : 'text-destructive'}>{d > 0 ? <ArrowUpRight className="inline size-3.5" /> : <ArrowDownRight className="inline size-3.5" />}{Math.abs(d).toFixed(0)}{suffix}</span>;
};
const Q = ({ id, qid, text }: { id: string; qid: string; text: string }) => <a href={href('p', id, 'q', qid)} className="no-underline hover:underline" onClick={(e) => e.stopPropagation()}>{text}</a>;

// #1 digest
function Digest({ id }: { id: string }) {
  const [days, setDays] = useState(7);
  const { data: d, loading } = useApi<any>(`/projects/${id}/reports/digest?days=${days}`);
  if (!d) return loading ? <Loading /> : null;
  if (d.empty) return <Empty title="No finished runs yet" mote="archive" />;
  const df = d.diff;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-lg font-semibold">Digest</h2><div className="text-xs text-muted-foreground">{runReference(d.latest.number, 'Latest run')} ({fmtDate(d.latest.created_at)}){d.baseline ? ` vs. ${runReference(d.baseline.number, 'run')} (${fmtDate(d.baseline.created_at)})` : ''}</div></div>
        <Select value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>vs. ~7 days ago</option><option value={30}>vs. ~30 days ago</option><option value={1}>vs. previous run</option></Select>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <Kpi label="Visibility" value={pct(df?.after.visibility ?? d.kpis.visibility)} sub={df ? <Delta a={df.before.visibility} b={df.after.visibility} /> : 'first run'} />
        <Kpi label="Recommended" value={pct(df?.after.recommended_rate ?? d.kpis.recommended_rate)} sub={df ? <Delta a={df.before.recommended_rate} b={df.after.recommended_rate} /> : ''} />
        <Kpi label="Gained / lost" value={df ? <><span className="text-hit">+{df.gained.length}</span> / <span className="text-destructive">−{df.lost.length}</span></> : '—'} sub="question × model cells" />
        <Kpi label="Inaccurate claims" value={d.inaccuracies.length} sub={`${d.broken_links} broken links`} tone={d.inaccuracies.length ? 'down' : null} href={href('p', id, 'reports', 'accuracy')} />
      </div>
      {d.summary && <Card data-testid="digest-ai-summary" className="digest-ai-summary mb-4 border-violet-200 bg-violet-50 dark:border-violet-800 dark:bg-violet-950"><CardHead title={<span className="inline-flex items-center gap-1.5"><Sparkles aria-hidden="true" className="size-4 text-violet-700 dark:text-violet-300" /> AI summary of {runReference(d.latest.number, 'run')}</span>} /><Markdown md={d.summary} /></Card>}
      {df && (
        <div className="mb-4 grid gap-3.5 xl:grid-cols-2">
          <ChangeList id={id} title="Newly mentioning you" items={df.gained} tone="ok" />
          <ChangeList id={id} title="Stopped mentioning you" items={df.lost} tone="err" />
        </div>
      )}
      <div className="grid gap-3.5 xl:grid-cols-2">
        <Card><CardHead title="Top gaps" right={<a href={href('p', id, 'reports', 'gaps')}>all</a>} />
          {d.gaps.length ? <ul className="flex flex-col gap-1.5">{d.gaps.map((g: any) => <li key={g.question_id}><Q id={id} qid={g.question_id} text={g.question} /> <span className="text-xs text-muted-foreground">→ {g.competitors.slice(0, 3).map((c: any) => c.name).join(', ') || 'no competitors'}</span></li>)}</ul> : <p className="text-muted-foreground">No gaps — every question gets a mention.</p>}
        </Card>
        <Card><CardHead title="Open actions" right={<a href={href('p', id, 'actions')}>all</a>} />
          {d.open_actions.length ? <ul className="flex flex-col gap-1.5">{d.open_actions.map((a: any) => <li key={a.id}><Pill tone={a.impact === 'high' ? 'err' : a.impact === 'medium' ? 'warn' : 'default'}>{a.impact}</Pill> <a href={href('p', id, 'actions', a.id)}>{a.title}</a></li>)}</ul> : <p className="text-muted-foreground">No open actions. Generate a plan on the Actions tab.</p>}
        </Card>
      </div>
    </>
  );
}
function ChangeList({ id, title, items, tone }: { id: string; title: string; items: any[]; tone: 'ok' | 'err' }) {
  return (
    <Card>
      <CardHead title={title} sub={String(items.length)} />
      {items.length ? (
        <ul className="flex flex-col gap-1.5 text-sm">
          {items.slice(0, 15).map((x, i) => (
            <li key={i} className="flex items-start gap-2"><Pill tone={tone}>{shortModel(x.model_id)}</Pill>
              <a href={href('p', id, 'a', x.after.id)} className="no-underline hover:underline">{x.question}</a></li>
          ))}
        </ul>
      ) : <p className="text-muted-foreground">None.</p>}
    </Card>
  );
}

// #2 run diff
function Diff({ id, route }: { id: string; route: Route }) {
  const a = route.query.get('a') || '', b = route.query.get('b') || '';
  const runs = useApi<any[]>(`/projects/${id}/runs`);
  const { data: d, loading } = useApi<any>(`/projects/${id}/reports/diff?a=${a}&b=${b}`);
  const done = (runs.data || []).filter((r) => r.status !== 'running');
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        Compare
        <Select value={a || d?.a || ''} onChange={(e) => setQuery({ a: e.target.value })}>{done.map((r) => <option key={r.id} value={r.id}>{runNumberLabel(r.number)} · {fmtDay(r.created_at)}{r.web_search ? ' · web' : ''}</option>)}</Select>
        →
        <Select value={b || d?.b || ''} onChange={(e) => setQuery({ b: e.target.value })}>{done.map((r) => <option key={r.id} value={r.id}>{runNumberLabel(r.number)} · {fmtDay(r.created_at)}{r.web_search ? ' · web' : ''}</option>)}</Select>
      </div>
      {d?.paired && <p className="mb-3 text-sm text-muted-foreground">Paired comparison: no web search requested → web search enabled. Only matching successful answers in both runs are compared.</p>}
      {!d ? (loading ? <Loading /> : null) : d.empty ? <Empty title="Need two finished runs to compare" mote="compare" /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3.5 xl:grid-cols-4">
            <Kpi label="Visibility" value={`${pct(d.before.visibility)} → ${pct(d.after.visibility)}`} sub={<Delta a={d.before.visibility} b={d.after.visibility} />} />
            <Kpi label="Gained" value={d.gained.length} sub="cells now mentioning you" tone="up" />
            <Kpi label="Lost" value={d.lost.length} sub="cells that dropped you" tone={d.lost.length ? 'down' : null} />
            <Kpi label="Compared" value={d.compared} sub="cells present in both runs" />
          </div>
          <div className="grid gap-3.5 xl:grid-cols-2">
            <ChangeList id={id} title="Gained" items={d.gained} tone="ok" />
            <ChangeList id={id} title="Lost" items={d.lost} tone="err" />
            <Card><CardHead title="Position or rate changed" sub={String(d.changed.length)} />
              <ul className="flex flex-col gap-1.5 text-sm">{d.changed.slice(0, 20).map((x: any, i: number) => <li key={i}><Pill>{shortModel(x.model_id)}</Pill> <a href={href('p', id, 'a', x.after.id)}>{x.question}</a> <span className="text-muted-foreground">{pct(x.before.rate)} #{x.before.position?.toFixed(1) ?? '–'} → {pct(x.after.rate)} #{x.after.position?.toFixed(1) ?? '–'}</span></li>)}</ul>
            </Card>
            <Card><CardHead title="New competitor appearances" sub={String(d.competitorNew.length)} />
              <ul className="flex flex-col gap-1.5 text-sm">{d.competitorNew.slice(0, 20).map((x: any, i: number) => <li key={i}>{x.competitors.map((c: string) => <Pill key={c} tone="warn">{c}</Pill>)} in {shortModel(x.model_id)} · <a href={href('p', id, 'a', x.after.id)}>{x.question}</a></li>)}</ul>
            </Card>
          </div>
        </>
      )}
    </>
  );
}

// #3 gaps
function Gaps({ id, fq }: { id: string; fq: (e?: any) => string }) {
  const { data, loading } = useApi<any[]>(`/projects/${id}/reports/gaps${fq()}`);
  const { busy, run } = useAction();
  if (!data) return loading ? <Loading /> : null;
  const cols: Col<any>[] = [
    { key: 'question', header: 'Question', sortable: true, render: (v, r) => <><Q id={id} qid={r.question_id} text={v} />{r.target_url && <div className="text-xs text-muted-foreground">→ {r.target_url}</div>}</> },
    { key: 'competitor_models', header: 'Models naming competitors', sortable: true, className: 'text-right', render: (v, r) => `${v}/${r.models_answered}` },
    { key: 'competitors', header: 'Named instead', render: (v: any[]) => <div className="flex flex-wrap gap-1">{v.slice(0, 6).map((c) => <Pill key={c.name} tone="warn">{c.name} ×{c.count}</Pill>)}</div> },
    { key: 'act', header: '', className: 'text-right', render: (_v, r) => (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <Button size="sm" variant="ai" icon={<FileText className="size-3.5" />} loading={busy === `b${r.question_id}`} onClick={() => run(`b${r.question_id}`, () => api(`/questions/${r.question_id}/ai/brief`, { body: {} }), 'Brief ready').then((x) => x && (location.hash = href('p', id, 'q', r.question_id)))}>Brief</Button>
      </div>
    ) },
  ];
  return (
    <>
      <CardHead title="Gap report" sub="questions where no model mentions you — your content backlog" right={data.length > 0 && <Button size="sm" variant="ai" icon={<Sparkles className="size-3.5" />} loading={busy === 'why'} onClick={() => run('why', () => api(`/projects/${id}/ai/why-not-us`, { body: {} }), 'Analysis ready').then((x) => x && (location.hash = href('p', id, 'ai')))}>Why not us? (all gaps)</Button>} />
      <Table label="Gaps" rows={withIds(data, (r) => String(r.question_id))} columns={cols} onRowClick={(r) => (location.hash = href('p', id, 'q', r.question_id))}
        empty={<div className="py-8 text-center text-muted-foreground">No gaps — every question gets at least one mention. 🎉</div>} />
    </>
  );
}

// #4 head-to-head
function HeadToHead({ id, project, fq, route }: { id: string; project: any; fq: (e?: any) => string; route: Route }) {
  const comp = route.query.get('competitor') || project.competitor_terms[0]?.name || '';
  const { data, loading } = useApi<any>(comp ? `/projects/${id}/reports/head-to-head${fq({ competitor: comp })}` : null);
  const [bucket, setBucket] = useState('');
  if (!project.competitor_terms.length) return <Empty title="Add competitors first" mote="rivals" action={<a href={href('p', id, 'settings')}>Project settings</a>} />;
  const labels: Record<string, string> = { only_them: `Only ${comp}`, only_you: `Only ${project.name}`, both: 'Both', neither: 'Neither' };
  const rows = (data?.rows || []).filter((r: any) => !bucket || r.bucket === bucket);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {project.name} vs.
        <Select value={comp} onChange={(e) => setQuery({ competitor: e.target.value })}>{project.competitor_terms.map((c: any) => <option key={c.name}>{c.name}</option>)}</Select>
        <a href={href('p', id, 'c', comp)} className="ml-2">{comp} profile →</a>
      </div>
      {!data ? (loading ? <Loading /> : null) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3.5 xl:grid-cols-4">
            {(['only_them', 'both', 'only_you', 'neither'] as const).map((k) => (
              <button key={k} onClick={() => setBucket(bucket === k ? '' : k)} className={cn('rounded-lg border bg-card p-4 text-left', bucket === k ? 'border-primary ring-2 ring-ring/30' : 'border-border hover:border-ring')}>
                <div className="text-xs text-muted-foreground">{labels[k]}</div><div className={cn('text-2xl font-semibold', k === 'only_them' && 'text-comp', k === 'only_you' && 'text-hit')}>{data.counts[k]}</div><div className="text-xs text-muted-foreground">questions</div>
              </button>
            ))}
          </div>
          <Table label="Head to head" rows={withIds(rows, (r) => String(r.question_id))} onRowClick={(r) => (location.hash = href('p', id, 'q', r.question_id))} columns={[
            { key: 'question', header: 'Question', sortable: true, render: (v, r) => <Q id={id} qid={r.question_id} text={v} /> },
            { key: 'you', header: project.name, sortable: true, className: 'text-right tabular-nums', render: (v) => pct(v) },
            { key: 'them', header: comp, sortable: true, className: 'text-right tabular-nums', render: (v) => pct(v) },
            { key: 'bucket', header: '', render: (v) => <Pill tone={v === 'only_them' ? 'warn' : v === 'only_you' ? 'ok' : v === 'both' ? 'info' : 'default'}>{labels[v]}</Pill> },
          ]} />
        </>
      )}
    </>
  );
}

// #5 competitor trends
function CompetitorTrends({ id, fq }: { id: string; fq: (e?: any) => string }) {
  const { data, loading } = useApi<any>(`/projects/${id}/reports/competitor-trend${fq()}`);
  if (!data) return loading ? <Loading /> : null;
  if (data.runs.length < 1) return <Empty title="No runs yet" mote="history" />;
  const series = data.names.map((n: string, i: number) => ({ name: n, bold: i === 0, color: SERIES[i % SERIES.length], points: data.runs.map((r: any) => ({ x: runLabel(r), y: r.share[n] ?? null })) }));
  const last = data.runs[data.runs.length - 1];
  return (
    <>
      <Card className="mb-4"><CardHead title="Share of answers mentioning each brand" sub="per run" /><LineChart series={series} height={240} /><Legend items={series.map((s: any) => ({ name: s.name, color: s.color, bold: s.bold }))} /></Card>
      <Card><CardHead title={runReference(last.number, 'Latest run')} />
        <Bars rows={data.names.map((n: string, i: number) => ({ key: n, label: n, value: last.share[n], you: i === 0, href: i ? href('p', id, 'c', n) : undefined })).sort((a: any, b: any) => (b.value ?? 0) - (a.value ?? 0))} />
      </Card>
    </>
  );
}

// #6 heatmap
function ModelHeatmap({ id, fq }: { id: string; fq: (e?: any) => string }) {
  const { data, loading } = useApi<any>(`/projects/${id}/reports/heatmap${fq()}`);
  if (!data) return loading ? <Loading /> : null;
  if (!data.runs.length) return <Empty title="No runs yet" mote="grid" />;
  const byRun = Object.fromEntries(data.runs.map((r: any) => [String(r.id), r]));
  return (
    <>
      <CardHead title="Visibility by model × run" sub="dashed-outline cells = model version changed since previous run" />
      <Heatmap rows={data.models.map((m: any) => ({ key: m.id, label: m.name }))} cols={data.runs.map((r: any) => ({ key: String(r.id), label: <span title={fmtDate(r.created_at)}>{runNumberLabel(r.number)}{r.web_search ? ' 🌐' : ''}</span> }))}
        value={(m, r) => byRun[r].visibility[m]} cellHref={(m, r) => `${href('p', id, 'runs', r)}`}
        cellTitle={(m, r) => byRun[r].versions[m] ? `Model: ${byRun[r].versions[m]}` : undefined} />
    </>
  );
}

// #7 by tag
function ByTag({ id, fq }: { id: string; fq: (e?: any) => string }) {
  const { data, loading } = useApi<any[]>(`/projects/${id}/reports/by-tag${fq()}`);
  if (!data) return loading ? <Loading /> : null;
  return (
    <>
      <Card className="mb-4"><CardHead title="Visibility by tag" sub="which positioning lands" /><Bars rows={data.map((t) => ({ key: t.tag, label: t.tag, value: t.visibility, href: `${href('p', id)}?tag=${encodeURIComponent(t.tag)}` }))} /></Card>
      <Table label="Tags" rows={withIds(data, (r) => r.tag)} columns={[
        { key: 'tag', header: 'Tag', sortable: true }, { key: 'questions', header: 'Questions', sortable: true, className: 'text-right' },
        { key: 'visibility', header: 'Visibility', sortable: true, className: 'text-right', render: (v) => pct(v) },
        { key: 'recommended_rate', header: 'Recommended', sortable: true, className: 'text-right', render: (v) => pct(v) },
        { key: 'avg_position', header: 'Avg position', sortable: true, className: 'text-right', render: (v) => (v ? `#${v.toFixed(1)}` : '—') },
        { key: 'cited_rate', header: 'Cited', sortable: true, className: 'text-right', render: (v) => pct(v) },
      ]} />
    </>
  );
}

// #8 positions
const POS_COLORS: Record<string, string> = { '1': '#2f7d5b', '2': '#5c9e7e', '3': '#93c2a8', '4+': '#c7dfd0', 'not mentioned': '#e7e6e1' };
function Positions({ id, fq, names }: { id: string; fq: (e?: any) => string; names?: any[] }) {
  const { data, loading } = useApi<any>(`/projects/${id}/reports/positions${fq()}`);
  if (!data) return loading ? <Loading /> : null;
  const parts = (d: any) => Object.keys(POS_COLORS).map((k) => ({ label: k === 'not mentioned' ? 'not mentioned' : `#${k}`, value: d[k], color: POS_COLORS[k] }));
  const nm = Object.fromEntries((names || []).map((m: any) => [m.id, m.name]));
  return (
    <>
      <Card className="mb-4"><CardHead title="Where you're named" sub={`${data.total} latest answers`} /><StackBar parts={parts(data.dist)} /></Card>
      <Card><CardHead title="By model" />
        <div className="flex flex-col gap-3.5">{Object.entries(data.byModel).map(([m, d]: any) => <div key={m}><div className="mb-1 text-sm font-medium">{nm[m] || m}</div><StackBar parts={parts(d)} /></div>)}</div>
      </Card>
    </>
  );
}

// #9 web on vs off
function WebCompare({ id, fq }: { id: string; fq: (e?: any) => string }) {
  const { data, loading } = useApi<any>(`/projects/${id}/reports/web-compare${fq()}`);
  if (!data) return loading ? <Loading /> : null;
  if (!data.on.cells || !data.off.cells) return <Empty title="Run both kinds" mote="toggle">This report compares runs with web search not requested and with search enabled. You have {data.off.cells ? 'off' : 'no off'} and {data.on.cells ? 'on' : 'no on'} runs so far.</Empty>;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3.5 xl:grid-cols-3">
        <Kpi label="No web search requested" value={pct(data.off.visibility)} sub={`${data.off.cells} cells`} />
        <Kpi label="Web search enabled" value={pct(data.on.visibility)} sub={`${data.on.cells} cells`} />
        <Kpi label="Difference" value={<Delta a={data.off.visibility} b={data.on.visibility} />} sub="change in measured visibility" />
      </div>
      <Table label="By model" rows={withIds(data.perModel, (r) => r.id)} columns={[
        { key: 'name', header: 'Model', sortable: true }, { key: 'off', header: 'Web off', sortable: true, className: 'text-right', render: (v) => pct(v) },
        { key: 'on', header: 'Web on', sortable: true, className: 'text-right', render: (v) => pct(v) },
        { key: 'd', header: 'Δ', className: 'text-right', sortable: true, sortValue: (r) => delta(r.off, r.on), render: (_v, r) => <Delta a={r.off} b={r.on} /> },
      ]} />
      <div className="h-4" />
      <Table label="By question" rows={withIds(data.perQuestion, (r) => String(r.question_id))} onRowClick={(r) => (location.hash = href('p', id, 'q', r.question_id))} columns={[
        { key: 'question', header: 'Question', sortable: true, render: (v, r) => <Q id={id} qid={r.question_id} text={v} /> },
        { key: 'off', header: 'Web off', sortable: true, className: 'text-right', render: (v) => pct(v) },
        { key: 'on', header: 'Web on', sortable: true, className: 'text-right', render: (v) => pct(v) },
        { key: 'd', header: 'Δ', className: 'text-right', sortable: true, sortValue: (r) => delta(r.off, r.on), render: (_v, r) => <Delta a={r.off} b={r.on} /> },
      ]} />
    </>
  );
}

// #10 citations, #35 outreach, #21 target pages
function Citations({ id, fq, project }: { id: string; fq: (e?: any) => string; project: any }) {
  const { data, loading } = useApi<any>(`/projects/${id}/reports/citations${fq()}`);
  if (!data) return loading ? <Loading /> : null;
  if (!data.answers) return <Empty title="No web-search runs yet" mote="source">Run with web search on to see which sources AI assistants cite.</Empty>;
  const dom = (d: string) => <span className="inline-flex items-center gap-1.5"><img src={favicon('https://' + d)} alt="" className="size-4 rounded-sm" loading="lazy" />{d}</span>;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <Kpi label="Answers with sources" value={`${data.answers_with_sources}/${data.answers}`} sub="latest web-search answers" />
        <Kpi label="Your pages cited" value={data.own_pages.reduce((a: number, p: any) => a + p.citations, 0)} sub={project.target_domain || 'set your domain in Settings'} />
        <Kpi label="Domains cited" value={data.domains.length} />
        <Kpi label="Outreach targets" value={data.outreach.length} sub="cited where you're absent" />
      </div>
      {data.targets.length > 0 && (
        <div className="mb-4"><CardHead title="Target pages" sub="is the page you want cited for each question actually cited?" />
          <Table label="Target pages" rows={withIds(data.targets, (r) => String(r.question_id))} columns={[
            { key: 'question', header: 'Question', render: (v, r) => <Q id={id} qid={r.question_id} text={v} /> },
            { key: 'target_url', header: 'Target page', render: (v) => <a href={v} target="_blank" rel="noreferrer" className="break-all">{v}</a> },
            { key: 'cited', header: 'Cited in', sortable: true, className: 'text-right', render: (v, r) => <Pill tone={v ? 'ok' : 'err'}>{v}/{r.answers}</Pill> },
          ]} />
        </div>
      )}
      <div className="mb-4"><CardHead title="Outreach targets" sub="third-party domains cited in answers that don't mention you — expand a row for the exact URLs and responses" />
        <Table label="Outreach" rows={withIds(data.outreach, (r) => r.domain)} expand={(r) => <CitationDrill pid={id} project={project} items={r.items.filter((x: any) => !x.you)} />} columns={[
          { key: 'domain', header: 'Domain', sortable: true, render: (v) => <a href={`https://${v}`} target="_blank" rel="noreferrer" className="no-underline">{dom(v)}</a> },
          { key: 'answers_without_you', header: 'Answers without you', sortable: true, className: 'text-right' },
          { key: 'citations', header: 'Total citations', sortable: true, className: 'text-right' },
          { key: 'questions', header: 'Questions', className: 'text-right', render: (v) => v.length },
        ]} />
      </div>
      <CardHead title="All cited domains" sub="expand a row for every exact URL and the responses that cited it" />
      <Table label="Domains" rows={withIds(data.domains, (r) => r.domain)} expand={(r) => <CitationDrill pid={id} project={project} items={r.items} />} columns={[
        { key: 'domain', header: 'Domain', sortable: true, render: (v, r) => <span className="flex items-center gap-1.5">{dom(v)}{r.own && <Pill tone="ok">you</Pill>}{r.competitor && <Pill tone="warn">{r.competitor}</Pill>}</span> },
        { key: 'citations', header: 'Citations', sortable: true, className: 'text-right' },
        { key: 'answers', header: 'Answers', sortable: true, className: 'text-right' },
        { key: 'answers_without_you', header: 'Without you', sortable: true, className: 'text-right' },
      ]} initialSort={{ field: 'citations', order: 'desc' }} />
      {data.top_pages.length > 0 && (
        <><div className="h-4" /><CardHead title="Most-cited pages" />
          <Table label="Pages" rows={withIds(data.top_pages, (r) => r.url)} expand={(r) => <CitationDrill pid={id} project={project} items={r.items} groupByUrl={false} />} columns={[
            { key: 'title', header: 'Page', render: (v, r) => <span className="flex items-start gap-1.5"><img src={favicon(r.url)} alt="" className="mt-0.5 size-4 rounded-sm" loading="lazy" /><span className="min-w-0"><a href={r.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{v || r.url}</a>{r.own && <Pill tone="ok" className="ms-1.5">you</Pill>}<span className="block break-all font-mono text-muted-foreground text-xs">{r.url}</span></span></span> },
            { key: 'domain', header: 'Domain', sortable: true }, { key: 'citations', header: 'Citations', sortable: true, className: 'text-right' },
          ]} /></>
      )}
    </>
  );
}

// #12 framing
function Framing({ id, fq }: { id: string; fq: (e?: any) => string }) {
  const { data, loading } = useApi<any>(`/projects/${id}/reports/framing${fq()}`);
  if (!data) return loading ? <Loading /> : null;
  if (!data.mentioned) return <Empty title="No AI-scored mentions yet" mote="insights">Turn on AI scoring in Settings (on by default) and run, or score existing answers from the AI insights tab.</Empty>;
  const sc = { positive: '#2f7d5b', neutral: '#b9bfb9', mixed: '#d39a46', negative: '#b43c32' } as any;
  return (
    <>
      <div className="mb-4 grid gap-3.5 xl:grid-cols-2">
        <Card><CardHead title="Sentiment when mentioned" sub={`${data.mentioned} answers`} /><StackBar parts={Object.entries(data.sentiment).map(([k, v]: any) => ({ label: k, value: v, color: sc[k] }))} /></Card>
        <Card><CardHead title="Features credited to you" /><div className="flex flex-wrap gap-1.5">{data.features.map((f: any) => <Pill key={f.name}>{f.name} ×{f.count}</Pill>)}{!data.features.length && <span className="text-muted-foreground">None yet</span>}</div></Card>
      </div>
      <Table label="Descriptions" rows={withIds(data.items, (r) => String(r.id))} onRowClick={(r) => (location.hash = href('p', id, 'a', r.id))} columns={[
        { key: 'description', header: 'How you’re described', render: (v) => v || <span className="text-muted-foreground">—</span> },
        { key: 'sentiment', header: 'Tone', sortable: true, render: (v) => v && <Pill tone={v === 'positive' ? 'ok' : v === 'negative' ? 'err' : 'default'}>{v}</Pill> },
        { key: 'recommended', header: 'Recommended', sortable: true, render: (v) => (v ? 'yes' : 'no') },
        { key: 'model', header: 'Model', sortable: true }, { key: 'question', header: 'Question', render: (v, r) => <Q id={id} qid={r.question_id} text={v} /> },
      ]} />
    </>
  );
}

// #13 accuracy
function Accuracy({ id, fq }: { id: string; fq: (e?: any) => string }) {
  const { data, loading } = useApi<any>(`/projects/${id}/reports/accuracy${fq()}`);
  if (!data) return loading ? <Loading /> : null;
  return (
    <>
      {!data.has_facts && <div className="mb-4 flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/8 px-4 py-3 text-warning-foreground"><AlertTriangle className="size-4" />Add a product fact sheet in <a href={href('p', id, 'settings')}>Settings</a> so AI scoring can catch wrong claims (pricing, features, old names).</div>}
      <CardHead title="Inaccurate claims" sub={String(data.items.length)} />
      <Table label="Inaccuracies" rows={withIds(data.items)} onRowClick={(r) => (location.hash = href('p', id, 'a', r.id))} columns={[
        { key: 'claim', header: 'Claim', render: (v) => <span className="font-medium">“{v}”</span> }, { key: 'correction', header: 'Correction' },
        { key: 'model', header: 'Model', sortable: true }, { key: 'question', header: 'Question', render: (v, r) => <Q id={id} qid={r.question_id} text={v} /> },
      ]} empty={<div className="py-8 text-center text-muted-foreground">No inaccurate claims found.</div>} />
      <div className="h-5" />
      <CardHead title="Broken links models gave" sub={`${data.broken_links.length} — likely hallucinated URLs`} />
      <Table label="Broken links" rows={withIds(data.broken_links)} onRowClick={(r) => (location.hash = href('p', id, 'a', r.id))} columns={[
        { key: 'url', header: 'URL', render: (v) => <a href={v} target="_blank" rel="noreferrer" className="break-all" onClick={(e) => e.stopPropagation()}>{v}</a> },
        { key: 'status', header: 'Result', render: (v, r) => <Pill tone="err">{v ? `HTTP ${v}` : r.error}</Pill> }, { key: 'model', header: 'Model', sortable: true },
        { key: 'question', header: 'Question' },
      ]} empty={<div className="py-8 text-center text-muted-foreground">No broken links found.</div>} />
    </>
  );
}

// #28 competitor discovery
function Discovery({ id, fq, project }: { id: string; fq: (e?: any) => string; project: any }) {
  const { data, loading, reload } = useApi<any[]>(`/projects/${id}/reports/discovery${fq()}`);
  const { busy, run } = useAction();
  if (!data) return loading ? <Loading /> : null;
  const add = (name: string) => run(name, () => api(`/projects/${id}`, { method: 'PUT', body: { competitor_terms: [...project.competitor_terms, { name, terms: [name] }] } }), `Now tracking ${name}`).then(() => reload(true));
  return (
    <>
      <CardHead title="Tools the models name that you don't track" sub="from AI scoring of the latest answers" />
      <Table label="Discovered tools" rows={withIds(data, (r) => r.name)} columns={[
        { key: 'name', header: 'Tool / company', sortable: true }, { key: 'answers', header: 'Answers naming it', sortable: true, className: 'text-right' },
        { key: 'add', header: '', className: 'text-right', render: (_v, r) => <Button size="sm" icon={<Plus className="size-3.5" />} loading={busy === r.name} onClick={() => add(r.name)}>Track as competitor</Button> },
      ]} empty={<div className="py-8 text-center text-muted-foreground">Nothing new — or answers haven't been AI-scored yet.</div>} />
    </>
  );
}

// #14 cost
function Cost({ id }: { id: string }) {
  const { data, loading } = useApi<any>(`/projects/${id}/reports/cost`);
  const months = useMemo(() => data?.byMonth || [], [data]);
  if (!data) return loading ? <Loading /> : null;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <Kpi label="Total spend" value={money(data.total)} sub="answers + AI scoring + AI features" />
        <Kpi label="This month" value={money(data.month_spend)} sub={data.budget.month ? `cap ${money(data.budget.month)}` : 'no monthly cap'} tone={data.budget.month && data.month_spend > data.budget.month * 0.8 ? 'down' : null} />
        <Kpi label="Cost per mention" value={money(data.cost_per_mention)} sub={`${data.mentions} mentions`} />
        <Kpi label="Per-run cap" value={data.budget.run ? money(data.budget.run) : 'none'} href={href('p', id, 'settings')} />
      </div>
      {months.length > 1 && <Card className="mb-4"><CardHead title="By month" /><Bars format={(v) => money(v)} rows={months.map((m: any) => ({ key: m.month, label: m.month, value: m.cost }))} /></Card>}
      <CardHead title="By model" />
      <Table label="Cost by model" rows={withIds(data.byModel, (r) => r.model_id)} initialSort={{ field: 'cost', order: 'desc' }} columns={[
        { key: 'name', header: 'Model', sortable: true }, { key: 'n', header: 'Answers', sortable: true, className: 'text-right' },
        { key: 'cost', header: 'Answer cost', sortable: true, className: 'text-right', render: (v) => money(v) },
        { key: 'judge_cost', header: 'AI scoring', sortable: true, className: 'text-right', render: (v) => money(v) },
        { key: 'cost_per_mention', header: 'Per mention', sortable: true, className: 'text-right', render: (v) => money(v) },
        { key: 'latency', header: 'Avg latency', sortable: true, className: 'text-right', render: (v) => (v ? `${(v / 1000).toFixed(1)}s` : '') },
      ]} />
      <div className="h-4" />
      <div className="grid gap-4 xl:grid-cols-2">
        <div><CardHead title="By run" />
          <Table label="Cost by run" rows={withIds(data.byRun, (r) => String(r.id))} onRowClick={(r) => (location.hash = href('p', id, 'runs', r.id))} columns={[
            { key: 'number', header: 'Run', render: (v) => runNumberLabel(v) }, { key: 'created_at', header: 'When', render: (v) => fmtDay(v) },
            { key: 'total', header: 'Calls', className: 'text-right' }, { key: 'cost', header: 'Cost', sortable: true, className: 'text-right', render: (v, r) => money(v + r.judge_cost) },
          ]} /></div>
        <div><CardHead title="AI features" />
          <Table label="AI feature cost" rows={withIds(data.ai, (r) => r.kind)} columns={[
            { key: 'kind', header: 'Feature', render: (v) => v.replace(/_/g, ' ') }, { key: 'n', header: 'Uses', className: 'text-right' },
            { key: 'cost', header: 'Cost', className: 'text-right', render: (v) => money(v) },
          ]} /></div>
      </div>
      <div className="h-4" />
      <CardHead title="Most expensive questions" />
      <Table label="Cost by question" rows={withIds(data.byQuestion.slice(0, 25), (r) => String(r.question_id))} onRowClick={(r) => (location.hash = href('p', id, 'q', r.question_id))} columns={[
        { key: 'question', header: 'Question', render: (v, r) => <Q id={id} qid={r.question_id} text={v} /> }, { key: 'n', header: 'Answers', className: 'text-right' },
        { key: 'cost', header: 'Cost', className: 'text-right', render: (v) => money(v) },
      ]} />
    </>
  );
}
