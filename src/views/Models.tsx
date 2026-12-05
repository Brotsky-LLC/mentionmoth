import { useApp } from '../lib/app';
import { Checkbox } from '@coss/ui/components/checkbox';
import { useMemo, useState } from 'react';
import { Infinity as InfinityIcon, GitCompare, Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { fmtDay, money } from '../lib/format';
import { perAnswer, runCost, type Usage } from '../lib/estimates';
import { canCompareWebTool } from '../../lib/searchComparison';
import { ModelWebComparison } from '../components/ModelWebComparison';
import { Table, type Col } from '../components/Table';
import { Button, Card, CardHead, Check, ErrorBox, Input, Loading, PageHead, Pill, Select, useAction } from '../components/ui';

const price = (m: any) => `$${(m.prompt_price * 1e6).toFixed(2)} / $${(m.completion_price * 1e6).toFixed(2)}`;

export function Models() {
  const { canViewProviderCosts } = useApp();
  const cat = useApi<any>('/catalog');
  const tracked = useApi<any[]>('/models');
  const [sel, setSel] = useState<Map<string, any> | null>(null);
  const [q, setQ] = useState('');
  const [companies, setCompanies] = useState<string[]>([]); // empty = every company
  const usage = useApi<Usage & { active_questions: number }>('/models/usage');
  const [onlyAliases, setOnlyAliases] = useState(false);
  const [comparison, setComparison] = useState<{ id: string; name?: string } | null>(null);
  const { busy, run } = useAction();

  const selected = useMemo(() => sel ?? new Map((tracked.data || []).map((m) => [m.id, m])), [sel, tracked.data]);
  const byId = useMemo(() => Object.fromEntries([...(cat.data?.models || []), ...(cat.data?.latest || [])].map((m: any) => [m.id, m])), [cat.data]);
  const rows = useMemo(() => (cat.data?.models || [])
    .filter((m: any) => (!companies.length || companies.includes(m.provider)) && (!q || (m.id + ' ' + m.name).toLowerCase().includes(q.toLowerCase())) && (!onlyAliases || m.alias))
    .sort((a: any, b: any) => Number(b.alias) - Number(a.alias) || b.created - a.created).slice(0, 500), [cat.data, q, companies, onlyAliases]);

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
    ...(canViewProviderCosts ? ([{ key: 'prompt_price', header: 'Price in/out per 1M', sortable: true, className: 'text-right tabular-nums', render: (_v, m) => price(m) },
    { key: 'completion_price', header: 'Est. per answer', sortable: true, className: 'text-right tabular-nums', render: (_v, m) => {
      const a = perAnswer(m, usage.data ?? undefined);
      return <span title={`~${a.prompt_tokens} tokens in + ~${a.completion_tokens} out${a.source === 'history' ? `, from ${a.answers} of your answers` : a.source === 'average' ? ', from your average answer' : ', typical answer'}`}>{money(a.cost)}</span>;
    } }] as Col<any>[]) : []),
  ];
  const addSet = (ids: string[]) => setMap((x) => ids.forEach((id) => byId[id] && x.set(id, { ...byId[id], enabled: 1 })));
  const questionsN = usage.data?.active_questions || 0;
  const trackedCost = runCost([...selected.values()], Math.max(1, questionsN), usage.data ?? undefined);

  return (
    <>
      <PageHead title="Models" sub={<>Pick which assistants to track. The catalog comes live from OpenRouter ({cat.data.models.length} text models). <strong>Always-latest</strong> entries follow each family's newest model automatically.</>}
        actions={<>
          <Button icon={<RefreshCw className="size-4" />} onClick={() => api('/catalog?refresh=1').then(() => cat.reload())}>Refresh</Button>
          <Button variant="ai" icon={<InfinityIcon className="size-4" />} onClick={() => setSel(new Map(cat.data.latest.map((m: any) => [m.id, { ...m, enabled: 1 }])))}>Use always-latest set</Button>
        </>} />

      {/* Save stays pinned under the app header while you scroll the long catalog. */}
      <div className="sticky top-12 z-[5] mb-4 bg-background pt-2">
      <div data-testid="models-save-bar" className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2.5 shadow-sm">
        <p className="min-w-0 truncate text-sm">
          <span className="font-medium">Tracking {selected.size} {selected.size === 1 ? 'model' : 'models'}</span>
          <span className="text-muted-foreground"> · {dirty ? 'Unsaved changes' : 'All changes saved'}</span>
        </p>
        <Button variant="primary" onClick={save} loading={busy === 'save'} disabled={!dirty}>Save</Button>
      </div>
      </div>

      <Card className="mb-4" data-testid="quick-sets">
        <CardHead title="Quick add" sub="Curated from the live catalog: one model per major AI company." />
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {(cat.data.sets || []).map((set: any) => {
            const ms = set.ids.map((id: string) => byId[id]).filter(Boolean);
            const c = runCost(ms, Math.max(1, questionsN), usage.data ?? undefined);
            const added = ms.length > 0 && ms.every((m: any) => selected.has(m.id));
            return (
              <button key={set.key} type="button" disabled={!ms.length} onClick={() => addSet(set.ids)} data-testid={`set-${set.key}`}
                className="flex flex-col items-start gap-1 rounded-xl border border-border bg-card p-3 text-left text-sm transition-colors hover:border-ring disabled:opacity-50">
                <span className="flex w-full items-center justify-between gap-2 font-medium">
                  <span className="inline-flex items-center gap-1"><Plus className="size-3.5" />Add {set.label.toLowerCase()}</span>
                  {added ? <Pill tone="ok">added</Pill> : <span className="text-muted-foreground text-xs">{ms.length} {ms.length === 1 ? "model" : "models"}</span>}
                </span>
                <span className="text-muted-foreground text-xs">{set.blurb}</span>
                {canViewProviderCosts && <span className="mt-auto pt-1 text-xs tabular-nums">
                  {set.key === 'free' ? 'Free' : <>{money(c.per_answer)} per question{questionsN ? <> · {money(c.total)} per full run</> : null}</>}
                </span>}
                <span className="line-clamp-2 text-muted-foreground text-xs" title={ms.map((m: any) => m.name).join(', ')}>{ms.map((m: any) => m.name.replace(/^[^:]+:\s*/, '')).join(', ') || 'None in the catalog right now'}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {cat.data.new_models.length > 0 && (
        <Card className="mb-4 border-ai/20 bg-ai-soft/50">
          <CardHead title={<span className="inline-flex items-center gap-1.5"><Sparkles className="size-4 text-ai" /> New on OpenRouter since you last looked</span>}
            right={<Button size="sm" onClick={() => api('/catalog/ack', { body: {} }).then(() => cat.reload(true))}>Dismiss</Button>} />
          <div className="flex flex-wrap gap-1.5">{cat.data.new_models.slice(0, 20).map((m: any) => (
            <button key={m.id} onClick={() => toggle(m)} className={`rounded-full border px-2.5 py-0.5 text-xs ${selected.has(m.id) ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-ring'}`}>
              {m.flagship ? '★ ' : ''}{m.name}
            </button>
          ))}</div>
        </Card>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[1fr_400px]">
        <div>
          <div className="mb-2.5 flex flex-wrap gap-2">
            <Input className="max-w-[320px]" type="search" placeholder="Search models…" value={q} onChange={(e) => setQ(e.target.value)} />
            <Check label="Always-latest only" checked={onlyAliases} onChange={(e) => setOnlyAliases(e.target.checked)} />
          </div>
          <div className="mb-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by company">
            <button type="button" aria-pressed={!companies.length} onClick={() => setCompanies([])}
              className={`rounded-full border px-2.5 py-0.5 text-xs ${!companies.length ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-ring'}`}>All companies</button>
            {(cat.data.companies || []).filter((c: any) => c.popular || companies.includes(c.id)).map((c: any) => {
              const on = companies.includes(c.id);
              return (
                <button key={c.id} type="button" aria-pressed={on} onClick={() => setCompanies((l) => (on ? l.filter((x) => x !== c.id) : [...l, c.id]))}
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-ring'}`}>
                  {c.label} <span className={on ? 'opacity-80' : 'text-muted-foreground'}>{c.count}</span>
                </button>
              );
            })}
            <Select size="sm" aria-label="More companies" value="" onChange={(e) => e.target.value && setCompanies((l) => (l.includes(e.target.value) ? l : [...l, e.target.value]))}>
              <option value="">More companies…</option>
              {(cat.data.companies || []).filter((c: any) => !c.popular && !companies.includes(c.id)).map((c: any) => <option key={c.id} value={c.id}>{`${c.label} (${c.count})`}</option>)}
            </Select>
          </div>
          <Table label="OpenRouter catalog" rows={rows} columns={columns} onRowClick={toggle} />
        </div>
        <Card className="xl:sticky xl:top-32 xl:max-h-[calc(100dvh-9rem)] xl:overflow-y-auto">
          <CardHead title={<>Tracking <span className="text-muted-foreground">{selected.size}</span></>} sub={dirty ? <Pill tone="warn">unsaved</Pill> : canViewProviderCosts ? 'price per 1M in/out' : undefined} />
          {[...selected.values()].map((m) => {
            const comparable = canCompareWebTool({ ...byId[m.id], ...m });
            return (
              <div key={m.id} className="flex items-center justify-between gap-2 border-b border-border py-2 text-sm last:border-0">
                <div className="min-w-0">
                  <div className="truncate">{m.name || m.id}</div>
                  <div className="truncate font-mono text-xs text-muted-foreground">{m.id}{m.resolves_to ? ` → ${m.resolves_to}` : ''}{!byId[m.id] && !m.id.startsWith('auto:') ? ' · not in catalog' : ''}</div>
                  {(() => { const r = trackedCost.rows.find((x) => x.id === m.id); return r ? (
                    <div className="text-xs text-muted-foreground tabular-nums" data-testid="model-estimate">
                      ~{r.prompt_tokens} + {r.completion_tokens} tokens{canViewProviderCosts && ` · ${money(r.cost)}/answer${questionsN ? ` · ${money(r.per_run)}/run` : ''}`}{r.source === 'history' ? ' · from your answers' : ''}
                    </div>) : null; })()}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <Select className="h-7 text-xs" value={m.web_mode || 'tool'} title="How this model does web search"
                      aria-label={`Web search method for ${m.name || m.id}`}
                      onChange={(e) => setMap((x) => x.set(m.id, { ...m, web_mode: e.target.value }))}>
                      <option value="tool">web: tool</option><option value="native">web: native</option><option value="none">web: skip</option>
                    </Select>
                    <button className="rounded p-1 hover:bg-muted" onClick={() => setMap((x) => x.delete(m.id))} aria-label="Remove"><X className="size-3.5" /></button>
                  </div>
                  {comparable && <Button size="sm" variant="ai" icon={<GitCompare className="size-3.5" />} disabled={dirty || !m.enabled}
                    aria-label={`A/B test web tools for ${m.name || m.id}`} onClick={() => setComparison({ id: m.id, name: m.name })}>A/B test</Button>}
                </div>
              </div>
            );
          })}
          {!selected.size && <p className="text-muted-foreground">Nothing selected. Try a quick-add set or “Use always-latest set”.</p>}
          {canViewProviderCosts && selected.size > 0 && (
            <div className="mt-3 rounded-lg bg-muted/60 p-3 text-sm" data-testid="run-estimate">
              <div className="flex items-baseline justify-between gap-2"><span className="font-medium">Estimated cost</span><span className="font-semibold tabular-nums">{money(questionsN ? trackedCost.total : trackedCost.per_answer)}</span></div>
              <div className="mt-1 text-muted-foreground text-xs tabular-nums">
                {questionsN
                  ? <>Full run: {questionsN} active questions × {selected.size} models = {questionsN * selected.size} answers, ~{Math.round(trackedCost.tokens).toLocaleString()} tokens. Per question across all models: {money(trackedCost.per_answer)}.</>
                  : <>Per question across all {selected.size} models, ~{Math.round(trackedCost.tokens).toLocaleString()} tokens. Add questions to a project to see a full run.</>}
              </div>
              <div className="mt-1 text-muted-foreground text-xs">Each answer: tokens in × input price + tokens out × output price (per 1M), using your past answers when there are any.</div>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground"><strong>web: tool</strong> adds OpenRouter's web search · <strong>native</strong> for models that search on their own (Perplexity) · <strong>skip</strong> leaves the model out of web runs. The app switches to native automatically if a model rejects the tool in a single run.</p>
          <p className="mt-2 text-xs text-muted-foreground">A/B testing runs the same project questions twice for one model, once with the web tool and once without it. It's available only for enabled models that can switch the tool on and off.{dirty && ' Save your model changes first.'}</p>
        </Card>
      </div>
      {comparison && <ModelWebComparison model={comparison} onClose={() => setComparison(null)} />}
    </>
  );
}
