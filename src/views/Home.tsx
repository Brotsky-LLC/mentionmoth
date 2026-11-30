import { Archive, CalendarClock, ListTodo, Plus } from 'lucide-react';
import { useApi } from '../lib/api';
import { href } from '../lib/router';
import { ago, pct } from '../lib/format';
import { Sparkline } from '../components/charts';
import { Button, Card, Empty, Loading, PageHead, Pill } from '../components/ui';
import { ProjectIcon } from '../components/ProjectIcon';
import { Mote } from '../components/mote/Mote';

// Multi-project home (#49)
export function Home({ onNew }: { onNew: () => void }) {
  const { data, loading } = useApi<{ projects: any[] }>('/home');
  if (loading && !data) return <Loading />;
  const all = data?.projects || [];
  const projects = all.filter((p) => !p.archived_at);
  const archived = all.filter((p) => p.archived_at);
  if (!all.length) return <Empty media={<Mote pose="hello" size={120} motion={['wave', 'blink']} />} title="Track what AI says about your projects" action={<Button variant="primary" onClick={onNew} icon={<Plus className="size-4" />}>Create your first project</Button>}>Create a project, add the questions your customers ask AI assistants, pick the models to watch, and run.</Empty>;
  return (
    <>
      <PageHead title="All projects" sub="Headline numbers from the latest answer to each question × model." actions={<Button onClick={onNew} icon={<Plus className="size-4" />}>New project</Button>} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-3.5">
        {projects.map((p) => (
          <a key={p.id} href={href('p', p.id)} className="block rounded-2xl border bg-card p-4 no-underline hover:border-ring">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <ProjectIcon project={p} />
                <div className="min-w-0"><div className="truncate text-base font-semibold">{p.name}</div><div className="truncate text-xs text-muted-foreground">{p.description || `${p.questions} questions`}</div></div>
              </div>
              <Sparkline values={p.trend.map((t: any) => t.visibility)} />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Stat label="Visibility" value={pct(p.kpis.visibility)} />
              <Stat label="Recommended" value={pct(p.kpis.recommended_rate)} />
              <Stat label="Avg position" value={p.kpis.avg_position ? `#${p.kpis.avg_position.toFixed(1)}` : '—'} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              {p.last_run ? <Pill tone={p.last_run.status === 'running' ? 'info' : 'default'}>Last run {ago(p.last_run.created_at)}</Pill> : <Pill>Never run</Pill>}
              {p.schedule?.freq && p.schedule.freq !== 'off' && <Pill tone="ok"><CalendarClock className="size-3" /> {p.schedule.freq}</Pill>}
              {p.open_actions > 0 && <Pill tone="warn"><ListTodo className="size-3" /> {p.open_actions} actions</Pill>}
              {p.kpis.inaccurate_cells > 0 && <Pill tone="err">{p.kpis.inaccurate_cells} inaccurate</Pill>}
            </div>
          </a>
        ))}
      </div>
      {!projects.length && <p className="text-muted-foreground text-sm">Every project is archived.</p>}
      {archived.length > 0 && (
        <section className="mt-8" aria-labelledby="archived-heading">
          <h2 id="archived-heading" className="mb-2 font-semibold text-muted-foreground text-sm">Archived</h2>
          <div className="flex flex-wrap gap-2">
            {archived.map((p) => (
              <a key={p.id} href={href('p', p.id, 'settings')} className="inline-flex items-center gap-1.5 rounded-xl border bg-card px-3 py-2 text-sm no-underline hover:border-ring">
                <Archive className="size-3.5 text-muted-foreground" />{p.name}
              </a>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
const Stat = ({ label, value }: { label: string; value: string }) => (
  <div><div className="text-xs text-muted-foreground">{label}</div><div className="text-xl font-semibold tabular-nums">{value}</div></div>
);
