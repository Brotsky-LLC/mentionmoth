import { usageDisplay } from '../lib/usageDisplay';
import { useApp } from '../lib/app';
import { useLive } from '../lib/realtime';
import { useEffect, useRef, useState } from 'react';
import { HelpCircle, RefreshCw, Send, Sparkles } from 'lucide-react';
import { api, useApi, usePoll } from '../lib/api';
import { fmtDate } from '../lib/format';
import { Markdown } from '../components/Markdown';
import { Button, Card, CardHead, Pill, Textarea, useAction } from '../components/ui';

const SUGGESTED = [
  'Which models never mention us, and what do they recommend instead?',
  'Summarize how each competitor is positioned across all answers.',
  'Which questions are closest to flipping in our favor?',
  'What changed between the last two runs?',
];

export function AIPage({ id, project }: { id: string; project: any }) {
  return (
    <div className="grid gap-4 xl:grid-cols-[1.25fr_1fr]">
      <Chat id={id} project={project} />
      <div className="flex flex-col gap-4">
        <Scoring id={id} />
        <WhyNotUs id={id} project={project} />
      </div>
    </div>
  );
}

// #33 chat with your data
function Chat({ id, project }: { id: string; project: any }) {
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [messages, busy]);
  const send = async (text = input) => {
    if (!text.trim() || busy) return;
    const next = [...messages, { role: 'user' as const, content: text.trim() }];
    setMessages(next); setInput(''); setBusy(true);
    try { const r: any = await api(`/projects/${id}/ai/chat`, { body: { messages: next } }); setMessages([...next, { role: 'assistant', content: r.reply }]); }
    catch (e: any) { setMessages([...next, { role: 'assistant', content: `⚠️ ${e.message}` }]); }
    finally { setBusy(false); }
  };
  return (
    <Card className="flex min-h-[560px] flex-col">
      <CardHead title={<span className="inline-flex items-center gap-1.5"><Sparkles className="size-4 text-ai" /> Ask your data</span>} sub="answers from the latest answer per question × model" right={messages.length > 0 && <Button size="sm" variant="ghost" onClick={() => setMessages([])}>New chat</Button>} />
      <div className="flex-1 space-y-3 overflow-auto pb-3">
        {!messages.length && (
          <div className="flex flex-col gap-2 pt-2">
            {SUGGESTED.map((s) => <button key={s} onClick={() => send(s)} className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-left text-sm hover:border-ring">{s}</button>)}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'ml-10 rounded-lg bg-accent px-3.5 py-2.5' : 'mr-4'}>
            {m.role === 'user' ? m.content : <Markdown md={m.content} brand={project.brand_terms} competitors={project.competitor_terms.flatMap((c: any) => c.terms)} />}
          </div>
        ))}
        {busy && <div className="text-sm text-muted-foreground">Thinking…</div>}
        <div ref={endRef} />
      </div>
      <div className="flex gap-2 border-t border-border pt-3">
        <Textarea rows={2} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask anything about your tracked answers…"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <Button variant="primary" onClick={() => send()} loading={busy} icon={<Send className="size-4" />} className="h-auto">Ask</Button>
      </div>
    </Card>
  );
}

// #25 AI scoring status + backfill
function Scoring({ id }: { id: string }) {
  const { data, reload } = useApi<any>(`/projects/${id}/judge`);
  const { busy, run } = useAction();
  const live = useLive('project-scoring', id, () => reload(true));
  usePoll(() => reload(true), 1500, !!data?.running && !live);
  return (
    <Card>
      <CardHead title="AI scoring" sub={data?.enabled ? <Pill tone="ok">on for new runs</Pill> : <Pill tone="warn">off — enable in Settings</Pill>} />
      <p className="mb-3 text-sm text-muted-foreground">A cheap model reads every answer to see whether you're actually recommended, at what rank, how you're described, which tools are named, and whether claims match your fact sheet.</p>
      {data?.running ? (
        <div className="text-sm">Scoring {data.done}/{data.total}…{data.failed ? ` (${data.failed} failed)` : ''}
          <div className="mt-1.5 h-1.5 overflow-hidden rounded bg-secondary"><div className="h-full bg-ai" style={{ width: `${(data.done / Math.max(1, data.total)) * 100}%` }} /></div></div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="ai" icon={<Sparkles className="size-4" />} disabled={!data?.unjudged} loading={busy === 'a'} onClick={() => run('a', () => api(`/projects/${id}/judge`, { body: {} })).then(() => reload(true))}>Score {data?.unjudged || 0} unscored answers</Button>
          <Button icon={<RefreshCw className="size-4" />} loading={busy === 'b'} onClick={() => confirm('Re-score every stored answer? Useful after editing the fact sheet.') && run('b', () => api(`/projects/${id}/judge`, { body: { all: true } })).then(() => reload(true))}>Re-score all</Button>
        </div>
      )}
      {data?.error && !data.running && <p className="mt-2 text-xs text-destructive">Last error: {data.error}</p>}
    </Card>
  );
}

// #29 why not us — project-wide
function WhyNotUs({ id, project }: { id: string; project: any }) {
  const { canViewProviderCosts } = useApp();
  const { data, reload } = useApi<any[]>(`/projects/${id}/insights?kind=why_not_us`);
  const { busy, run } = useAction();
  const latest = data?.find((x) => !x.ref);
  return (
    <Card>
      <CardHead title={<span className="inline-flex items-center gap-1.5"><HelpCircle className="size-4 text-ai" /> Why not us?</span>} sub={latest ? `${fmtDate(latest.created_at)} · ${usageDisplay(canViewProviderCosts, latest.cost, latest.check_credits)}` : ''}
        right={<Button size="sm" variant="ai" loading={busy === 'w'} onClick={() => run('w', () => api(`/projects/${id}/ai/why-not-us`, { body: {} }), 'Analysis ready').then(() => reload(true))}>{latest ? 'Refresh' : 'Analyze gaps'}</Button>} />
      {latest ? <Markdown md={latest.content} brand={project.brand_terms} competitors={project.competitor_terms.flatMap((c: any) => c.terms)} /> :
        <p className="text-sm text-muted-foreground">Looks at every question where no model mentions you and explains what the recommended competitors have that you don't.</p>}
    </Card>
  );
}
