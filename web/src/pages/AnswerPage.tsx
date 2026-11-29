import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, GitCompare, Link2, RefreshCw, Sparkles, XCircle } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { href } from '../lib/router';
import { cn } from '../lib/cn';
import { copy, favicon, fmtDate, hostOf, money } from '../lib/format';
import { wordDiff } from '../lib/markdown';
import { Markdown } from '../components/Markdown';
import { Button, Card, CardHead, ErrorBox, Loading, Pill, Select, useAction, useToast } from '../components/ui';

export function AnswerPage({ id, rid }: { id: number; rid: number }) {
  const { data: r, error, reload } = useApi<any>(`/responses/${rid}`);
  const [cmp, setCmp] = useState<string>('');
  const other = useApi<any>(cmp ? `/responses/${cmp}` : null);
  const { busy, run } = useAction();
  const toast = useToast();
  if (error) return <ErrorBox error={error} />;
  if (!r) return <Loading />;
  const p = r.project;
  const brand = p.brand_terms;
  const comps = p.competitor_terms.flatMap((c: any) => c.terms);
  const domain = (p.target_domain || '').replace(/^www\./, '');
  const j = r.judge;
  const permalink = `${location.origin}/#/p/${id}/a/${r.id}`;

  return (
    <>
      <div className="mb-4">
        <div className="mb-1.5 flex flex-wrap items-center gap-1 text-[12.5px] text-muted-foreground">
          <a href={href('p', id, 'questions')} className="no-underline hover:text-foreground">Questions</a><span className="opacity-50">/</span>
          <a href={href('p', id, 'q', r.question_id)} className="no-underline hover:text-foreground">#{r.question_id}</a><span className="opacity-50">/</span>
          <span>answer #{r.id}</span>
        </div>
        <div className="font-mono text-[12.5px] text-muted-foreground">{r.model_id}{r.resolved_model && r.resolved_model !== r.model_id ? ` → ${r.resolved_model}` : ''}</div>
        <h1 className="mt-0.5 text-[20px] font-semibold tracking-tight"><a href={href('p', id, 'q', r.question_id)} className="no-underline hover:underline">{r.question}</a></h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {r.status !== 'ok' ? <Pill tone="err">Error</Pill> : r.brand_mentioned ? <Pill tone="ok">Mentioned · #{r.brand_position ?? '?'}</Pill> : <Pill>Not mentioned</Pill>}
          {r.recommended ? <Pill tone="ok">Recommended</Pill> : null}
          {r.sentiment && <Pill tone={r.sentiment === 'positive' ? 'ok' : r.sentiment === 'negative' ? 'err' : 'default'}>{r.sentiment}</Pill>}
          {r.brand_cited ? <Pill tone="ok">Cited as source ★</Pill> : null}
          {r.inaccurate ? <Pill tone="err"><AlertTriangle className="size-3" /> inaccurate claim</Pill> : null}
          {r.competitors.map((c: string) => <a key={c} href={href('p', id, 'c', c)} className="no-underline"><Pill tone="warn">{c}</Pill></a>)}
          <Pill>{fmtDate(r.created_at)}</Pill>
          <a href={href('p', id, 'runs', r.run_id)} className="no-underline"><Pill>Run #{r.run_id}{r.web_search ? ' · web' : ''}</Pill></a>
          {r.persona && <Pill tone="info">{r.persona}</Pill>}
          {r.latency_ms ? <Pill>{(r.latency_ms / 1000).toFixed(1)}s</Pill> : null}
          {r.cost != null && <Pill>{money(r.cost + (r.judge_cost || 0))}</Pill>}
          {r.completion_tokens ? <Pill>{r.completion_tokens} tok</Pill> : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" icon={<Link2 className="size-3.5" />} onClick={() => copy(permalink).then(() => toast({ title: 'Permalink copied' }))}>Copy link</Button>
          {r.status === 'ok' && <Button size="sm" variant="ai" icon={<RefreshCw className="size-3.5" />} loading={busy === 'j'} onClick={() => run('j', () => api(`/responses/${r.id}/judge`, { body: {} }), 'Re-scored').then(() => reload(true))}>{r.judged ? 'Re-score with AI' : 'Score with AI'}</Button>}
          {r.generation_id && (
            <Button size="sm" variant="ghost" title="OpenRouter generation ID — find it in your OpenRouter activity log" icon={<Copy className="size-3.5" />} onClick={() => copy(r.generation_id).then(() => toast({ title: 'Generation ID copied' }))}>
              <span className="font-mono text-[11.5px]">{r.generation_id.slice(0, 22)}{r.generation_id.length > 22 ? '…' : ''}</span>
            </Button>
          )}
          {r.generation_id && <a className="inline-flex items-center gap-1 self-center text-[12.5px]" href="https://openrouter.ai/activity" target="_blank" rel="noreferrer">OpenRouter activity <ExternalLink className="size-3" /></a>}
        </div>
        {r.siblings.length > 1 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12.5px]">
            <span className="text-muted-foreground">Samples in this run:</span>
            {r.siblings.map((s: any) => (
              <a key={s.id} href={href('p', id, 'a', s.id)} className={cn('rounded-full border px-2 py-0.5 no-underline', s.id === r.id ? 'border-primary bg-primary text-white' : 'border-border bg-card')}>
                {s.persona ? `${s.persona} · ` : ''}#{s.sample_idx + 1} {s.brand_mentioned ? '✓' : '·'}
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0">
          {r.previous.length > 0 && r.status === 'ok' && (
            <div className="mb-3 flex items-center gap-2 text-[13px]">
              <GitCompare className="size-4 text-muted-foreground" />
              <Select value={cmp} onChange={(e) => setCmp(e.target.value)} aria-label="Compare with an earlier answer">
                <option value="">Compare with an earlier answer…</option>
                {r.previous.map((x: any) => <option key={x.id} value={x.id}>Run #{x.run_id} · {fmtDate(x.created_at)}</option>)}
              </Select>
              {cmp && <Button size="sm" variant="ghost" onClick={() => setCmp('')}>Close diff</Button>}
            </div>
          )}
          <Card className="p-5">
            {r.status !== 'ok' ? <pre className="whitespace-pre-wrap font-mono text-[12.5px] text-destructive">{r.error}</pre>
              : cmp && other.data ? (
                <>
                  <div className="mb-3 text-[12px] text-muted-foreground">Changes from run #{other.data.run_id} → #{r.run_id} (<span className="bg-[#f7d9d5] px-1">removed</span> <span className="bg-[#d5f0dc] px-1">added</span>)</div>
                  <div className="diff whitespace-pre-wrap text-[13.5px] leading-relaxed" dangerouslySetInnerHTML={{ __html: wordDiff(other.data.content || '', r.content || '') }} />
                </>
              ) : <Markdown md={r.content || '(empty response)'} brand={brand} competitors={comps} />}
          </Card>
        </div>

        <div className="flex flex-col gap-3.5">
          {j && (
            <Card>
              <CardHead title={<span className="inline-flex items-center gap-1.5"><Sparkles className="size-4 text-[#6b54c9]" /> AI scoring</span>} />
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[13px]">
                <dt className="text-muted-foreground">Mentioned</dt><dd>{j.mentioned ? 'yes' : 'no'}</dd>
                <dt className="text-muted-foreground">Recommended</dt><dd>{j.recommended ? 'yes' : 'no'}</dd>
                {j.rank != null && <><dt className="text-muted-foreground">Rank</dt><dd>#{j.rank}</dd></>}
                {j.description && <><dt className="text-muted-foreground">Described as</dt><dd>{j.description}</dd></>}
              </dl>
              {j.features?.length > 0 && <div className="mt-2.5"><div className="mb-1 text-[12px] text-muted-foreground">Features credited</div><div className="flex flex-wrap gap-1">{j.features.map((f: string) => <Pill key={f}>{f}</Pill>)}</div></div>}
              {j.inaccuracies?.length > 0 && (
                <div className="mt-3 rounded-md bg-err-soft p-2.5 text-[12.5px]">
                  <div className="mb-1 font-semibold text-destructive">Inaccurate claims</div>
                  {j.inaccuracies.map((x: any, i: number) => <div key={i} className="mb-1"><span className="font-medium">“{x.claim}”</span>{x.correction && <> — {x.correction}</>}</div>)}
                </div>
              )}
              {j.tools_mentioned?.length > 0 && <div className="mt-2.5"><div className="mb-1 text-[12px] text-muted-foreground">Tools named</div><div className="flex flex-wrap gap-1">{j.tools_mentioned.map((t: string) => <Pill key={t}>{t}</Pill>)}</div></div>}
            </Card>
          )}

          {r.citations.length > 0 && (
            <Card>
              <CardHead title="Sources cited" sub={`${r.citations.length}`} />
              <ol className="flex flex-col gap-2">
                {r.citations.map((c: any, i: number) => {
                  const own = domain && hostOf(c.url).endsWith(domain);
                  const target = r.target_url && c.url.replace(/\/$/, '') === r.target_url.replace(/\/$/, '');
                  return (
                    <li key={i} className="flex gap-2 text-[13px]">
                      <img src={favicon(c.url)} alt="" width={16} height={16} className="mt-0.5 size-4 shrink-0 rounded-sm" loading="lazy" />
                      <div className="min-w-0">
                        <a href={c.url} target="_blank" rel="noopener noreferrer" className="line-clamp-2 font-medium no-underline hover:underline">{c.title || c.url}</a>
                        <div className="flex flex-wrap items-center gap-1 text-[11.5px] text-muted-foreground">{hostOf(c.url)}{own && <Pill tone="ok">your page</Pill>}{target && <Pill tone="ok">target page ✓</Pill>}</div>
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
              <ul className="flex flex-col gap-1.5 text-[12.5px]">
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
    </>
  );
}
