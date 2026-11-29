import { useApi } from '../lib/api';
import { href } from '../lib/router';
import { fmtDay, pct } from '../lib/format';
import { Bars, Legend, LineChart } from '../components/charts';
import { Table } from '../components/Table';
import { Card, CardHead, ErrorBox, Kpi, Loading, Pill } from '../components/ui';

// Competitor profile (#18)
export function CompetitorPage({ id, name }: { id: number; name: string }) {
  const { data: d, error } = useApi<any>(`/projects/${id}/competitors/${encodeURIComponent(name)}?persona=`);
  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading />;
  const series = [
    { name: d.name, color: '#c47a1c', points: d.trend.map((t: any) => ({ x: `#${t.id} ${fmtDay(t.created_at)}`, y: t.them })) },
    { name: 'You', color: '#2f7d5b', bold: true, points: d.trend.map((t: any) => ({ x: `#${t.id} ${fmtDay(t.created_at)}`, y: t.you })) },
  ];
  return (
    <>
      <div className="mb-4">
        <div className="mb-1 text-[12.5px] text-muted-foreground"><a href={href('p', id, 'reports', 'competitors')} className="no-underline hover:text-foreground">Competitors</a> / {d.name}</div>
        <h1 className="text-[21px] font-semibold">{d.name}</h1>
        <div className="mt-1.5 flex flex-wrap gap-1.5">{d.terms.map((t: string) => <Pill key={t}>{t}</Pill>)}{!d.tracked && <Pill tone="warn">not a tracked competitor</Pill>}</div>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <Kpi label="Mentioned in" value={pct(d.rate)} sub={`${d.mentions} of ${d.answers} latest answers`} />
        <Kpi label="Recommended by" value={d.recommended_by} sub="answers (AI-scored)" />
        <Kpi label="Alongside you" value={d.with_you} sub="answers naming both" />
        <Kpi label="Questions only they win" value={d.h2h.only_them} sub={<a href={`${href('p', id, 'reports', 'head-to-head')}?competitor=${encodeURIComponent(d.name)}`}>head-to-head →</a>} />
      </div>
      <div className="mb-4 grid gap-3.5 xl:grid-cols-[1.3fr_1fr]">
        {d.trend.length > 1 ? <Card><CardHead title="Mention share over time" /><LineChart series={series} /><Legend items={series.map((s) => ({ name: s.name, color: s.color, bold: s.bold }))} /></Card> : <Card><CardHead title="Mention share over time" /><p className="text-muted-foreground">Needs two runs.</p></Card>}
        <Card><CardHead title="By model" /><Bars tone={() => 'comp'} rows={d.perModel.filter((m: any) => m.rate != null).map((m: any) => ({ key: m.id, label: m.name, value: m.rate }))} /></Card>
      </div>
      <CardHead title="Answers mentioning them" sub={String(d.items.length)} />
      <Table label="Competitor answers" rows={d.items.map((x: any) => ({ ...x, id: String(x.id) }))} onRowClick={(r) => (location.hash = href('p', id, 'a', r.id))} columns={[
        { key: 'question', header: 'Question', sortable: true }, { key: 'model', header: 'Model', sortable: true },
        { key: 'you', header: 'You too?', sortable: true, render: (v) => (v ? <Pill tone="ok">yes</Pill> : <Pill tone="warn">no</Pill>) },
      ]} />
    </>
  );
}
