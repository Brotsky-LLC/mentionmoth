import { Checkbox } from '@coss/ui/components/checkbox';
import { useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { href } from '../lib/router';
import { cn } from '../lib/cn';
import { Button, Card, CardHead, Empty, Input, Loading, Pill, Select, useAction } from '../components/ui';

// Prioritized action list (#34)
export function Actions({ id }: { id: number }) {
  const { data, loading, reload } = useApi<any[]>(`/projects/${id}/actions`);
  const { busy, run } = useAction();
  const [title, setTitle] = useState('');
  const [impact, setImpact] = useState('medium');
  if (!data) return loading ? <Loading /> : null;
  const open = data.filter((a) => a.status === 'open');
  const done = data.filter((a) => a.status === 'done');
  const set = (a: any, status: string) => api(`/actions/${a.id}`, { method: 'PUT', body: { status } }).then(() => reload(true));
  const Item = ({ a }: { a: any }) => (
    <li className="flex items-start gap-3 border-b border-border py-3 last:border-0">
      <Checkbox className="mt-0.5" checked={a.status === 'done'} onCheckedChange={(v) => set(a, v ? 'done' : 'open')} aria-label="Done" />
      <div className={cn('min-w-0 flex-1', a.status === 'done' && 'text-muted-foreground line-through')}>
        <div className="flex flex-wrap items-center gap-1.5 font-medium">{a.title}
          <Pill tone={a.impact === 'high' ? 'err' : a.impact === 'medium' ? 'warn' : 'default'}>{a.impact}</Pill>{a.kind && <Pill>{a.kind}</Pill>}
          {a.question_id && <a href={href('p', id, 'q', a.question_id)} className="text-xs font-normal">question #{a.question_id}</a>}</div>
        {a.detail && <div className="mt-0.5 text-sm text-muted-foreground">{a.detail}</div>}
      </div>
      <button className="rounded p-1 text-muted-foreground hover:bg-muted" title="Delete" onClick={() => api(`/actions/${a.id}`, { method: 'DELETE' }).then(() => reload(true))}><Trash2 className="size-3.5" /></button>
    </li>
  );
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ai" icon={<Sparkles className="size-4" />} loading={busy === 'gen'} onClick={() => run('gen', () => api(`/projects/${id}/ai/actions`, { body: {} }), (r: any) => `${r.added} actions generated`).then(() => reload(true))}>
          {open.length ? 'Regenerate plan' : 'Generate action plan'}
        </Button>
        <span className="text-xs text-muted-foreground">Built from gaps, cited sources, inaccuracies and weak models. Regenerating replaces open AI items; done items stay.</span>
      </div>
      <Card className="mb-4">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (title.trim()) run('add', () => api(`/projects/${id}/actions`, { body: { title, impact } })).then(() => { setTitle(''); reload(true); }); }}>
          <Input className="max-w-[460px] flex-1" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add your own action…" />
          <Select value={impact} onChange={(e) => setImpact(e.target.value)}><option value="high">high</option><option value="medium">medium</option><option value="low">low</option></Select>
          <Button type="submit" icon={<Plus className="size-4" />}>Add</Button>
        </form>
      </Card>
      {!data.length ? <Empty title="No actions yet">Generate a prioritized plan from your tracking data, or add your own.</Empty> : (
        <>
          <Card className="mb-4"><CardHead title="To do" sub={String(open.length)} /><ul>{open.map((a) => <Item key={a.id} a={a} />)}</ul></Card>
          {done.length > 0 && <Card><CardHead title="Done" sub={String(done.length)} /><ul>{done.map((a) => <Item key={a.id} a={a} />)}</ul></Card>}
        </>
      )}
    </>
  );
}
