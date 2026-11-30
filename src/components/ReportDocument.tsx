import { runReference } from '../../lib/runLabels';
import { fmtDate, fmtDay, pct } from '../lib/format';
import { Bars, LineChart } from './charts';
import { Markdown } from './Markdown';
import { ReportAnswers, type ReportAppendix } from './ReportAnswers';
import { siteUrl } from '../lib/evidence';

/** What lib/shares.js reportData() returns: only what the report shows. */
export type ReportData = {
  generated_at: string;
  appendix?: ReportAppendix;
  project: { name: string; target_domain: string };
  questions: number;
  models: string[];
  kpis: { visibility: number | null; recommended_rate: number | null; avg_position: number | null; cited_rate: number | null };
  summary: string | null;
  trend: { created_at: string; visibility: number }[];
  per_model: { id: string; name: string; visibility: number | null }[];
  share_of_voice: { name: string; cells: number; you: boolean }[];
  gaps: { question_id: string; question: string; competitors: string[] }[];
  outreach: { domain: string; answers_without_you: number }[];
  latest: { id: string; number: number | null; created_at: string } | null;
};

/** The AI visibility report itself: page one, then the evidence pages behind it.
 * Used by the signed-in Report page and the public share link (/r/<token>). */
export function ReportDocument({ data: r }: { data: ReportData }) {
  const k = r.kpis;
  const site = siteUrl(r.project.target_domain);
  return (
    <>
    <article className="report-document rounded-lg border border-border p-10 max-sm:p-5">
      <header className="mb-6 border-b border-border pb-4">
        <div className="text-xs uppercase tracking-wider text-muted-foreground">AI visibility report · {fmtDay(r.generated_at)}</div>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{r.project.name}</h1>
        <p className="text-muted-foreground">
          How {r.models.length} AI assistants answer {r.questions} questions buyers ask
          {/* A plain, followable link: shared reports credit the brand's own site. */}
          {r.project.target_domain ? <> · {site ? <a href={site} className="report-site-link text-[color:var(--primary)]">{r.project.target_domain}</a> : r.project.target_domain}</> : null}
        </p>
      </header>
      <section className="mb-6 grid grid-cols-4 gap-4 max-sm:grid-cols-2">
        {[['Visibility', pct(k.visibility)], ['Recommended', pct(k.recommended_rate)], ['Avg. position', k.avg_position ? `#${k.avg_position.toFixed(1)}` : '—'], ['Cited as source', pct(k.cited_rate)]].map(([l, v]) => (
          <div key={l}><div className="text-xs text-muted-foreground">{l}</div><div className="text-3xl font-semibold tabular-nums">{v}</div></div>
        ))}
      </section>
      {r.summary && <section className="mb-6"><h2 className="mb-2 text-base font-semibold">Summary</h2><Markdown md={r.summary} /></section>}
      {r.trend.length > 1 && <section className="mb-6 break-inside-avoid"><h2 className="mb-2 text-base font-semibold">Visibility over time</h2><LineChart series={[{ name: 'Visibility', bold: true, points: r.trend.map((t) => ({ x: fmtDay(t.created_at), y: t.visibility })) }]} height={170} /></section>}
      <section className="mb-6 grid grid-cols-2 gap-8 break-inside-avoid max-sm:grid-cols-1">
        <div><h2 className="mb-2 text-base font-semibold">By assistant</h2><Bars rows={[...r.per_model].sort((a, b) => (b.visibility ?? 0) - (a.visibility ?? 0)).map((m) => ({ key: m.id, label: m.name, value: m.visibility }))} /></div>
        <div><h2 className="mb-2 text-base font-semibold">Share of voice</h2><Bars format={(v) => String(v ?? 0)} rows={[...r.share_of_voice].sort((a, b) => b.cells - a.cells).map((x) => ({ key: x.name, label: x.name, value: x.cells, you: x.you }))} /></div>
      </section>
      <section className="mb-6 break-inside-avoid">
        <h2 className="mb-2 text-base font-semibold">Biggest gaps</h2>
        {r.gaps.length ? <ol className="list-decimal pl-5 text-sm">{r.gaps.map((x) => <li key={x.question_id} className="mb-1">{x.question} <span className="text-muted-foreground">— assistants name {x.competitors.join(', ') || 'no one in particular'}</span></li>)}</ol> : <p>Every question gets at least one mention.</p>}
      </section>
      {r.outreach.length > 0 && (
        <section className="mb-6 break-inside-avoid">
          <h2 className="mb-2 text-base font-semibold">Sources assistants cite where you're missing</h2>
          <p className="text-sm">{r.outreach.map((x) => `${x.domain} (${x.answers_without_you})`).join(' · ')}</p>
        </section>
      )}
      <footer className="mt-8 border-t border-border pt-3 text-xs text-muted-foreground">
        {r.latest ? <>{runReference(r.latest.number, 'Latest run')} · {fmtDate(r.latest.created_at)} · </> : null}Models: {r.models.join(', ')}
      </footer>
    </article>
    {r.appendix && <ReportAnswers data={r.appendix} brand={r.project.name} site={site} />}
    </>
  );
}
