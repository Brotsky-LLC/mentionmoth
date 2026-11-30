import { runReference } from '../../lib/runLabels';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { money } from '../lib/format';
import { Button, Check, Field, Input, Modal, Select, useToast } from '../components/ui';
import { useApp } from '../lib/app';

// Run dialog: partial runs (#46), samples (#37), personas (#39), settings (#42), estimate + budgets (#47)
export function RunModal({ open, onClose, project, onStarted }: { open: boolean; onClose: () => void; project: any; onStarted: () => void }) {
  const toast = useToast();
  const { status, reloadStatus } = useApp();
  const priorRequest = useRef<{ payload: string; id: string } | null>(null);
  const quota = status?.free_quota;
  const [models, setModels] = useState<any[]>([]);
  const [modelIds, setModelIds] = useState<string[]>([]);
  const [web, setWeb] = useState(false);
  const [samples, setSamples] = useState(1);
  const [personas, setPersonas] = useState<string[]>(['']);
  const [scope, setScope] = useState<'all' | 'tags' | 'gaps'>('all');
  const [tags, setTags] = useState<string[]>([]);
  const [temperature, setTemperature] = useState('');
  const [maxTokens, setMaxTokens] = useState('');
  const [est, setEst] = useState<any>(null);
  const [estErr, setEstErr] = useState('');
  const [force, setForce] = useState(false);
  const [starting, setStarting] = useState(false);
  const p = project?.project;
  const allTags: string[] = project?.tags || [];

  useEffect(() => {
    if (!open) return;
    api<any[]>('/models').then((ms) => { const en = ms.filter((m) => m.enabled); setModels(en); setModelIds(en.map((m) => m.id)); });
    setForce(false);
  }, [open]);

  const body = useMemo(() => ({
    model_ids: modelIds, web_search: web, samples, personas, tags: scope === 'tags' ? tags : undefined, gaps_only: scope === 'gaps',
    temperature: temperature === '' ? undefined : Number(temperature), max_tokens: maxTokens ? Number(maxTokens) : undefined, force,
  }), [modelIds, web, samples, personas, scope, tags, temperature, maxTokens, force]);

  useEffect(() => {
    if (!open || !p) return;
    const t = setTimeout(() => {
      api(`/projects/${p.id}/runs/estimate`, { body }).then((e) => { setEst(e); setEstErr(''); }).catch((e) => { setEst(null); setEstErr(e.message); });
    }, 250);
    return () => clearTimeout(t);
  }, [open, body, p?.id]);

  if (!p) return null;
  const requestPayload = JSON.stringify([p.id, body]);
  const overRun = est && p.budget_run > 0 && est.cost > p.budget_run;
  const overMonth = est && p.budget_month > 0 && est.month_spend + est.cost > p.budget_month;
  const start = async () => {
    setStarting(true);
    if (priorRequest.current?.payload !== requestPayload) priorRequest.current = { payload: requestPayload, id: crypto.randomUUID() };
    try {
      const r: any = await api(`/projects/${p.id}/runs`, { body, idempotencyKey: priorRequest.current.id });
      priorRequest.current = null;
      toast({ title: r.replayed ? `${runReference(r.run_number)} was already started` : `${runReference(r.run_number)} started (${r.total} calls)` });
      reloadStatus();
      onStarted();
    }
    catch (e: any) { toast({ title: e.message, variant: 'destructive' }); }
    finally { setStarting(false); }
  };
  const toggle = (arr: string[], v: string, set: (x: string[]) => void) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  return (
    <Modal open={open} onClose={onClose} title="Run questions" wide
      footer={<>
        <span className="mr-auto self-center text-xs text-muted-foreground">
          {est ? <span data-testid="run-estimate">{est.calls} calls ({est.questions} q × {est.models} models{est.personas > 1 ? ` × ${est.personas} personas` : ''}{est.samples > 1 ? ` × ${est.samples} samples` : ''}) · est. ~{money(est.cost)}{est.tokens ? ` · ~${Math.round(est.tokens).toLocaleString()} tokens` : ''}
            {est.sources && <span className="block" title="Same question on the same model uses what it cost before; otherwise the model's average answer; otherwise list prices.">
              {est.sources.same_question ? `${est.sources.same_question} priced from past answers to the same question` : 'No past answers to these questions yet'}
              {est.sources.model_history ? ` · ${est.sources.model_history} from each model's average` : ''}{est.sources.list_price ? ` · ${est.sources.list_price} from list prices` : ''}</span>}</span> : estErr || '…'}
        </span>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={start} loading={starting} disabled={!est || !modelIds.length || (quota?.remaining === 0 && priorRequest.current?.payload !== requestPayload) || ((overRun || overMonth) && !force)}>Start run</Button>
      </>}>
      {quota && <p className="mb-3 text-sm text-muted-foreground">
        {quota.remaining ? <>{quota.remaining} of {quota.limit} free runs remaining. This run uses one allowance and your organization’s OpenRouter key.</>
          : <>No free runs remaining. Ask a platform admin to increase the allowance.</>}
      </p>}
      <div className="grid gap-x-6 md:grid-cols-2">
        <div>
          <Field label="Questions">
            <Select value={scope} onChange={(e) => setScope(e.target.value as any)}>
              <option value="all">All active questions</option>
              <option value="tags" disabled={!allTags.length}>Only questions with tags…</option>
              <option value="gaps">Only gap questions (never mention you)</option>
            </Select>
          </Field>
          {scope === 'tags' && <div className="-mt-1.5 mb-3.5 flex flex-wrap gap-x-4 gap-y-1">{allTags.map((t) => <Check key={t} label={t} checked={tags.includes(t)} onChange={() => toggle(tags, t, setTags)} />)}</div>}
          <Field label="Models" hint={`${modelIds.length}/${models.length}`}>
            <div className="max-h-48 overflow-auto rounded-md border border-border px-2.5 py-1.5">
              {models.map((m) => <Check key={m.id} className="py-1" label={<>{m.name} <span className="font-mono text-xs text-muted-foreground">{m.id}</span></>} checked={modelIds.includes(m.id)} onChange={() => toggle(modelIds, m.id, setModelIds)} />)}
            </div>
          </Field>
        </div>
        <div>
          <Check className="mb-1" label={<>Web search <span className="text-muted-foreground">— closer to what ChatGPT/Perplexity users see; records cited sources</span></>} checked={web} onChange={(e) => setWeb(e.target.checked)} />
          <div className="mb-3.5 mt-3 grid grid-cols-3 gap-3">
            <Field label="Samples" hint="per cell" className="mb-0"><Select value={samples} onChange={(e) => setSamples(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
            <Field label="Temperature" className="mb-0"><Input value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder="default" /></Field>
            <Field label="Max tokens" className="mb-0"><Input value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} placeholder="2000" /></Field>
          </div>
          {p.personas.length > 0 && (
            <Field label="Personas" hint="each adds a full set of calls">
              <div className="flex flex-col gap-1">
                <Check label="Default (no persona)" checked={personas.includes('')} onChange={() => toggle(personas, '', setPersonas)} />
                {p.personas.map((x: any) => <Check key={x.name} label={<>{x.name} <span className="text-muted-foreground">— {x.prompt.slice(0, 60)}</span></>} checked={personas.includes(x.name)} onChange={() => toggle(personas, x.name, setPersonas)} />)}
              </div>
            </Field>
          )}
          {(overRun || overMonth) && (
            <div className="rounded-md border border-warning/30 bg-warning/8 p-3 text-xs text-warning-foreground">
              {overRun && <div>Estimate exceeds this project's per-run cap of {money(p.budget_run)}.</div>}
              {overMonth && <div>This month's spend ({money(est.month_spend)}) plus this run would exceed the {money(p.budget_month)} monthly cap.</div>}
              <Check className="mt-2" label="Override budget for this run" checked={force} onChange={(e) => setForce(e.target.checked)} />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
