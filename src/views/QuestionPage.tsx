import { runNumberLabel, runReference } from '../../lib/runLabels';
import { useMemo } from 'react';
import { ExternalLink, Eye, EyeOff, FileText, HelpCircle, Play, Wand2 } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { href } from '../lib/router';
import { copy, fmtDate, pct, shortModel } from '../lib/format';
import { BlabadooHandoff } from '../components/BlabadooHandoff';
import { Heatmap } from '../components/charts';
import { Markdown } from '../components/Markdown';
import { Table, type Col } from '../components/Table';
import { Button, Card, CardHead, Crumbs, ErrorBox, Loading, Pill, useAction, useToast } from '../components/ui';

export function QuestionPage({ id, qid, project }: { id: string; qid: string; project: any }) {
  const { data: d, error, reload } = useApi<any>(`/questions/${qid}`);
  const { busy, run } = useAction();
  const toast = useToast();
  const history = useMemo(() => (d?.history || []).map((h: any) => ({ ...h, id: String(h.id) })), [d]);
  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading />;
  const q = d.question;

  // runs × models heatmap for this question
  // history is newest first (server orders by creation): oldest run on the left
  const runs = ([...new Set(d.history.filter((h: any) => h.status === 'ok').map((h: any) => h.run_id))] as string[]).reverse();
  const runNumber = Object.fromEntries(d.history.map((h: any) => [h.run_id, h.run_number]));
  const models = [...new Set(d.history.map((h: any) => h.model_id))] as string[];
  const rate = (m: string, r: string) => {
    const xs = d.history.filter((h: any) => h.model_id === m && h.run_id === r && h.status === 'ok');
    return xs.length ? xs.filter((h: any) => h.brand_mentioned).length / xs.length : null;
  };
  const latestId = (m: string, r: string) => d.history.find((h: any) => h.model_id === m && h.run_id === r && h.status === 'ok')?.id;

  const columns: Col<any>[] = [
    { key: 'created_at', header: 'When', sortable: true, render: (v) => fmtDate(v), width: 130 },
    { key: 'run_number', header: 'Run', sortable: true, render: (v, x: any) => <a href={href('p', id, 'runs', x.run_id)} onClick={(e) => e.stopPropagation()}>{runNumberLabel(v)}</a>, width: 60 },
    { key: 'model', header: 'Model', sortable: true, render: (v, r) => <span title={r.resolved_model || r.model_id}>{v}</span> },
    { key: 'persona', header: 'Persona', render: (v, r) => <>{v || <span className="text-muted-foreground">default</span>}{r.sample_idx ? <span className="text-muted-foreground"> · s{r.sample_idx + 1}</span> : ''}</> },
    { key: 'web_search', header: 'Web', render: (v) => (v ? 'on' : '—'), width: 56 },
    { key: 'brand_mentioned', header: 'You', sortable: true, render: (v, r) => r.status !== 'ok' ? <Pill tone="err" title={r.error}>error</Pill> : v ? <Pill tone="ok">#{r.brand_position ?? '?'}{r.brand_cited ? ' ★' : ''}</Pill> : <span className="text-muted-foreground">—</span> },
    { key: 'competitors', header: 'Competitors', render: (v: string[]) => <div className="flex flex-wrap gap-1">{v.map((c) => <Pill key={c} tone="warn">{c}</Pill>)}</div> },
    { key: 'sentiment', header: 'Tone', render: (v, r) => v ? <Pill tone={v === 'positive' ? 'ok' : v === 'negative' ? 'err' : 'default'}>{v}{r.inaccurate ? ' ⚠' : ''}</Pill> : null },
  ];

  return (
    <>
      <div className="mb-5">
        <Crumbs items={[{ label: 'Questions', href: href('p', id, 'questions') }, ...(d.parent ? [{ label: `#${d.parent.id}`, href: href('p', id, 'q', d.parent.id) }] : []), { label: `Question #${q.id}` }]} />
        <h1 className="text-2xl font-semibold tracking-tight">{q.text}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {q.tags.split(',').map((t: string) => t.trim()).filter(Boolean).map((t: string) => <Pill key={t}>{t}</Pill>)}
          {!q.active && <Pill tone="warn">inactive</Pill>}
          {q.ignored ? <Pill title="Still runs, but excluded from visibility, share of voice and other reports">ignored in reports</Pill> : null}
          {q.target_url && <a href={q.target_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs">target: {q.target_url} <ExternalLink className="size-3" /></a>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <BlabadooHandoff projectId={q.project_id} question={q} history={d.history} />
          <Button icon={q.ignored ? <Eye className="size-4" /> : <EyeOff className="size-4" />} loading={busy === 'ig'}
            onClick={() => run('ig', () => api(`/questions/${q.id}`, { method: 'PUT', body: { ignored: !q.ignored } }), q.ignored ? 'Included in reports' : 'Ignored in reports — still runs and is fact-checked').then(() => reload(true))}>
            {q.ignored ? 'Include in reports' : 'Ignore in reports'}
          </Button>
          <Button icon={<Play className="size-4" />} loading={busy === 'run'} onClick={() => run('run', () => api(`/projects/${id}/runs`, { body: { question_ids: [q.id] } }), (r: any) => `${runReference(r.run_number)} started`)}>Run just this question</Button>
          <Button variant="ai" icon={<FileText className="size-4" />} loading={busy === 'brief'} onClick={() => run('brief', () => api(`/questions/${q.id}/ai/brief`, { body: {} }), 'Brief ready').then(() => reload(true))}>{d.brief ? 'Regenerate content brief' : 'Content brief'}</Button>
          <Button variant="ai" icon={<HelpCircle className="size-4" />} loading={busy === 'why'} onClick={() => run('why', () => api(`/projects/${id}/ai/why-not-us`, { body: { question_id: q.id } }), 'Analysis ready').then(() => reload(true))}>Why not us?</Button>
          <Button variant="ai" icon={<Wand2 className="size-4" />} loading={busy === 'var'} onClick={() => run('var', () => api(`/questions/${q.id}/ai/variants`, { body: { count: 3 } }), (r: any) => `Added ${r.added} rephrasings`).then(() => reload(true))}>Add rephrasings</Button>
        </div>
      </div>

      {runs.length > 0 && (
        <div className="mb-4">
          <CardHead title="Mentions by run" sub="click a cell to open that answer" />
          <Heatmap rows={models.map((m) => ({ key: m, label: shortModel(m) }))} cols={runs.map((r) => ({ key: r, label: runNumberLabel(runNumber[r]) }))}
            value={(m, r) => rate(m, r)} cellHref={(m, r) => { const x = latestId(m, r); return x ? href('p', id, 'a', x) : undefined; }} />
        </div>
      )}

      {(d.brief || d.why_not_us) && (
        <div className="mb-4 grid gap-3.5 xl:grid-cols-2">
          {d.brief && (
            <Card>
              <CardHead title="Content brief" sub={fmtDate(d.brief.created_at)} right={<Button size="sm" onClick={() => copy(d.brief.content).then(() => toast({ title: 'Copied' }))}>Copy</Button>} />
              <Markdown md={d.brief.content} />
            </Card>
          )}
          {d.why_not_us && (
            <Card>
              <CardHead title="Why not us?" sub={fmtDate(d.why_not_us.created_at)} />
              <Markdown md={d.why_not_us.content} brand={project.brand_terms} competitors={project.competitor_terms.flatMap((c: any) => c.terms)} />
            </Card>
          )}
        </div>
      )}

      {d.variants.length > 0 && (
        <Card className="mb-4">
          <CardHead title="Rephrasings" sub="tracked as their own questions, grouped under this one" />
          <ul className="list-disc pl-5">{d.variants.map((v: any) => <li key={v.id}><a href={href('p', id, 'q', v.id)}>{v.text}</a></li>)}</ul>
        </Card>
      )}

      <CardHead title="Every answer" sub={`${d.history.length} stored · ${pct(d.history.filter((h: any) => h.status === 'ok' && h.brand_mentioned).length / Math.max(1, d.history.filter((h: any) => h.status === 'ok').length))} mention you`} />
      <Table label="Answer history" rows={history} columns={columns} onRowClick={(r) => (location.hash = href('p', id, 'a', r.id))} />
    </>
  );
}
