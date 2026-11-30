import { usageDisplay } from '../lib/usageDisplay';
import { useApp } from '../lib/app';
import { ArrowRight, X } from 'lucide-react';
import { qs, useApi } from '../lib/api';
import { href, setQuery, type Route } from '../lib/router';
import { cn } from '../lib/cn';
import { money, pct, shortModel } from '../lib/format';
import { Bars, LineChart, runLabel } from '../components/charts';
import { Mote } from '../components/mote/Mote';
import { Button, Card, CardHead, Empty, Kpi, LinkButton, Loading, Pill, Select } from '../components/ui';

export function useFilters(route: Route) {
  const q = route.query;
  return { web: q.get('web') || '', persona: q.get('persona') ?? '', tag: q.get('tag') || '', models: q.get('models') || '' };
}

/** Query string for report endpoints; persona is always sent ('' = default persona). */
export function filterQuery(f: ReturnType<typeof useFilters>, extra: Record<string, string | number | undefined> = {}) {
  const p = new URLSearchParams({ persona: f.persona });
  if (f.web) p.set('web', f.web);
  if (f.tag) p.set('tag', f.tag);
  if (f.models) p.set('models', f.models);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== '') p.set(k, String(v));
  return `?${p}`;
}

export function FilterBar({ s, f }: { s: any; f: ReturnType<typeof useFilters> }) {
  const active = f.web || f.tag || f.models || f.persona;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
      <Select value={f.web} onChange={(e) => setQuery({ web: e.target.value })} aria-label="Web search filter">
        <option value="">All runs</option><option value="off">Web search off</option><option value="on">Web search on</option>
      </Select>
      {s.tags.length > 0 && (
        <Select value={f.tag} onChange={(e) => setQuery({ tag: e.target.value })} aria-label="Tag filter">
          <option value="">All tags</option>{s.tags.map((t: string) => <option key={t}>{t}</option>)}
        </Select>
      )}
      {(s.project.personas.length > 0 || s.personas.some((p: string) => p)) && (
        <Select value={f.persona} onChange={(e) => setQuery({ persona: e.target.value })} aria-label="Persona filter">
          <option value="">Default (no persona)</option>{s.project.personas.map((p: any) => <option key={p.name}>{p.name}</option>)}
        </Select>
      )}
      {f.models && <Pill tone="info">Model: {f.models.split(',').map(shortModel).join(', ')}<button onClick={() => setQuery({ models: null })} aria-label="Clear model filter"><X className="size-3" /></button></Pill>}
      {active && <Button size="sm" variant="ghost" onClick={() => setQuery({ web: null, tag: null, models: null, persona: null })}>Clear filters</Button>}
    </div>
  );
}

export function Overview({ id, route, onRun }: { id: string; route: Route; onRun: () => void }) {
  const { canViewProviderCosts } = useApp();
  const f = useFilters(route);
  const { data: s, loading } = useApi<any>(`/projects/${id}/summary${filterQuery(f)}`);
  if (!s) return loading ? <Loading /> : null;
  const k = s.kpis;
  if (!s.questions.length) return <Empty title="Add some questions" mote="questions" action={<LinkButton variant="primary" href={href('p', id, 'questions')}>Add questions</LinkButton>}>Write the questions a buyer would type into ChatGPT, Claude, Gemini or Perplexity.</Empty>;
  if (!s.models.length) return <Empty title="Choose models to track" mote="models" action={<LinkButton variant="primary" href="#/models">Choose models</LinkButton>} />;
  if (!k.cells) return (
    <>
      <FilterBar s={s} f={f} />
      <Empty title="No answers yet" mote={Object.values(f).some(Boolean) ? 'filter' : 'snapshot'} action={<Button variant="primary" onClick={onRun}>Run questions</Button>}>{Object.values(f).some(Boolean) ? 'Nothing matches these filters.' : 'Run your questions to capture the first snapshot.'}</Empty>
    </>
  );

  const trend = s.trend.filter((t: any) => t.visibility != null);
  const sovMax = Math.max(1, ...s.shareOfVoice.map((x: any) => x.cells));
  const questions = s.questions.filter((q: any) => q.active && !q.ignored && (!f.tag || q.tags.split(',').map((t: string) => t.trim()).includes(f.tag)));
  const ignoredCount = s.questions.filter((q: any) => q.ignored).length;

  return (
    <>
      <FilterBar s={s} f={f} />
      <div className="mb-3.5 grid grid-cols-2 gap-3.5 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Visibility" value={pct(k.visibility)} sub={`mentioned in ${k.cells_mentioned} of ${k.cells} cells`} />
        <Kpi label="Recommended" value={pct(k.recommended_rate)} sub="actively suggested (AI-scored)" />
        <Kpi label="Avg. position" value={k.avg_position ? `#${k.avg_position.toFixed(1)}` : '—'} sub="order named vs. others" href={href('p', id, 'reports', 'positions')} />
        <Kpi label="Cited as source" value={pct(k.cited_rate)} sub="web-search answers" href={href('p', id, 'reports', 'citations')} />
        <Kpi label="Inaccurate" value={k.inaccurate_cells} sub="cells with wrong claims" tone={k.inaccurate_cells ? 'down' : null} href={href('p', id, 'reports', 'accuracy')} />
        <Kpi label={canViewProviderCosts ? "Spend" : "Check credits"} value={usageDisplay(canViewProviderCosts, k.total_cost, k.check_credits)} sub={`${k.answers_stored.toLocaleString()} answers stored`} href={canViewProviderCosts ? href('p', id, 'reports', 'cost') : undefined} />
      </div>

      <div className="mb-3.5 grid gap-3.5 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHead title="Visibility by model" sub="click to filter" />
          <Bars rows={s.perModel.filter((m: any) => m.cells).sort((a: any, b: any) => (b.visibility ?? -1) - (a.visibility ?? -1)).map((m: any) => ({
            key: m.id, label: m.name, value: m.visibility, href: `${href('p', id)}${qs({ ...f, models: m.id })}`,
            sub: m.resolved && m.resolved !== m.id ? <span className="font-mono text-xs">→ {shortModel(m.resolved)}</span> : undefined,
          }))} />
        </Card>
        <Card role="region" aria-label="Share of voice">
          <CardHead title="Share of voice" sub="cells mentioning each" />
          {s.shareOfVoice.length > 1 ? (
            <Bars max={sovMax} format={(v) => String(v ?? 0)} rows={[...s.shareOfVoice].sort((a: any, b: any) => b.cells - a.cells).map((x: any) => ({
              key: x.name, label: x.name, value: x.cells, you: !!x.you, href: x.you ? undefined : href('p', id, 'c', x.name),
            }))} />
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-dashed bg-muted/40 px-3 py-2.5">
              <Mote pose="voice" size={60} className="shrink-0" />
              <div className="min-w-0 flex-1 basis-40">
                <p className="text-sm font-medium">No competitors tracked yet</p>
                <p className="mt-1 text-sm text-muted-foreground">See how often AI mentions your brand compared to the competitors you track.</p>
                <a href={href('p', id, 'settings')} className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-semibold text-primary underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  Add competitors in Settings <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
                </a>
              </div>
            </div>
          )}
        </Card>
      </div>

      {trend.length > 1 && (
        <Card className="mb-3.5">
          <CardHead title="Visibility over time" sub={<span className="inline-flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-full bg-ai" /> model version changed</span>} />
          <LineChart series={[{ name: 'Visibility', bold: true, points: trend.map((t: any) => ({
            x: runLabel(t), y: t.visibility, id: t.id,
            marker: t.version_changes?.length ? t.version_changes.map((c: any) => `${shortModel(c.model)}: ${shortModel(c.from)} → ${shortModel(c.to)}`).join('\n') : undefined,
          })) }]} onPoint={(p) => p.id && (location.hash = href('p', id, 'runs', p.id))} />
        </Card>
      )}

      <div className="mb-2 mt-5 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">Answer matrix</h2>
        <div className="flex flex-wrap gap-3.5 text-xs text-muted-foreground">
          <Legend c="bg-hit-soft border-hit" t="Mentioned (#position)" /><Legend c="bg-comp-soft border-comp" t="Only competitors" />
          <Legend c="bg-miss-soft border-border" t="Not mentioned" /><span>★ cited · ⚠ inaccurate · n/m = samples</span>
          {ignoredCount > 0 && <a href={href('p', id, 'questions')}>{ignoredCount} ignored question{ignoredCount > 1 ? 's' : ''} hidden</a>}
        </div>
      </div>
      <div className="overflow-auto rounded-2xl border bg-card">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className="sticky top-0 bg-muted px-3 py-2 text-left text-xs font-semibold">Question</th>
              {s.models.map((m: any) => (
                <th key={m.id} className="sticky top-0 min-w-[92px] max-w-[120px] bg-muted px-1.5 py-2 text-center text-xs font-semibold leading-tight">
                  <a href={`${href('p', id)}${qs({ ...f, models: m.id })}`} className="no-underline hover:underline" title={`Filter to ${m.id}`}>{m.name}</a>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {questions.map((q: any) => (
              <tr key={q.id} className="border-t border-border/60">
                <td className={cn('min-w-[280px] max-w-[440px] px-3 py-1.5', q.parent_id && 'pl-7 text-muted-foreground')}>
                  <a href={href('p', id, 'q', q.id)} className="no-underline hover:underline">{q.parent_id ? '↳ ' : ''}{q.text}</a>
                </td>
                {s.models.map((m: any) => <Cell key={m.id} c={s.cells[`${q.id}|${m.id}`]} pid={id} />)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const Legend = ({ c, t }: { c: string; t: string }) => <span className="inline-flex items-center gap-1.5"><i className={cn('inline-block size-2.5 rounded-sm border', c)} />{t}</span>;

function Cell({ c, pid }: { c: any; pid: string }) {
  if (!c) return <td className="p-1 text-center text-muted-foreground/50">·</td>;
  const tone = c.mentions ? 'bg-hit-soft text-hit' : c.competitor_names.length ? 'bg-comp-soft text-comp' : 'bg-miss-soft text-miss font-normal';
  const label = c.mentions
    ? `${c.n > 1 ? `${c.mentions}/${c.n} ` : ''}#${c.position ? Math.round(c.position) : '?'}${c.cited ? ' ★' : ''}`
    : c.competitor_names.length ? `${c.competitor_names.length} comp` : '—';
  const tip = [c.mentions ? `Mentioned in ${c.mentions}/${c.n}, avg position ${c.position?.toFixed(1) ?? '?'}` : 'Not mentioned',
    c.competitor_names.length ? `Competitors: ${c.competitor_names.join(', ')}` : '', c.sentiment ? `Sentiment: ${c.sentiment}` : '',
    c.inaccurate ? 'Contains an inaccurate claim' : '', c.resolved_model ? `Model: ${c.resolved_model}` : ''].filter(Boolean).join('\n');
  return (
    <td className="p-1 text-center">
      <a href={href('p', pid, 'a', c.latest_id)} title={tip} className={cn('flex h-[34px] min-w-[72px] items-center justify-center rounded-md text-xs font-semibold tabular-nums no-underline hover:outline-2 hover:outline-black/10', tone)}>
        {label}{c.inaccurate ? ' ⚠' : ''}
      </a>
    </td>
  );
}
