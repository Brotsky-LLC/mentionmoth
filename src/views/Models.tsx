import { Checkbox } from '@coss/ui/components/checkbox';
import { useMemo, useState } from 'react';
import { Infinity as InfinityIcon, RefreshCw, Sparkles, X } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { fmtDay } from '../lib/format';
import { Table, type Col } from '../components/Table';
import { Button, Card, CardHead, Check, ErrorBox, Input, Loading, PageHead, Pill, Select, useAction } from '../components/ui';

const price = (m: any) => `$${(m.prompt_price * 1e6).toFixed(2)} / $${(m.completion_price * 1e6).toFixed(2)}`;

export function Models() {
  const cat = useApi<any>('/catalog');
  const tracked = useApi<any[]>('/models');
  const [sel, setSel] = useState<Map<string, any> | null>(null);
  const [q, setQ] = useState('');
  const [prov, setProv] = useState('');
  const [onlyAliases, setOnlyAliases] = useState(false);
  const { busy, run } = useAction();

  const selected = useMemo(() => sel ?? new Map((tracked.data || []).map((m) => [m.id, m])), [sel, tracked.data]);
  const byId = useMemo(() => Object.fromEntries([...(cat.data?.models || []), ...(cat.data?.latest || [])].map((m: any) => [m.id, m])), [cat.data]);
  const providers = useMemo(() => [...new Set((cat.data?.models || []).map((m: any) => m.provider))].sort() as string[], [cat.data]);
  const rows = useMemo(() => (cat.data?.models || [])
    .filter((m: any) => (!prov || m.provider === prov) && (!q || (m.id + ' ' + m.name).toLowerCase().includes(q.toLowerCase())) && (!onlyAliases || m.alias))
    .sort((a: any, b: any) => Number(b.alias) - Number(a.alias) || b.created - a.created).slice(0, 500), [cat.data, q, prov, onlyAliases]);

  if (cat.error) return <><PageHead title="Models" /><ErrorBox error={`Couldn't load the OpenRouter catalog: ${cat.error}`} /></>;
  if (!cat.data || !tracked.data) return <Loading />;

  const setMap = (fn: (m: Map<string, any>) => void) => { const m = new Map(selected); fn(m); setSel(m); };
  const toggle = (m: any) => setMap((x) => (x.has(m.id) ? x.delete(m.id) : x.set(m.id, { ...m, enabled: 1 })));
  const save = () => run('save', () => api('/models', { method: 'PUT', body: { models: [...selected.values()].map((m) => ({ ...m, ...(byId[m.id] ? { name: byId[m.id].name, prompt_price: byId[m.id].prompt_price, completion_price: byId[m.id].completion_price } : {}) })) } }),
    `Tracking ${selected.size} models`).then(async (ok) => {
      setSel(null); tracked.reload(true);
      // First-time setup (key → models → project): with no projects yet, go straight to creating the first one.
      if (ok && selected.size && !(await api<any[]>('/projects').catch(() => [1])).length) location.hash = '#/new';
    });
  const dirty = sel !== null;

  const columns: Col<any>[] = [
    { key: 'pick', header: '', width: 40, render: (_v, m) => <span onClick={(e) => e.stopPropagation()} className="inline-flex"><Checkbox checked={selected.has(m.id)} onCheckedChange={() => toggle(m)} aria-label={`Track ${m.name}`} /></span> },
    { key: 'name', header: 'Model', sortable: true, render: (v, m) => (
      <div><div className="flex flex-wrap items-center gap-1.5">{v}{m.alias && <Pill tone="ai"><InfinityIcon className="size-3" /> always latest</Pill>}{cat.data.popular.includes(m.id) && <Pill tone="ok">popular</Pill>}</div>
        <div className="font-mono text-xs text-muted-foreground">{m.id}{m.context_length ? ` · ${Math.round(m.context_length / 1000)}K ctx` : ''}</div></div>
    ) },
    { key: 'provider', header: 'Provider', sortable: true },
    { key: 'created', header: 'Released', sortable: true, render: (v) => (v ? fmtDay(new Date(v * 1000).toISOString()) : '') },
    { key: 'prompt_price', header: 'Price in/out per 1M', sortable: true, className: 'text-right tabular-nums', render: (_v, m) => price(m) },
  ];

  return (
    <>
      <PageHead title="Models" sub={<>Pick which assistants to track. The catalog comes live from OpenRouter ({cat.data.models.length} text models). <strong>Always-latest</strong> entries follow each family's newest model automatically.</>}
        actions={<>
          <Button icon={<RefreshCw className="size-4" />} onClick={() => api('/catalog?refresh=1').then(() => cat.reload())}>Refresh</Button>
          <Button variant="ai" icon={<InfinityIcon className="size-4" />} onClick={() => setSel(new Map(cat.data.latest.map((m: any) => [m.id, { ...m, enabled: 1 }])))}>Use always-latest set</Button>
          <Button onClick={() => setMap((x) => cat.data.popular.forEach((id: string) => byId[id] && x.set(id, { ...byId[id], enabled: 1 })))}>Add popular</Button>
          <Button variant="primary" onClick={save} loading={busy === 'save'} disabled={!dirty}>Save</Button>
        </>} />

      {cat.data.new_models.length > 0 && (
        <Card className="mb-4 border-ai/20 bg-ai-soft/50">
          <CardHead title={<span className="inline-flex items-center gap-1.5"><Sparkles className="size-4 text-ai" /> New on OpenRouter since you last looked</span>}
            right={<Button size="sm" onClick={() => api('/catalog/ack', { body: {} }).then(() => cat.reload(true))}>Dismiss</Button>} />
          <div className="flex flex-wrap gap-1.5">{cat.data.new_models.slice(0, 20).map((m: any) => (
            <button key={m.id} onClick={() => toggle(m)} className={`rounded-full border px-2.5 py-0.5 text-xs ${selected.has(m.id) ? 'border-primary bg-primary text-white' : 'border-border bg-card hover:border-ring'}`}>
              {m.flagship ? '★ ' : ''}{m.name}
            </button>
          ))}</div>
        </Card>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[1fr_400px]">
        <div>
          <div className="mb-2.5 flex flex-wrap gap-2">
            <Input className="max-w-[320px]" type="search" placeholder="Search models…" value={q} onChange={(e) => setQ(e.target.value)} />
            <Select value={prov} onChange={(e) => setProv(e.target.value)}><option value="">All providers</option>{providers.map((p) => <option key={p}>{p}</option>)}</Select>
            <Check label="Always-latest only" checked={onlyAliases} onChange={(e) => setOnlyAliases(e.target.checked)} />
          </div>
          <Table label="OpenRouter catalog" rows={rows} columns={columns} onRowClick={toggle} />
        </div>
        <Card className="xl:sticky xl:top-4">
          <CardHead title={<>Tracking <span className="text-muted-foreground">{selected.size}</span></>} sub={dirty ? <Pill tone="warn">unsaved</Pill> : 'price per 1M in/out'} />
          {[...selected.values()].map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-2 border-b border-border py-2 text-sm last:border-0">
              <div className="min-w-0">
                <div className="truncate">{m.name || m.id}</div>
                <div className="truncate font-mono text-xs text-muted-foreground">{m.id}{m.resolves_to ? ` → ${m.resolves_to}` : ''}{!byId[m.id] && !m.id.startsWith('auto:') ? ' · not in catalog' : ''}</div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Select className="h-7 text-xs" value={m.web_mode || 'tool'} title="How this model does web search"
                  onChange={(e) => setMap((x) => x.set(m.id, { ...m, web_mode: e.target.value }))}>
                  <option value="tool">web: tool</option><option value="native">web: native</option><option value="none">web: skip</option>
                </Select>
                <button className="rounded p-1 hover:bg-muted" onClick={() => setMap((x) => x.delete(m.id))} aria-label="Remove"><X className="size-3.5" /></button>
              </div>
            </div>
          ))}
          {!selected.size && <p className="text-muted-foreground">Nothing selected. Try “Use always-latest set”.</p>}
          <p className="mt-3 text-xs text-muted-foreground"><strong>web: tool</strong> adds OpenRouter's web search · <strong>native</strong> for models that search on their own (Perplexity) · <strong>skip</strong> leaves the model out of web runs. The app switches to native automatically if a model rejects the tool.</p>
        </Card>
      </div>
    </>
  );
}
