import { useEffect, useState } from 'react';
import { ArrowRight, MessageSquare, Plus, Sparkles, Trash2 } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { href } from '../lib/router';
import { ago, fmtDate } from '../lib/format';
import { cn } from '../lib/cn';
import { Markdown } from '../components/Markdown';
import { Button, Card, CardHead, Crumbs, Empty, ErrorBox, Field, Input, Loading, Pill, Select, Textarea, useAction } from '../components/ui';

export const STATUSES = [
  { value: 'open', label: 'Open', tone: 'default' },
  { value: 'in_progress', label: 'In progress', tone: 'info' },
  { value: 'blocked', label: 'Blocked', tone: 'err' },
  { value: 'done', label: 'Done', tone: 'ok' },
  { value: 'dismissed', label: "Won't do", tone: 'default' },
] as const;
const statusOf = (v: string) => STATUSES.find((s) => s.value === v) || STATUSES[0];
const isClosed = (v: string) => v === 'done' || v === 'dismissed';
const impactTone = (i: string) => (i === 'high' ? 'err' : i === 'medium' ? 'warn' : 'default') as any;

export function StatusSelect({ value, onChange, size }: { value: string; onChange: (v: string) => void; size?: 'sm' | 'default' }) {
  return (
    <Select value={value} size={size} onChange={(e) => onChange(e.target.value)} aria-label="Status" className="min-w-36">
      {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
    </Select>
  );
}

// Prioritized action list (#34) — click an item to open it, change status inline.
export function Actions({ id, actionId }: { id: string; actionId?: string }) {
  if (actionId) return <ActionDetail id={id} actionId={actionId} />;
  return <ActionList id={id} />;
}

function ActionList({ id }: { id: string }) {
  const { data, loading, reload } = useApi<any[]>(`/projects/${id}/actions`);
  const { busy, run } = useAction();
  const [title, setTitle] = useState('');
  const [impact, setImpact] = useState('medium');
  const [filter, setFilter] = useState<string>('active');
  if (!data) return loading ? <Loading /> : null;
  const setStatus = (a: any, status: string) => run(`s${a.id}`, () => api(`/actions/${a.id}`, { method: 'PUT', body: { status } }), `Marked “${statusOf(status).label}”`).then(() => reload(true));
  const rows = data.filter((a) => (filter === 'active' ? !isClosed(a.status) : filter === 'all' ? true : a.status === filter));
  const counts = Object.fromEntries(STATUSES.map((s) => [s.value, data.filter((a) => a.status === s.value).length]));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ai" icon={<Sparkles className="size-4" />} loading={busy === 'gen'} onClick={() => run('gen', () => api(`/projects/${id}/ai/actions`, { body: {} }), (r: any) => `${r.added} actions generated`).then(() => reload(true))}>
          {data.length ? 'Regenerate plan' : 'Generate action plan'}
        </Button>
        <span className="text-muted-foreground text-xs">Regenerating replaces only untouched AI suggestions — anything you've started, closed, written notes on or added yourself is kept.</span>
      </div>
      <Card className="mb-4">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (title.trim()) run('add', () => api(`/projects/${id}/actions`, { body: { title, impact } }), 'Action added').then(() => { setTitle(''); reload(true); }); }}>
          <Input className="max-w-[460px] flex-1" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add your own action…" aria-label="New action title" />
          <Select value={impact} onChange={(e) => setImpact(e.target.value)} aria-label="Impact"><option value="high">High impact</option><option value="medium">Medium impact</option><option value="low">Low impact</option></Select>
          <Button type="submit" icon={<Plus className="size-4" />} loading={busy === 'add'}>Add</Button>
        </form>
      </Card>

      {!data.length ? <Empty title="No actions yet" mote="checklist">Generate a prioritized plan from your tracking data, or add your own.</Empty> : (
        <>
          <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter actions">
            {[{ value: 'active', label: 'Active', n: data.filter((a) => !isClosed(a.status)).length }, ...STATUSES.map((s) => ({ value: s.value, label: s.label, n: counts[s.value] })), { value: 'all', label: 'All', n: data.length }]
              .map((f) => (
                <button key={f.value} role="tab" aria-selected={filter === f.value} onClick={() => setFilter(f.value)}
                  className={cn('rounded-full border px-3 py-1 text-xs transition-colors', filter === f.value ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent')}>
                  {f.label} <span className="opacity-60">{f.n}</span>
                </button>
              ))}
          </div>
          <Card className="p-0">
            <ul aria-label="Actions">
              {rows.map((a) => (
                <li key={a.id} data-testid="action-row" className="flex items-start gap-3 border-b px-4 py-3 last:border-0 hover:bg-accent/30">
                  <a href={href('p', id, 'actions', a.id)} className="min-w-0 flex-1 no-underline">
                    <div className={cn('flex flex-wrap items-center gap-1.5 font-medium', isClosed(a.status) && 'text-muted-foreground line-through')}>
                      {a.title}
                      <Pill tone={impactTone(a.impact)}>{a.impact}</Pill>{a.kind && <Pill>{a.kind}</Pill>}
                      {a.note_count > 0 && <Pill title="Notes"><MessageSquare className="size-3" />{a.note_count}</Pill>}
                    </div>
                    {a.detail && <div className="mt-0.5 line-clamp-2 text-muted-foreground text-sm">{a.detail}</div>}
                  </a>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusSelect size="sm" value={a.status} onChange={(v) => setStatus(a, v)} />
                    <a href={href('p', id, 'actions', a.id)} aria-label={`Open ${a.title}`} className="rounded p-1 text-muted-foreground hover:bg-muted"><ArrowRight className="size-4" /></a>
                  </div>
                </li>
              ))}
              {!rows.length && <li className="px-4 py-8 text-center text-muted-foreground">Nothing with this status.</li>}
            </ul>
          </Card>
        </>
      )}
    </>
  );
}

function ActionDetail({ id, actionId }: { id: string; actionId: string }) {
  const { data: a, error, reload, setData } = useApi<any>(`/actions/${actionId}`);
  const questions = useApi<any[]>(`/projects/${id}/questions`);
  const [v, setV] = useState<any>(null);
  const [note, setNote] = useState('');
  const { busy, run } = useAction();
  useEffect(() => { if (a) setV({ title: a.title, detail: a.detail || '', impact: a.impact, kind: a.kind || '', question_id: a.question_id ? String(a.question_id) : '' }); }, [a?.id, a?.updated_at]);
  if (error) return <ErrorBox error={error} />;
  if (!a || !v) return <Loading />;
  const dirty = v.title !== a.title || v.detail !== (a.detail || '') || v.impact !== a.impact || v.kind !== (a.kind || '') || v.question_id !== (a.question_id ? String(a.question_id) : '');
  const patch = (body: any, msg: string) => run('p', () => api(`/actions/${a.id}`, { method: 'PUT', body }), msg).then((r) => { if (r) setData(r); });

  return (
    <>
      <Crumbs items={[{ label: 'Actions', href: href('p', id, 'actions') }, { label: `Action #${a.id}` }]} />
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <h1 className={cn('font-heading font-semibold text-2xl tracking-tight', isClosed(a.status) && 'text-muted-foreground line-through')}>{a.title}</h1>
        <div className="flex items-center gap-2">
          <StatusSelect value={a.status} onChange={(s) => patch({ status: s }, `Marked “${statusOf(s).label}”`)} />
          <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={async () => { if (confirm('Delete this action and its notes?')) { await api(`/actions/${a.id}`, { method: 'DELETE' }); location.hash = href('p', id, 'actions'); } }}>Delete</Button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHead title="Notes" sub={`${a.notes.filter((n: any) => n.kind === 'note').length} notes`} />
          <ol className="mb-4 flex flex-col gap-3" aria-label="Notes">
            {a.notes.map((n: any) => n.kind === 'status' ? (
              <li key={n.id} data-testid="action-status-log" className="text-muted-foreground text-xs">• {n.body} · {fmtDate(n.created_at)}</li>
            ) : (
              <li key={n.id} data-testid="action-note" className="group rounded-lg border bg-background p-3">
                <div className="mb-1 flex items-center justify-between text-muted-foreground text-xs">
                  <span title={fmtDate(n.created_at)}>{ago(n.created_at)}</span>
                  <button className="opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus:opacity-100" aria-label="Delete note"
                    onClick={() => run('dn', () => api(`/action-notes/${n.id}`, { method: 'DELETE' })).then(() => reload(true))}><Trash2 className="size-3.5" /></button>
                </div>
                <Markdown md={n.body} />
              </li>
            ))}
            {!a.notes.length && <li className="text-muted-foreground text-sm">No notes yet — log progress, decisions, links or blockers here.</li>}
          </ol>
          <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) run('n', () => api(`/actions/${a.id}/notes`, { body: { body: note } }), 'Note added').then((r) => { if (r) { setNote(''); reload(true); } }); }}>
            <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (Markdown supported)… ⌘/Ctrl+Enter to save" aria-label="New note"
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.currentTarget.form as HTMLFormElement).requestSubmit(); }} />
            <div className="mt-2 flex justify-end"><Button type="submit" variant="primary" loading={busy === 'n'} disabled={!note.trim()}>Add note</Button></div>
          </form>
        </Card>

        <Card>
          <CardHead title="Details" sub={a.updated_at ? `updated ${ago(a.updated_at)}` : ''} />
          <Field label="Title"><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} aria-label="Title" /></Field>
          <Field label="Description"><Textarea rows={5} value={v.detail} onChange={(e) => setV({ ...v, detail: e.target.value })} aria-label="Description" /></Field>
          <div className="flex gap-3">
            <Field label="Impact" className="flex-1"><Select value={v.impact} onChange={(e) => setV({ ...v, impact: e.target.value })} aria-label="Impact"><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></Field>
            <Field label="Type" className="flex-1"><Input value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })} placeholder="content, outreach…" aria-label="Type" /></Field>
          </div>
          <Field label="Linked question">
            <Select value={v.question_id} onChange={(e) => setV({ ...v, question_id: e.target.value })} aria-label="Linked question">
              <option value="">None</option>
              {(questions.data || []).map((q) => <option key={q.id} value={String(q.id)}>{q.text.length > 70 ? q.text.slice(0, 70) + '…' : q.text}</option>)}
            </Select>
          </Field>
          {a.question && <a href={href('p', id, 'q', a.question.id)} className="-mt-2 mb-4 block text-sm">Open question #{a.question.id} →</a>}
          <div className="flex items-center gap-2">
            <Button variant="primary" disabled={!dirty} loading={busy === 'p'} onClick={() => patch({ ...v, question_id: v.question_id ? String(v.question_id) : null }, 'Saved')}>Save changes</Button>
            {dirty && <Button variant="ghost" onClick={() => setV({ title: a.title, detail: a.detail || '', impact: a.impact, kind: a.kind || '', question_id: a.question_id ? String(a.question_id) : '' })}>Discard</Button>}
          </div>
          <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t pt-3 text-muted-foreground text-xs">
            <dt>Created</dt><dd>{fmtDate(a.created_at)}</dd>
            {a.closed_at && <><dt>Closed</dt><dd>{fmtDate(a.closed_at)}</dd></>}
          </dl>
        </Card>
      </div>
    </>
  );
}
