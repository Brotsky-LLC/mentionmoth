import { checkCredits, usageDisplay } from '../lib/usageDisplay';
import { runReference } from '../../lib/runLabels';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { go, href } from '../lib/router';
import { money } from '../lib/format';
import { Button, Check, Field, Input, Modal, Select, useToast } from '../components/ui';
import { useApp } from '../lib/app';

// Run dialog: partial runs (#46), samples (#37), personas (#39), settings (#42), estimate + budgets (#47)
export function RunModal({ open, onClose, project, onStarted, comparisonModelId }: {
  open: boolean; onClose: () => void; project: any; onStarted: () => void; comparisonModelId?: string;
}) {
  const toast = useToast();
  const { status, reloadStatus, canViewProviderCosts } = useApp();
  const priorRequest = useRef<{ payload: string; id: string } | null>(null);
  const quota = status?.free_quota;
  const [models, setModels] = useState<any[]>([]);
  const [modelIds, setModelIds] = useState<string[]>([]);
  const [search, setSearch] = useState<'off' | 'on' | 'both'>(comparisonModelId ? 'both' : 'off');
  const [modelLoadError, setModelLoadError] = useState('');
  const [samples, setSamples] = useState(1);
  const [personas, setPersonas] = useState<string[]>(['']);
  const [scope, setScope] = useState<'all' | 'tags' | 'gaps'>('all');
  const [tags, setTags] = useState<string[]>([]);
  const [temperature, setTemperature] = useState('');
  const [maxTokens, setMaxTokens] = useState('');
  const [quote, setQuote] = useState<{ key: string; data?: any; error?: string } | null>(null);
  const [force, setForce] = useState(false);
  const [starting, setStarting] = useState(false);
  const p = project?.project;
  const allTags: string[] = project?.tags || [];

  useEffect(() => {
    if (!open) return;
    let current = true;
    setModelLoadError('');
    api<any[]>('/models').then((ms) => {
      if (!current) return;
      const en = ms.filter((m) => m.enabled && (!comparisonModelId || m.id === comparisonModelId));
      setModels(en);
      setModelIds(en.map((m) => m.id));
      if (comparisonModelId && !en.length) setModelLoadError('This model is no longer enabled. Check Models and try again.');
    }).catch((e) => { if (current) setModelLoadError(e.message); });
    setForce(false);
    setQuote(null);
    return () => { current = false; };
  }, [open, comparisonModelId]);

  const body = useMemo(() => ({
    model_ids: modelIds, search_mode: search, samples, personas, tags: scope === 'tags' ? tags : undefined, gaps_only: scope === 'gaps',
    temperature: temperature === '' ? undefined : Number(temperature), max_tokens: maxTokens ? Number(maxTokens) : undefined, force,
  }), [modelIds, search, samples, personas, scope, tags, temperature, maxTokens, force]);

  // Bind estimates to their exact selection and ignore late responses after the search mode changes.
  const requestPayload = JSON.stringify([p?.id, body]);
  useEffect(() => {
    if (!open || !p || !modelIds.length) return;
    let current = true;
    const t = setTimeout(() => {
      api(`/projects/${p.id}/runs/estimate`, { body }).then((data) => { if (current) setQuote({ key: requestPayload, data }); })
        .catch((e) => { if (current) setQuote({ key: requestPayload, error: e.message }); });
    }, 250);
    return () => { current = false; clearTimeout(t); };
  }, [open, body, p?.id, modelIds.length, requestPayload]);

  if (!p) return null;
  const est = quote?.key === requestPayload ? quote.data : undefined;
  const estErr = quote?.key === requestPayload ? quote.error : undefined;
  const both = search === 'both';
  const allowances = both ? 2 : 1;
  const shortQuota = quota && quota.remaining < allowances;
  const overRun = !!est?.exceeds_run_cap;
  const overMonth = !!est?.exceeds_month_cap;
  const start = async () => {
    setStarting(true);
    if (priorRequest.current?.payload !== requestPayload) priorRequest.current = { payload: requestPayload, id: crypto.randomUUID() };
    try {
      const r: any = await api(`/projects/${p.id}/runs`, { body, idempotencyKey: priorRequest.current.id });
      priorRequest.current = null;
      if (r.runs) {
        const [off, on] = r.runs;
        toast({ title: `${runReference(off.run_number)} and ${runReference(on.run_number, 'run')} ${r.replayed ? 'already queued' : 'started'} (${r.total} answer calls)` });
        go(href('p', p.id, 'runs', on.run_id));
      } else {
        toast({ title: r.replayed ? `${runReference(r.run_number)} was already started` : `${runReference(r.run_number)} started (${r.total} calls)` });
      }
      reloadStatus();
      onStarted();
    }
    catch (e: any) { toast({ title: e.message, variant: 'destructive' }); }
    finally { setStarting(false); }
  };
  const toggle = (arr: string[], v: string, set: (x: string[]) => void) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  return (
    <Modal open={open} onClose={onClose} title={comparisonModelId ? 'A/B test web tools' : 'Run questions'} wide
      footer={<>
        <span className="mr-auto self-center text-xs text-muted-foreground">
          {est ? <span data-testid="run-estimate">
            {est.calls} calls ({est.questions} q × {est.models} models{est.personas > 1 ? ` × ${est.personas} personas` : ''}{est.samples > 1 ? ` × ${est.samples} samples` : ''}{both ? ' × 2 runs' : ''}) · {canViewProviderCosts || est.estimated_check_credits != null ? 'est. ~' : ''}{usageDisplay(canViewProviderCosts, est.cost, est.estimated_check_credits)}
            {est.tokens ? ` · ~${Math.round(est.tokens).toLocaleString()} tokens` : ''}
            {!canViewProviderCosts && est.estimated_check_credits != null && <span className="block">Preview estimate. No credits are charged.</span>}
            {est.estimated_credit_breakdown && (est.estimated_credit_breakdown.scoring > 0 || est.estimated_credit_breakdown.summary > 0) && <span className="block" data-testid="ai-credit-estimate">
              Included in credit estimate: {checkCredits(est.estimated_credit_breakdown.scoring)} for scoring · {checkCredits(est.estimated_credit_breakdown.summary)} for summaries.
            </span>}
            {both ? est.breakdown.map((r: any) => <span key={r.mode} className="block" data-testid={`run-estimate-${r.mode}`}>
              <strong>{r.mode === 'on' ? 'Web search' : 'No web search'}</strong>: {r.calls} calls · {canViewProviderCosts || r.estimated_check_credits != null ? '~' : ''}{usageDisplay(canViewProviderCosts, r.cost, r.estimated_check_credits)}
              {canViewProviderCosts && <EstimateSource estimate={r} />}
            </span>) : canViewProviderCosts && <EstimateSource estimate={est} />}
          </span> : <span role="status">{modelLoadError || estErr || (modelIds.length || comparisonModelId ? 'Updating estimate…' : 'Select at least one model.')}</span>}
        </span>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={start} loading={starting} disabled={!est || !!modelLoadError || !modelIds.length || (shortQuota && priorRequest.current?.payload !== requestPayload) || ((overRun || overMonth) && !force)}>{both ? 'Start both runs' : 'Start run'}</Button>
      </>}>
      {comparisonModelId && <p className="mb-3 text-sm text-muted-foreground">Project: <strong>{p.name}</strong></p>}
      {quota && <p className="mb-3 text-sm text-muted-foreground">
        {quota.remaining} of {quota.limit} free runs remaining. {both ? 'Both uses two allowances' : 'This run uses one allowance'} and your organization’s OpenRouter key.
        {shortQuota && ' Ask a platform admin to increase the allowance or choose an option within your limit.'}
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
              {models.map((m) => comparisonModelId ? <p key={m.id} className="py-1 text-sm">{m.name} <span className="font-mono text-xs text-muted-foreground">{m.id}</span></p> : <Check key={m.id} className="py-1" label={<>{m.name} <span className="font-mono text-xs text-muted-foreground">{m.id}</span></>} checked={modelIds.includes(m.id)} onChange={() => toggle(modelIds, m.id, setModelIds)} />)}
            </div>
          </Field>
        </div>
        <div>
          <Field label="Search mode">
            {comparisonModelId ? <p className="text-sm font-medium">Without web tools vs. with web tools</p> : <Select aria-label="Search mode" value={search} onChange={(e) => setSearch(e.target.value as typeof search)}>
              <option value="off">No web search</option>
              <option value="on">Web search</option>
              <option value="both">Both</option>
            </Select>}
            <p className="text-xs text-muted-foreground">
              {both ? 'Two separately numbered runs with the same eligible questions, models and samples. This doubles answer calls compared with one run.'
                : search === 'on' ? 'Enables live web search and records citations when available.'
                  : 'Does not request web search. Providers may still use built-in search; this does not establish what was in training data.'}
            </p>
            {!!est?.skipped_models?.length && <p className="text-xs text-warning-foreground">Excluded from both runs because they cannot switch search on and off: {est.skipped_models.join(', ')}.</p>}
          </Field>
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
              {overRun && <div>{both ? 'At least one run exceeds' : 'Estimate exceeds'} this project's per-run cap{canViewProviderCosts && ` of ${money(p.budget_run)}`}.</div>}
              {overMonth && <div>{canViewProviderCosts ? <>This month’s spend ({money(est.month_spend)}) plus {both ? 'the two runs' : 'this run'} would exceed the {money(p.budget_month)} monthly cap.</> : <>This selection would exceed the project’s monthly cap.</>}</div>}
              <Check className="mt-2" label={both ? "Override budget for both runs" : "Override budget for this run"} checked={force} onChange={(e) => setForce(e.target.checked)} />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}


function EstimateSource({ estimate: est }: { estimate: any }) {
  return <span className="block text-muted-foreground">
    {est.sources.same_question ? `${est.sources.same_question} priced from past answers to the same question in this search mode` : 'No past answers to these questions in this search mode yet'}
    {!!est.sources.model_history && ` · ${est.sources.model_history} from each model's average in this mode`}
    {!!est.sources.list_price && ` · ${est.sources.list_price} from model list prices`}
    {!!est.search_assumption?.calls && ` · ${est.search_assumption.calls} assume one ${est.search_assumption.engine === 'tavily' ? 'Tavily' : 'Exa'} search at ${money(est.search_assumption.per_answer)} each; routing and actual searches vary`}
    {!!est.search_assumption?.unknown_calls && ' · Native search fees could not be estimated separately'}
  </span>;
}
