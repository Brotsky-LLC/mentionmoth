import { usageDisplay } from '../lib/usageDisplay';
import { useApp } from '../lib/app';
import { runReference } from '../../lib/runLabels';
import { useLive } from '../lib/realtime';
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, GitCompare, Share2, RefreshCw, RotateCcw, Sparkles, UsersRound, XCircle } from 'lucide-react';
import { api, useApi, usePoll } from '../lib/api';
import { modelChoices, preferredModelAnswer } from '../lib/answerModels';
import { go, href } from '../lib/router';
import { cn } from '../lib/cn';
import { copy, favicon, fmtDate, hostOf } from '../lib/format';
import { wordDiff } from '../lib/markdown';
import { DebugWithAi } from '../components/DebugWithAi';
import { ModelPicker, type ModelGroup } from '../components/ModelPicker';
import { Markdown } from '../components/Markdown';
import { AnswerShareDialog } from '../components/AnswerShareDialog';
import { MothMark } from '../components/MothLogo';
import { PENDING_PILL } from './Runs';
import { Button, Card, CardHead, Check, Crumbs, ErrorBox, Loading, Modal, Pill, Select, useAction, useToast } from '../components/ui';
import { ownsHost, projectDomains } from '../lib/projectDomains';

export function AnswerPage({ id, rid }: { id: string; rid: string }) {
  const { canViewProviderCosts } = useApp();
  const { data: r, error, reload } = useApi<any>(`/responses/${rid}`);
  const [cmp, setCmp] = useState<string>('');
  const [askingModel, setAskingModel] = useState(false);
  const [finding, setFinding] = useState(false);
  const [sharing, setSharing] = useState(false);
  const other = useApi<any>(cmp ? `/responses/${cmp}` : null);
  const { busy, run } = useAction();
  const toast = useToast();
  const live = useLive('response', rid, () => reload(true));
  usePoll(() => reload(true), 2000, r?.status === 'pending' && !live);
  if (error) return <ErrorBox error={error} />;
  if (!r) return <Loading />;
  if (r.project_id !== id) return <ErrorBox error="This answer belongs to another project." />;
  const p = r.project;
  const brand = p.brand_terms;
  const comps = p.competitor_terms.flatMap((c: any) => c.terms);
  const ownDomains = projectDomains(p);
  const j = r.judge;

  return (
    <>
      <div className="mb-4">
        <Crumbs items={[{ label: 'Questions', href: href('p', id, 'questions') }, { label: `Question #${r.question_id}`, href: href('p', id, 'q', r.question_id) }, { label: `Answer #${r.id}` }]} />
        <div className="font-mono text-xs text-muted-foreground">{r.model_id}{r.resolved_model && r.resolved_model !== r.model_id ? ` → ${r.resolved_model}` : ''}</div>
        <h1 className="mt-0.5 text-xl font-semibold tracking-tight"><a href={href('p', id, 'q', r.question_id)} className="no-underline hover:underline">{r.question}</a></h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 print:hidden">
          {r.run_models?.length > 0 && (
            <Select value={r.model_id} aria-label="Model for this question and run" onChange={(e) => {
              const match = preferredModelAnswer(r.run_models, e.target.value, r.persona, r.sample_idx);
              if (match) go(href('p', id, 'a', match.id));
            }}>
              {modelChoices(r.run_models).map((m) => <option key={m.model_id} value={m.model_id}>{m.model}</option>)}
            </Select>
          )}
          <Button size="sm" onClick={() => setAskingModel(true)} disabled={!!p.archived_at}>Ask another model</Button>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {r.status === 'pending' ? <Pill tone="warn" className={PENDING_PILL}><MothMark tone="current" size={16} loop title={null} className="-ms-1" />Asking…</Pill> : r.status !== 'ok' ? <Pill tone="err">Error</Pill> : r.brand_mentioned ? <Pill tone="ok">Mentioned · #{r.brand_position ?? '?'}</Pill> : <Pill>Not mentioned</Pill>}
          {r.recommended ? <Pill tone="ok">Recommended</Pill> : null}
          {r.sentiment && <Pill tone={r.sentiment === 'positive' ? 'ok' : r.sentiment === 'negative' ? 'err' : 'default'}>{r.sentiment}</Pill>}
          {r.brand_cited ? <Pill tone="ok">Cited as source ★</Pill> : null}
          {r.inaccurate ? <Pill tone="err"><AlertTriangle className="size-3" /> inaccurate claim</Pill> : null}
          {r.competitors.map((c: string) => <a key={c} href={href('p', id, 'c', c)} className="no-underline"><Pill tone="warn">{c}</Pill></a>)}
          <Pill>{fmtDate(r.created_at)}</Pill>
          <a href={href('p', id, 'runs', r.run_id)} className="no-underline"><Pill>{runReference(r.run_number)}{r.web_search ? ' · web' : ''}</Pill></a>
          {r.supplemental && <span title="Added after the original run. Excluded from its historical visibility trend."><Pill tone="info">Supplemental answer</Pill></span>}
          {r.persona && <Pill tone="info">{r.persona}</Pill>}
          {r.latency_ms ? <Pill>{(r.latency_ms / 1000).toFixed(1)}s</Pill> : null}
          {r.status !== 'pending' && <Pill>{usageDisplay(canViewProviderCosts, r.cost == null ? null : r.cost + (r.judge_cost || 0), r.check_credits)}</Pill>}
          {r.completion_tokens ? <Pill>{r.completion_tokens} tok</Pill> : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" icon={<Share2 className="size-3.5" />} onClick={() => setSharing(true)}>Share</Button>
          {r.status === 'error' && <Button size="sm" icon={<RotateCcw className="size-3.5" />} loading={busy === 'retry'} onClick={() => run('retry', () => api(`/responses/${r.id}/retry`, { body: {} }), 'Asking again').then(() => reload(true))}>Retry this answer</Button>}
          {r.status === 'ok' && <Button size="sm" variant="ai" icon={<UsersRound className="size-3.5" />} onClick={() => setFinding(true)}>Find competitors with AI</Button>}
          {r.status === 'ok' && <Button size="sm" variant="ai" icon={<RefreshCw className="size-3.5" />} loading={busy === 'j'} onClick={() => run('j', () => api(`/responses/${r.id}/judge`, { body: {} }), 'Re-scored').then(() => reload(true))}>{r.judged ? 'Re-score with AI' : 'Score with AI'}</Button>}
          {r.generation_id && (
            <Button size="sm" variant="ghost" title="OpenRouter generation ID — find it in your OpenRouter activity log" icon={<Copy className="size-3.5" />} onClick={() => copy(r.generation_id).then(() => toast({ title: 'Generation ID copied' }))}>
              <span className="font-mono text-xs">{r.generation_id.slice(0, 22)}{r.generation_id.length > 22 ? '…' : ''}</span>
            </Button>
          )}
          {r.generation_id && <a className="inline-flex items-center gap-1 self-center text-xs" href="https://openrouter.ai/activity" target="_blank" rel="noreferrer">OpenRouter activity <ExternalLink className="size-3" /></a>}
        </div>
        {r.siblings.length > 1 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Samples in this run:</span>
            {r.siblings.map((s: any) => (
              <a key={s.id} href={href('p', id, 'a', s.id)} className={cn('rounded-full border px-2 py-0.5 no-underline', s.id === r.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card')}>
                {s.persona ? `${s.persona} · ` : ''}#{s.sample_idx + 1} {s.brand_mentioned ? '✓' : '·'}
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0">
          {r.previous.length > 0 && r.status === 'ok' && (
            <div className="mb-3 flex items-center gap-2 text-sm">
              <GitCompare className="size-4 text-muted-foreground" />
              <Select value={cmp} onChange={(e) => setCmp(e.target.value)} aria-label="Compare with an earlier answer">
                <option value="">Compare with an earlier answer…</option>
                {r.previous.map((x: any) => <option key={x.id} value={x.id}>{runReference(x.run_number)} · {fmtDate(x.created_at)}</option>)}
              </Select>
              {cmp && <Button size="sm" variant="ghost" onClick={() => setCmp('')}>Close diff</Button>}
            </div>
          )}
          {r.status === 'ok' && r.content?.trim() && (
            <DebugWithAi project={p.name} question={r.question} answer={r.content}
              status={r.brand_mentioned == null ? 'unknown' : r.brand_mentioned ? 'mentioned' : 'not-mentioned'} />
          )}
          <Card className="p-5">
            {r.status !== 'ok' ? <pre className="whitespace-pre-wrap font-mono text-xs text-destructive">{r.error}</pre>
              : cmp && other.data ? (
                <>
                  <div className="mb-3 text-xs text-muted-foreground">Changes from {runReference(other.data.run_number, 'run')} → {runReference(r.run_number, 'run')} (<span className="bg-red-100 px-1">removed</span> <span className="bg-emerald-100 px-1">added</span>)</div>
                  <div className="diff whitespace-pre-wrap text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: wordDiff(other.data.content || '', r.content || '') }} />
                </>
              ) : <Markdown md={r.content || '(empty response)'} brand={brand} competitors={comps} />}
          </Card>
        </div>

        <div className="flex flex-col gap-3.5">
          {j && (
            <Card>
              <CardHead title={<span className="inline-flex items-center gap-1.5"><Sparkles className="size-4 text-ai" /> AI scoring</span>} />
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Mentioned</dt><dd>{j.mentioned ? 'yes' : 'no'}</dd>
                <dt className="text-muted-foreground">Recommended</dt><dd>{j.recommended ? 'yes' : 'no'}</dd>
                {j.rank != null && <><dt className="text-muted-foreground">Rank</dt><dd>#{j.rank}</dd></>}
                {j.description && <><dt className="text-muted-foreground">Described as</dt><dd>{j.description}</dd></>}
              </dl>
              {j.features?.length > 0 && <div className="mt-2.5"><div className="mb-1 text-xs text-muted-foreground">Features credited</div><div className="flex flex-wrap gap-1">{j.features.map((f: string) => <Pill key={f}>{f}</Pill>)}</div></div>}
              {j.inaccuracies?.length > 0 && (
                <div className="mt-3 rounded-md bg-err-soft p-2.5 text-xs">
                  <div className="mb-1 font-semibold text-destructive-foreground">Inaccurate claims</div>
                  {j.inaccuracies.map((x: any, i: number) => <div key={i} className="mb-1"><span className="font-medium">“{x.claim}”</span>{x.correction && <> — {x.correction}</>}</div>)}
                </div>
              )}
              {j.tools_mentioned?.length > 0 && <div className="mt-2.5"><div className="mb-1 text-xs text-muted-foreground">Tools named</div><div className="flex flex-wrap gap-1">{j.tools_mentioned.map((t: string) => <Pill key={t}>{t}</Pill>)}</div></div>}
            </Card>
          )}

          {r.citations.length > 0 && (
            <Card>
              <CardHead title="Sources cited" sub={`${r.citations.length}`} />
              <ol className="flex flex-col gap-2">
                {r.citations.map((c: any, i: number) => {
                  const own = ownsHost(hostOf(c.url), ownDomains);
                  const target = r.target_url && c.url.replace(/\/$/, '') === r.target_url.replace(/\/$/, '');
                  return (
                    <li key={i} className="flex gap-2 text-sm">
                      <img src={favicon(c.url)} alt="" width={16} height={16} className="mt-0.5 size-4 shrink-0 rounded-sm" loading="lazy" />
                      <div className="min-w-0">
                        <a href={c.url} target="_blank" rel="noopener noreferrer" className="line-clamp-2 font-medium no-underline hover:underline">{c.title || c.url}</a>
                        <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">{hostOf(c.url)}{own && <Pill tone="ok">your page</Pill>}{target && <Pill tone="ok">target page ✓</Pill>}</div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Card>
          )}

          {r.answer_urls.length > 0 && (
            <Card>
              <CardHead title="Links in the answer" sub="checked for hallucinated URLs" />
              <ul className="flex flex-col gap-1.5 text-xs">
                {r.answer_urls.map((u: any) => (
                  <li key={u.url} className="flex items-start gap-1.5">
                    {u.ok === true ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-hit" /> : u.ok === false ? <XCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" /> : <span className="mt-0.5 size-3.5 shrink-0 text-center text-muted-foreground">?</span>}
                    <div className="min-w-0"><a href={u.url} target="_blank" rel="noopener noreferrer" className="break-all">{u.url}</a>
                      {u.ok === false && <div className="text-destructive">{u.status ? `HTTP ${u.status}` : u.error}</div>}
                      {u.ok == null && u.status === undefined && <div className="text-muted-foreground">checking…</div>}</div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
      {sharing && <AnswerShareDialog projectId={id} answerId={r.id} onClose={() => setSharing(false)} />}
      {askingModel && <AskAnotherModel responseId={r.id} onClose={() => setAskingModel(false)} onAsked={(answerId) => {
        setAskingModel(false);
        if (answerId !== r.id) go(href('p', id, 'a', answerId));
        else reload(true);
      }} />}
      {finding && <CompetitorsFromAnswer responseId={r.id} projectId={id} onClose={() => setFinding(false)} onAdded={() => { setFinding(false); reload(true); }} />}
    </>
  );
}

function AskAnotherModel({ responseId, onClose, onAsked }: { responseId: string; onClose: () => void; onAsked: (id: string) => void }) {
  const { data, error, loading } = useApi<{ groups: ModelGroup[] }>(`/responses/${responseId}/model-options`);
  const [model, setModel] = useState('');
  const { busy, run } = useAction();
  const ask = () => run('ask', () => api<{ response_id: string; existing: boolean }>(`/responses/${responseId}/models`, { body: { model_id: model } }))
    .then((result) => { if (result) onAsked(result.response_id); });
  const groups = data?.groups ?? [];
  const available = groups.some((g) => g.items.length);
  return (
    <Modal open onClose={onClose} title="Ask another model"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!model || !available} loading={busy === 'ask'} onClick={ask}>Run model</Button></>}>
      <p className="mb-3 text-sm text-muted-foreground">Adds one answer to this run using the current question and the run’s search setting. It uses your OpenRouter key and counts toward this run’s budget.</p>
      {loading ? <Loading label="Loading models…" /> : error ? <ErrorBox error={error} /> : available ? (
        <ModelPicker groups={groups} value={model} onChange={setModel} label="New model" disabled={busy === 'ask'} />
      ) : <p className="text-sm text-muted-foreground">No other compatible models are available for this question.</p>}
    </Modal>
  );
}

type Suggestion = { name: string; terms: string[]; existing?: string };

/** AI reads this answer and lists the companies it recommends; pick which to add as the project's competitors. */
function CompetitorsFromAnswer({ responseId, projectId, onClose, onAdded }: { responseId: string; projectId: string; onClose: () => void; onAdded: () => void }) {
  const [list, setList] = useState<Suggestion[] | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const { busy, run } = useAction();
  const toast = useToast();
  useEffect(() => {
    api<{ suggestions: Suggestion[] }>(`/responses/${responseId}/ai/competitors`, { body: {} })
      .then((r) => { setList(r.suggestions); setPicked(new Set(r.suggestions.filter((s) => !s.existing).map((s) => s.name))); })
      .catch((e) => setError(e.message));
  }, [responseId]);
  const add = () => run('add', () => api<{ added: number; rescored: number }>(`/projects/${projectId}/competitors`, { body: { competitors: (list || []).filter((s) => picked.has(s.name)) } }))
    .then((r) => { if (r) { toast({ title: `Added ${r.added} competitor${r.added === 1 ? '' : 's'}`, description: `Re-scored ${r.rescored} stored answers.` }); onAdded(); } });
  const fresh = (list || []).filter((s) => !s.existing);
  return (
    <Modal open onClose={onClose} title="Competitors in this answer"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy === 'add'} disabled={!picked.size} onClick={add}>{`Add ${picked.size} competitor${picked.size === 1 ? '' : 's'}`}</Button></>}>
      {error ? <ErrorBox error={error} /> : !list ? <Loading label="Reading the answer…" /> : !list.length ? (
        <p className="text-muted-foreground text-sm">The AI didn't find any other companies or products in this answer.</p>
      ) : (
        <div className="grid gap-2" data-testid="competitor-suggestions">
          <p className="text-muted-foreground text-sm">{fresh.length ? 'Pick the ones to track. Stored answers are re-scored after adding.' : 'Every company in this answer is already a competitor.'}</p>
          {list.map((s) => (
            <div key={s.name} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
              <Check label={<span><span className="font-medium">{s.name}</span>{s.terms.length > 1 && <span className="text-muted-foreground text-xs"> · also {s.terms.filter((t) => t !== s.name).join(', ')}</span>}</span>}
                checked={s.existing ? true : picked.has(s.name)} disabled={!!s.existing}
                onChange={(e) => setPicked((p) => { const n = new Set(p); e.target.checked ? n.add(s.name) : n.delete(s.name); return n; })} />
              {s.existing && <Pill>already tracked{s.existing !== s.name ? ` as ${s.existing}` : ''}</Pill>}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
