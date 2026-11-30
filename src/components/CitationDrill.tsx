import { runReference } from '../../lib/runLabels';
import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { useApi } from '../lib/api';
import { href } from '../lib/router';
import { favicon, fmtDate, shortModel } from '../lib/format';
import { Markdown } from './Markdown';
import { Button, Loading, Pill } from './ui';

type Item = { url: string; title: string; response_id: string; question_id: string; question: string; model_id: string; model: string; resolved_model?: string | null; you: boolean; at: string };

/**
 * Drill-down for a cited domain or page: every exact URL that was cited, which answer cited it,
 * and the model's full response inline.
 */
export function CitationDrill({ pid, items, project, groupByUrl = true }: { pid: string; items: Item[]; project: any; groupByUrl?: boolean }) {
  const groups = useMemo(() => {
    const m = new Map<string, { url: string; title: string; items: Item[] }>();
    for (const it of items) {
      const key = groupByUrl ? it.url : '_';
      const g = m.get(key) || { url: it.url, title: it.title, items: [] };
      if (!g.title && it.title) g.title = it.title;
      g.items.push(it);
      m.set(key, g);
    }
    return [...m.values()].sort((a, b) => b.items.length - a.items.length);
  }, [items, groupByUrl]);

  return (
    <div className="flex flex-col gap-3 bg-muted/30 px-5 py-4">
      {groupByUrl && <div className="text-muted-foreground text-xs">{groups.length} distinct URL{groups.length === 1 ? '' : 's'} · {items.length} citation{items.length === 1 ? '' : 's'}</div>}
      {groups.map((g) => (
        <div key={g.url} className="rounded-xl border bg-card">
          {groupByUrl && (
            <div className="flex items-start gap-2.5 border-b px-4 py-3">
              <img src={favicon(g.url)} alt="" className="mt-0.5 size-4 shrink-0 rounded-sm" loading="lazy" />
              <div className="min-w-0 flex-1">
                {g.title && <div className="font-medium">{g.title}</div>}
                <a href={g.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all font-mono text-xs text-primary underline decoration-primary/30 underline-offset-2">
                  {g.url}<ExternalLink className="size-3 shrink-0" />
                </a>
              </div>
              <Pill>{g.items.length} answer{g.items.length === 1 ? '' : 's'}</Pill>
            </div>
          )}
          <ul className="divide-y">
            {g.items.map((it, i) => <AnswerRow key={`${it.response_id}-${i}`} pid={pid} it={it} project={project} />)}
          </ul>
        </div>
      ))}
    </div>
  );
}

function AnswerRow({ pid, it, project }: { pid: string; it: Item; project: any }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-start gap-2 px-4 py-2.5 text-left hover:bg-accent/40">
        {open ? <ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
        <div className="min-w-0 flex-1">
          <div className="text-sm">{it.question}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
            <span title={it.resolved_model || it.model_id}>{it.model}</span>
            <span>·</span><span>{fmtDate(it.at)}</span>
            {it.you ? <Pill tone="ok">mentions you</Pill> : <Pill tone="warn">doesn't mention you</Pill>}
          </div>
        </div>
        <span className="shrink-0 text-muted-foreground text-xs">{open ? 'Hide response' : 'Show response'}</span>
      </button>
      {open && <ResponsePanel pid={pid} it={it} project={project} />}
    </li>
  );
}

function ResponsePanel({ pid, it, project }: { pid: string; it: Item; project: any }) {
  const { data: r, error } = useApi<any>(`/responses/${it.response_id}`);
  if (error) return <div className="px-10 pb-3 text-destructive text-sm">{error}</div>;
  if (!r) return <div className="px-10"><Loading label="Loading response…" /></div>;
  return (
    <div className="mx-4 mb-3 ms-10 rounded-lg border bg-background p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-mono text-muted-foreground">{r.model_id}{r.resolved_model && r.resolved_model !== r.model_id ? ` → ${shortModel(r.resolved_model)}` : ''} · {runReference(r.run_number, 'run')}</span>
        <Button size="sm" variant="ghost" onClick={() => (location.hash = href('p', pid, 'a', r.id))}>Open answer page →</Button>
      </div>
      <Markdown md={r.content || '(empty response)'} brand={project.brand_terms} competitors={project.competitor_terms.flatMap((c: any) => c.terms)} className="max-h-[480px] overflow-auto" />
      {r.citations?.length > 0 && (
        <div className="mt-3 border-t pt-2.5">
          <div className="mb-1 text-muted-foreground text-xs">All sources this answer cited</div>
          <ol className="list-decimal ps-5 text-xs">
            {r.citations.map((c: any) => (
              <li key={c.url} className={c.url === it.url ? 'font-semibold' : ''}>
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="break-all">{c.url}</a>{c.url === it.url && ' ← this citation'}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
