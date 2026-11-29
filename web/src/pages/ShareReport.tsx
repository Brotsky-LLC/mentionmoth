import { ArrowLeft, Printer } from 'lucide-react';
import { useApi } from '../lib/api';
import { href } from '../lib/router';
import { fmtDate, fmtDay, pct } from '../lib/format';
import { Bars, LineChart } from '../components/charts';
import { Markdown } from '../components/Markdown';
import { Button, Loading } from '../components/ui';

// Shareable / printable report (#15) — print to PDF from the browser.
export function ShareReport({ id }: { id: number }) {
  const s = useApi<any>(`/projects/${id}/summary?persona=`);
  const d = useApi<any>(`/projects/${id}/reports/digest?days=30`);
  const g = useApi<any[]>(`/projects/${id}/reports/gaps?persona=`);
  const c = useApi<any>(`/projects/${id}/reports/citations?persona=`);
  if (!s.data || !d.data || !g.data) return <Loading />;
  const sum = s.data, k = sum.kpis, p = sum.project;
  const trend = sum.trend.filter((t: any) => t.visibility != null);
  return (
    <div className="mx-auto max-w-[900px]">
      <div className="no-print mb-4 flex justify-between">
        <a href={href('p', id)} className="inline-flex items-center gap-1 no-underline"><ArrowLeft className="size-4" /> Back</a>
        <Button variant="primary" icon={<Printer className="size-4" />} onClick={() => window.print()}>Print / Save as PDF</Button>
      </div>
      <article className="rounded-lg border border-border bg-white p-10 print:border-0 print:p-0">
        <header className="mb-6 border-b border-border pb-4">
          <div className="text-[12px] uppercase tracking-wider text-muted-foreground">AI visibility report · {fmtDay(new Date().toISOString())}</div>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight">{p.name}</h1>
          <p className="text-muted-foreground">How {sum.models.length} AI assistants answer {sum.questions.filter((q: any) => q.active).length} questions buyers ask{p.target_domain ? ` · ${p.target_domain}` : ''}</p>
        </header>
        <section className="mb-6 grid grid-cols-4 gap-4">
          {[['Visibility', pct(k.visibility)], ['Recommended', pct(k.recommended_rate)], ['Avg. position', k.avg_position ? `#${k.avg_position.toFixed(1)}` : '—'], ['Cited as source', pct(k.cited_rate)]].map(([l, v]) => (
            <div key={l}><div className="text-[12px] text-muted-foreground">{l}</div><div className="text-[28px] font-semibold tabular-nums">{v}</div></div>
          ))}
        </section>
        {d.data.summary && <section className="mb-6"><h2 className="mb-2 text-[16px] font-semibold">Summary</h2><Markdown md={d.data.summary} /></section>}
        {trend.length > 1 && <section className="mb-6 break-inside-avoid"><h2 className="mb-2 text-[16px] font-semibold">Visibility over time</h2><LineChart series={[{ name: 'Visibility', bold: true, points: trend.map((t: any) => ({ x: fmtDay(t.created_at), y: t.visibility })) }]} height={170} /></section>}
        <section className="mb-6 grid grid-cols-2 gap-8 break-inside-avoid">
          <div><h2 className="mb-2 text-[16px] font-semibold">By assistant</h2><Bars rows={sum.perModel.filter((m: any) => m.cells).sort((a: any, b: any) => (b.visibility ?? 0) - (a.visibility ?? 0)).map((m: any) => ({ key: m.id, label: m.name, value: m.visibility }))} /></div>
          <div><h2 className="mb-2 text-[16px] font-semibold">Share of voice</h2><Bars format={(v) => String(v ?? 0)} rows={[...sum.shareOfVoice].sort((a: any, b: any) => b.cells - a.cells).map((x: any) => ({ key: x.name, label: x.name, value: x.cells, you: !!x.you }))} /></div>
        </section>
        <section className="mb-6 break-inside-avoid">
          <h2 className="mb-2 text-[16px] font-semibold">Biggest gaps</h2>
          {g.data.length ? <ol className="list-decimal pl-5 text-[13.5px]">{g.data.slice(0, 8).map((x: any) => <li key={x.question_id} className="mb-1">{x.question} <span className="text-muted-foreground">— assistants name {x.competitors.slice(0, 3).map((c: any) => c.name).join(', ') || 'no one in particular'}</span></li>)}</ol> : <p>Every question gets at least one mention.</p>}
        </section>
        {c.data?.outreach?.length > 0 && (
          <section className="mb-6 break-inside-avoid">
            <h2 className="mb-2 text-[16px] font-semibold">Sources assistants cite where you're missing</h2>
            <p className="text-[13.5px]">{c.data.outreach.slice(0, 10).map((x: any) => `${x.domain} (${x.answers_without_you})`).join(' · ')}</p>
          </section>
        )}
        <footer className="mt-8 border-t border-border pt-3 text-[11.5px] text-muted-foreground">Latest run #{d.data.latest?.id} · {fmtDate(d.data.latest?.created_at)} · Models: {sum.models.map((m: any) => m.name).join(', ')}</footer>
      </article>
    </div>
  );
}
