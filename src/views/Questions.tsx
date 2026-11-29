import { Checkbox } from '@coss/ui/components/checkbox';
import { Switch } from '@coss/ui/components/switch';
import { useMemo, useRef, useState } from 'react';
import { Download, EyeOff, Eye, Pencil, Sparkles, Trash2, Upload, Wand2 } from 'lucide-react';
import { isBranded } from '../lib/markdown';
import { api, useApi } from '../lib/api';
import { href } from '../lib/router';
import { pct } from '../lib/format';
import { Table, type Col } from '../components/Table';
import { Button, Check, Field, Input, LinkButton, Modal, Pill, Textarea, useAction, useToast } from '../components/ui';

type Row = { id: string; q: any; mentioned: number; cells: number; rate: number | null; branded: boolean };

export function Questions({ id, project, onChange }: { id: number; project: any; onChange: () => void }) {
  const { data: s, reload } = useApi<any>(`/projects/${id}/summary?persona=`);
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [tags, setTags] = useState('');
  const [target, setTarget] = useState('');
  const [edit, setEdit] = useState<any>(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { busy, run } = useAction();
  const toast = useToast();
  const refresh = () => { reload(true); onChange(); };

  const rows: Row[] = useMemo(() => (s?.questions || []).map((q: any) => {
    const cs = s.models.map((m: any) => s.cells[`${q.id}|${m.id}`]).filter(Boolean);
    const rate = cs.length ? cs.reduce((a: number, c: any) => a + c.rate, 0) / cs.length : null;
    return { id: String(q.id), q, cells: cs.length, mentioned: cs.filter((c: any) => c.mentions).length, rate, branded: isBranded(q.text, project.brand_terms) };
  }), [s, project.brand_terms]);
  const brandedActive = rows.filter((r) => r.branded && !r.q.ignored);

  const columns: Col<Row>[] = [
    { key: 'active', header: 'On', width: 64, render: (_v, r) => (
      <span onClick={(e) => e.stopPropagation()} className="inline-flex" title="Include in runs">
        <Switch checked={!!r.q.active} aria-label="Include in runs" onCheckedChange={(v) => run('t', () => api(`/questions/${r.q.id}`, { method: 'PUT', body: { active: v } })).then(refresh)} />
      </span>
    ) },
    { key: 'q.text', header: 'Question', sortable: true, sortValue: (r) => r.q.text, render: (_v, r) => (
      <div className={r.q.parent_id ? 'pl-4 text-muted-foreground' : ''}>
        <a href={href('p', id, 'q', r.q.id)} className="no-underline hover:underline" onClick={(e) => e.stopPropagation()}>{r.q.parent_id ? '↳ ' : ''}{r.q.text}</a>
        {(r.q.ignored || r.branded) && <div className="mt-0.5 flex gap-1">{r.q.ignored ? <Pill tone="default" title="Still runs, but excluded from visibility, share of voice and other reports">ignored in reports</Pill> : null}{r.branded && !r.q.ignored ? <Pill tone="warn" title="Names your brand, so every answer will mention you">branded</Pill> : null}</div>}
        {r.q.target_url && <div className="truncate text-xs text-muted-foreground">→ {r.q.target_url}</div>}
      </div>
    ) },
    { key: 'q.tags', header: 'Tags', sortable: true, sortValue: (r) => r.q.tags, render: (_v, r) => <div className="flex flex-wrap gap-1">{r.q.tags.split(',').map((t: string) => t.trim()).filter(Boolean).map((t: string) => <Pill key={t}>{t}</Pill>)}</div> },
    { key: 'rate', header: 'Visibility', sortable: true, sortValue: (r) => (r.q.ignored ? -2 : r.rate ?? -1), className: 'text-right tabular-nums', render: (_v, r) => r.q.ignored ? <span className="text-muted-foreground">ignored</span> : r.cells ? <span>{pct(r.rate)} <span className="text-muted-foreground">({r.mentioned}/{r.cells})</span></span> : <span className="text-muted-foreground">not run</span> },
    { key: 'actions', header: '', width: 190, className: 'text-right', render: (_v, r) => (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <Button size="sm" variant="ghost" title={r.q.ignored ? 'Include in reports' : 'Ignore in reports (still runs)'} icon={r.q.ignored ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          onClick={() => run('ig', () => api(`/questions/${r.q.id}`, { method: 'PUT', body: { ignored: !r.q.ignored } }), r.q.ignored ? 'Included in reports' : 'Ignored in reports').then(refresh)} />
        <Button size="sm" variant="ghost" title="AI: add 3 rephrasings" loading={busy === `v${r.q.id}`} icon={<Wand2 className="size-3.5" />}
          onClick={() => run(`v${r.q.id}`, () => api(`/questions/${r.q.id}/ai/variants`, { body: { count: 3 } }), (x: any) => `Added ${x.added} rephrasings`).then(refresh)}>Vary</Button>
        <Button size="sm" variant="ghost" title="Edit" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(r.q)} />
      </div>
    ) },
  ];

  const add = () => {
    const texts = text.split('\n').map((t) => t.trim()).filter(Boolean);
    if (!texts.length) return;
    run('add', () => api(`/projects/${id}/questions`, { body: { items: texts.map((t) => ({ text: t, tags, target_url: target })) } }), (r: any) => `Added ${r.added}`)
      .then(() => { setText(''); refresh(); });
  };
  const bulk = (action: string, extra: any = {}) => run('bulk', () => api('/questions/bulk', { body: { action, ids: selected.map(Number), ...extra } }), `Updated ${selected.length}`)
    .then(() => { setSelected([]); refresh(); });
  const importCsv = async (file: File) => {
    const csv = await file.text();
    const r = await run('csv', () => api(`/projects/${id}/questions/import`, { body: { csv } }), (x: any) => `Imported ${x.added}${x.skipped ? `, skipped ${x.skipped} duplicates` : ''}`);
    if (r) refresh();
  };

  return (
    <>
      <div className="mb-4 rounded-2xl border bg-card p-4">
        <Field label="Add questions" hint="One per line, phrased the way a customer would ask an AI assistant.">
          <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={'What’s the best tool for …?\nHow do I …?'} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Input className="max-w-[260px]" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags (e.g. discovery, workflow)" />
          <Input className="max-w-[300px]" value={target} onChange={(e) => setTarget(e.target.value)} placeholder={`Target page (e.g. https://${project.target_domain || 'yoursite.com'}/…)`} />
          <Button variant="primary" onClick={add} loading={busy === 'add'}>Add</Button>
          <div className="ml-auto flex gap-2">
            <Button variant="ai" icon={<Sparkles className="size-4" />} onClick={() => setSuggestOpen(true)}>Suggest questions</Button>
            <Button icon={<Upload className="size-4" />} onClick={() => fileRef.current?.click()} loading={busy === 'csv'}>Import CSV</Button>
            <LinkButton href={`/api/projects/${id}/questions.csv`}><Download className="size-4" /> Export</LinkButton>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = ''; }} />
          </div>
        </div>
      </div>

      {brandedActive.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning/8 px-3 py-2 text-sm text-warning-foreground">
          <span>{brandedActive.length} question{brandedActive.length > 1 ? 's name' : ' names'} {project.name} directly, so every answer mentions you and visibility is inflated.</span>
          <Button size="sm" onClick={() => run('bulk', () => api('/questions/bulk', { body: { action: 'ignore', ids: brandedActive.map((r) => r.q.id) } }), `Ignoring ${brandedActive.length} branded question${brandedActive.length > 1 ? 's' : ''} in reports`).then(refresh)}>Ignore branded questions</Button>
        </div>
      )}
      {selected.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-accent px-3 py-2 text-sm">
          <strong>{selected.length} selected</strong>
          <Button size="sm" onClick={() => bulk('activate')}>Turn on</Button>
          <Button size="sm" onClick={() => bulk('deactivate')}>Turn off</Button>
          <Button size="sm" onClick={() => bulk('ignore')}>Ignore in reports</Button>
          <Button size="sm" onClick={() => bulk('unignore')}>Include in reports</Button>
          <Button size="sm" onClick={() => { const tag = prompt('Add tag(s), comma-separated'); if (tag) bulk('tag', { tag }); }}>Add tag</Button>
          <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => confirm(`Delete ${selected.length} questions and their answers?`) && bulk('delete')}>Delete</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
        </div>
      )}
      <Table<Row> label="Questions" rows={rows} columns={columns} selectable selected={selected} onSelectedChange={setSelected}
        rowClassName={(r) => (r.q.active && !r.q.ignored ? '' : 'opacity-55')} onRowClick={(r) => (location.hash = href('p', id, 'q', r.q.id))}
        empty={<div className="py-8 text-center text-muted-foreground">No questions yet — add some above or let AI suggest a set.</div>} />

      <EditModal q={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); refresh(); }} toast={toast} />
      <SuggestModal id={id} open={suggestOpen} onClose={() => setSuggestOpen(false)} onAdded={() => { setSuggestOpen(false); refresh(); }} />
    </>
  );
}

function EditModal({ q, onClose, onSaved, toast }: any) {
  const [v, setV] = useState<any>(null);
  if (q && (!v || v.id !== q.id)) setV({ ...q });
  if (!q) return null;
  const save = async () => {
    try { await api(`/questions/${q.id}`, { method: 'PUT', body: { text: v.text, tags: v.tags, target_url: v.target_url, ignored: !!v.ignored } }); onSaved(); }
    catch (e: any) { toast({ title: e.message, variant: 'destructive' }); }
  };
  const del = async () => { if (confirm('Delete this question and all its stored answers?')) { await api(`/questions/${q.id}`, { method: 'DELETE' }); onSaved(); } };
  return (
    <Modal open onClose={onClose} title="Edit question" footer={<><Button variant="danger" onClick={del} className="mr-auto">Delete</Button><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
      {v && <>
        <Field label="Question"><Textarea rows={3} value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })} /></Field>
        <Field label="Tags"><Input value={v.tags} onChange={(e) => setV({ ...v, tags: e.target.value })} /></Field>
        <Field label="Target page" hint="the page you want AI to cite for this question"><Input value={v.target_url || ''} onChange={(e) => setV({ ...v, target_url: e.target.value })} placeholder="https://…" /></Field>
        <Check className="mb-3" label={<>Ignore in reports <span className="text-muted-foreground">— keeps running (and fact-checking), but excluded from visibility, share of voice and other metrics</span></>} checked={!!v.ignored} onChange={(e) => setV({ ...v, ignored: e.target.checked })} />
        <p className="text-xs text-muted-foreground">Editing keeps previous answers. For a materially different question, add a new one instead.</p>
      </>}
    </Modal>
  );
}

// #26 AI question generator
function SuggestModal({ id, open, onClose, onAdded }: { id: number; open: boolean; onClose: () => void; onAdded: () => void }) {
  const [focus, setFocus] = useState('');
  const [count, setCount] = useState(15);
  const [items, setItems] = useState<any[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const { busy, run } = useAction();
  const generate = async () => {
    const r: any = await run('gen', () => api(`/projects/${id}/ai/suggest-questions`, { body: { count, focus } }));
    if (r) { setItems(r.questions); setPicked(new Set(r.questions.map((_: any, i: number) => i))); }
  };
  const add = () => run('add', () => api(`/projects/${id}/questions`, { body: { items: items!.filter((_, i) => picked.has(i)) } }), (r: any) => `Added ${r.added} questions`).then((r) => r && onAdded());
  return (
    <Modal open={open} onClose={onClose} wide title="Suggest questions with AI"
      footer={items ? <><Button onClick={() => setItems(null)}>Back</Button><Button variant="primary" onClick={add} loading={busy === 'add'} disabled={!picked.size}>Add {picked.size} questions</Button></> :
        <><Button onClick={onClose}>Cancel</Button><Button variant="ai" onClick={generate} loading={busy === 'gen'} icon={<Sparkles className="size-4" />}>Generate</Button></>}>
      {!items ? (
        <>
          <p className="mb-3 text-muted-foreground">Uses the project description, competitors and fact sheet, and skips questions you already track.</p>
          <Field label="Focus" hint="optional"><Input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="e.g. comparisons with Graphite, CI cost questions, open-source maintainers" /></Field>
          <Field label="How many"><Input type="number" min={5} max={30} value={count} onChange={(e) => setCount(Number(e.target.value))} className="w-24" /></Field>
        </>
      ) : (
        <div className="flex flex-col divide-y divide-border">
          {items.map((q, i) => (
            <label key={i} className="flex cursor-pointer gap-3 py-2">
              <Checkbox className="mt-0.5" checked={picked.has(i)} onCheckedChange={() => setPicked((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; })} />
              <div><div>{q.text}</div><div className="mt-0.5 flex flex-wrap gap-1.5 text-xs text-muted-foreground">{q.tags && <Pill>{q.tags}</Pill>}{q.why}</div></div>
            </label>
          ))}
        </div>
      )}
    </Modal>
  );
}

export { Check };
