import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { CompetitorIcon, CompetitorLogoAction } from '../components/CompetitorIcon';
import { LineChart } from '../components/charts';
import { Button, Card, CardHead, ErrorBox, Loading, Pill, Select } from '../components/ui';
import { Table, type Col } from '../components/Table';
import { useApi } from '../lib/api';
import { href } from '../lib/router';

type Competitor = { competitor_id: string | null; logo_available: boolean; key: string; name: string; strong: boolean; tracked: boolean; answers: number; models: number; first_seen: string | null };
type RunReport = {
  run_id: string;
  coverage: { answers: number; scored: number; models: number };
  competitors: (Competitor & { evidence: { id: string; model: string; strong: boolean }[] })[];
};
type Day = { day: string; total: number; scored: number; answers: number; models: number; strong_answers: number };
type DirectoryEntry = Competitor & { last_seen: string | null };
type History = { can_research_logos: boolean; range: string; selected: string | null; directory: DirectoryEntry[]; competitors: (Competitor & { last_seen: string })[]; timeline: Day[] };

const full = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const short = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric' });
const dateLabel = (day: string) => full.format(new Date(day));
const shortDate = (day: string) => short.format(new Date(day));
const badge = (r: Competitor) => r.tracked ? <Pill>Tracked</Pill> : !r.strong ? <Pill tone="warn">Needs review</Pill> : <Pill tone="info">Untracked</Pill>;

const rowIcon = (projectId: string, competitor: Competitor) => competitor.competitor_id
  ? <CompetitorIcon projectId={projectId} competitorId={competitor.competitor_id} name={competitor.name} hasLogo={competitor.logo_available} />
  : null;

export function RunCompetitors({ projectId, runId, revision }: { projectId: string; runId: string; revision: string }) {
  const { data, error, loading, reload } = useApi<RunReport>(`/runs/${encodeURIComponent(runId)}/competitors`, [revision]);
  const report = data?.run_id === runId ? data : null;
  const newCount = report?.competitors.filter((c) => c.strong && !c.first_seen).length ?? 0;
  const table = report?.competitors.map((r) => ({ ...r, id: r.key })) ?? [];
  const columns: Col<(typeof table)[number]>[] = [
    { key: 'name', header: 'Competitor', sortable: true, render: (v, r) => <span className="inline-flex flex-wrap items-center gap-1.5 font-medium">{rowIcon(projectId, r)}{v} {badge(r)}</span> },
    { key: 'first_seen', header: 'Seen before?', render: (v, r) => v ? `First seen ${dateLabel(v)}` : <Pill tone={r.strong ? 'ok' : 'warn'}>{r.strong ? 'First seen in this run' : 'New candidate'}</Pill> },
    { key: 'answers', header: 'Answers', sortable: true },
    { key: 'models', header: 'Models', sortable: true },
    { key: 'evidence', header: 'Example answers', render: (_v, r) =>
      <span className="flex flex-wrap gap-x-2 gap-y-1">{r.evidence.slice(0, 3).map((a) => <a key={a.id} href={href('p', projectId, 'a', a.id)}>{a.model}</a>)}{r.models > 3 && <span className="text-muted-foreground">+{r.models - 3} more</span>}</span> },
  ];
  return (
    <Card className="mb-4" role="region" aria-label="Competitors in this run">
      <CardHead title="Competitors in this run" right={<a className="inline-flex items-center gap-1" href={href('p', projectId, 'reports', 'competitor-history')}>View history <ArrowUpRight className="size-3.5" /></a>} />
      {error ? <><ErrorBox error={error} /><Button size="sm" onClick={() => reload()}>Retry competitor report</Button></>
        : loading || !report ? <Loading /> : <>
          <p className="mb-2 text-sm">{newCount} first seen in this run · {report.coverage.answers} completed answers across {report.coverage.models} models.</p>
          <p className="mb-3 text-xs text-muted-foreground">{report.coverage.scored} of {report.coverage.answers} answers had AI scoring. Unscored answers contribute tracked-name matches only. Older tool mentions are candidates, not confirmed alternatives.</p>
          {table.length ? <Table label="Run competitors" rows={table} columns={columns} />
            : <p className="text-sm text-muted-foreground">No competitors found in the saved answers for this run.</p>}
        </>}
    </Card>
  );
}

export function CompetitorHistory({ projectId }: { projectId: string }) {
  const [range, setRange] = useState('90');
  const [selected, select] = useState('');
  const { data, error, loading, reload } = useApi<History>(`/projects/${projectId}/reports/competitor-history?days=${range}&competitor=${encodeURIComponent(selected)}`);
  const active = data?.competitors.find((r) => r.key === data.selected);
  const rows = data?.competitors.map((r) => ({ ...r, id: r.key })) ?? [];
  const directory = data?.directory.map((r) => ({ ...r, id: r.key })) ?? [];
  const dayRows = data?.timeline.filter((d) => d.answers > 0).map((d) => ({ ...d, id: d.day })).reverse() ?? [];
  const max = Math.max(1, ...((data?.timeline || []).map((d) => d.answers)));
  return (
    <>
      <Card className="mb-4">
        <CardHead title="Competitor appearances over time" />
        <p className="mb-4 text-sm text-muted-foreground">Count of saved answers that named a competitor, grouped by run date (UTC). No point means there were no completed answers that day. A zero means answers were collected but the competitor wasn’t found.</p>
        <div className="mb-4 flex flex-wrap gap-3">
          <div className="min-w-36"><span className="mb-1 block text-xs font-medium">Date range</span>
            <Select aria-label="Date range" value={range} onChange={(e) => setRange(e.target.value)}><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 365 days</option><option value="all">All time</option></Select>
          </div>
          {rows.length > 0 && <div className="min-w-44 max-w-full"><span className="mb-1 block text-xs font-medium">Competitor</span>
            <Select aria-label="Competitor" value={data?.selected || ''} onChange={(e) => select(e.target.value)}>
              {rows.map((r) => <option key={r.key} value={r.key}>{r.name}{!r.strong ? ' (needs review)' : ''}</option>)}
            </Select>
          </div>}
        </div>
        {error ? <ErrorBox error={error} /> : loading ? <Loading /> : !active || !data ? <p className="text-sm text-muted-foreground">No competitor appearances in this date range.</p> : <>
          <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
            {rowIcon(projectId, active)}<strong>{active.name}</strong>{badge(active)}
            <span className="text-muted-foreground">First seen {dateLabel(active.first_seen!)} · Last seen {dateLabel(active.last_seen)}</span>
          </div>
          <LineChart label={`${active.name} answers by date`} maxValue={max} valueFormat={(v) => String(v)}
            series={[{ name: active.name, points: data.timeline.map((d) => ({ x: shortDate(d.day), detail: dateLabel(d.day), at: Date.parse(d.day), y: d.answers })) }]} />
          <p className="mt-2 text-xs text-muted-foreground">Some older answers only captured tool names. Those appearances are marked as candidates unless other saved evidence identified an alternative. First and last seen use all available history.</p>
        </>}
      </Card>
      {!loading && !error && active && <>
        <div className="mb-5">
          <CardHead title={`${active.name} appearance dates`} />
          <Table label={`${active.name} appearance dates`} rows={dayRows} columns={[
            { key: 'day', header: 'Date (UTC)', sortable: true, render: (v) => dateLabel(v) },
            { key: 'answers', header: 'Answers naming it', sortable: true },
            { key: 'strong_answers', header: 'Tracked or identified as alternative', sortable: true },
            { key: 'models', header: 'Models', sortable: true },
            { key: 'total', header: 'Total completed answers', sortable: true },
            { key: 'scored', header: 'AI-scored answers', sortable: true },
          ]} />
        </div>
      </>}
      {!loading && !error && directory.length > 0 && <>
        <CardHead title="Saved competitors" sub={`${directory.length} in this project`} />
        <Table label="Saved competitors" rows={directory} columns={[
          { key: 'name', header: 'Competitor', sortable: true, render: (v, r) => <span className="inline-flex flex-wrap items-center gap-1.5">{rowIcon(projectId, r)}{r.answers ? <Button variant="ghost" size="sm" onClick={() => select(r.key)}>{v}</Button> : <span className="font-medium">{v}</span>} {badge(r)}</span> },
          { key: 'first_seen', header: 'First seen', sortable: true, render: (v) => v ? dateLabel(v) : 'Not seen yet' },
          { key: 'last_seen', header: 'Last seen', sortable: true, render: (v) => v ? dateLabel(v) : '—' },
          { key: 'answers', header: 'Answers in range', sortable: true },
          { key: 'models', header: 'Models in range', sortable: true },
          ...(data?.can_research_logos ? [{
            key: 'logo', header: 'App icon', render: (_v: unknown, r: (typeof directory)[number]) =>
              r.competitor_id && !r.logo_available && <CompetitorLogoAction projectId={projectId} competitorId={r.competitor_id} name={r.name} onChanged={() => { reload(true); }} />,
          }] : []),
        ]} />
      </>}
    </>
  );
}
