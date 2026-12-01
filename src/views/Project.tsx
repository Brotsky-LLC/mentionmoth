import { usageDisplay } from '../lib/usageDisplay';
import { runReference } from '../../lib/runLabels';
import { useLive } from '../lib/realtime';
import { useEffect, useRef, useState } from 'react';
import { AnalysisExportButton } from '../components/AnalysisExportButton';
import { ProjectIcon } from '../components/ProjectIcon';
import { Mote } from '../components/mote/Mote';
import { FirstProjectGuide } from '../components/FirstProjectGuide';
import { Download, Play, Printer } from 'lucide-react';
import { api, useApi, usePoll } from '../lib/api';
import { href, type Route } from '../lib/router';
import { useApp } from '../lib/app';
import { Button, ErrorBox, LinkButton, Loading, Notice, PageHead, Tabs, useToast } from '../components/ui';
import { Overview } from './Overview';
import { Questions } from './Questions';
import { QuestionPage } from './QuestionPage';
import { AnswerPage } from './AnswerPage';
import { Runs, RunDetail } from './Runs';
import { RunModal } from './RunModal';
import { Reports } from './Reports';
import { CompetitorPage } from './CompetitorPage';
import { AIPage } from './AIPage';
import { Actions } from './Actions';
import { ProjectSettings } from './ProjectSettings';
import { ShareReport } from './ShareReport';

export function ProjectPage({ id, route, admin = false }: { id: string; route: Route; admin?: boolean }) {
  const { canViewProviderCosts, organization } = useApp();
  const sub = route.path[2] || 'overview';
  const { data: project, error, reload } = useApi<any>(`/projects/${id}/summary?persona=`, []);
  const runs = useApi<any[]>(`/projects/${id}/runs`);
  const [runOpen, setRunOpen] = useState(false);
  const toast = useToast();
  const active = runs.data?.find((r) => r.status === 'running');
  // Runs appear and progress live (also ones started by a schedule or another tab); poll only while that's unavailable.
  const liveRuns = useLive('project-runs', id, () => runs.reload(true));
  usePoll(() => { runs.reload(true); }, 2000, !!active && !liveRuns);
  const wasActive = useRef<string | null>(null);
  useEffect(() => {
    if (active) { wasActive.current = runReference(active.number); return; }
    if (wasActive.current) { toast({ title: `${wasActive.current} finished` }); wasActive.current = null; reload(true); }
  }, [active?.id, runs.data]);

  if (error) return <ErrorBox error={error} />;
  if (!project) return <Loading />;
  const p = project.project;
  if (sub === 'share') return <ShareReport id={id} />;

  const tabs = [
    ['overview', 'Overview'], ['questions', `Questions`], ['reports', 'Reports'], ['runs', 'Runs'], ['ai', 'AI insights'], ['actions', 'Actions'], ['settings', 'Settings'],
  ].map(([k, l]) => ({ key: k, label: l, href: href('p', id, k === 'overview' ? '' : k).replace(/\/$/, '') }));
  const tabKey = ({ q: 'questions', a: 'questions', c: 'reports' } as any)[sub] || sub;

  return (
    <>
      <PageHead
        // Inside an organization the top bar already reads "Organization / Project".
        crumbs={organization ? undefined : [{ label: 'All projects', href: '#/' }, { label: p.name }]}
        title={p.name}
        icon={<ProjectIcon project={p} />}
        sub={p.description}
        actions={<>
          <LinkButton href={href('p', id, 'share')} variant="ghost"><Printer className="size-4" /> Report</LinkButton>
          <LinkButton href={`/api/projects/${id}/export.csv`}><Download className="size-4" /> Export CSV</LinkButton>
          {admin && <AnalysisExportButton projectId={id} />}
          <Button variant="primary" icon={<Play className="size-4" />} onClick={() => setRunOpen(true)} disabled={!!active}>Run questions</Button>
        </>}
      />
      {active && (
        <div className="mb-4 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 rounded-lg border border-info/30 bg-info/8 px-3 py-2 text-info-foreground sm:flex sm:gap-3.5 sm:px-4 sm:py-2.5">
          <Mote pose="radar" size={36} motion={['listen']} />
          <a href={href('p', id, 'runs', active.id)} className="min-w-0 break-words font-semibold no-underline">{runReference(active.number)}</a>
          <div className="col-span-3 row-start-2 h-1.5 min-w-4 flex-1 overflow-hidden rounded bg-info/16 sm:order-none"><div className="h-full bg-info transition-all" style={{ width: `${(active.completed / active.total) * 100}%` }} /></div>
          <span className="col-span-3 row-start-3 min-w-0 break-words text-xs tabular-nums sm:text-sm">{active.completed}/{active.total}{active.failed ? ` · ${active.failed} failed` : ''} · {usageDisplay(canViewProviderCosts, active.cost, active.check_credits)}</span>
          <Button size="sm" className="col-start-3 row-start-1 max-sm:min-h-11" onClick={() => api(`/runs/${active.id}/cancel`, { method: 'POST' }).then(() => toast({ title: 'Cancelling…' }))}>Cancel</Button>
        </div>
      )}
      {p.archived_at && (
        <Notice tone="info" className="mb-3">
          <div className="flex flex-wrap items-center justify-between gap-2" data-testid="archived-notice">
            <span>This project is archived: it's hidden from the sidebar and scheduled runs are off.</span>
            <Button size="sm" onClick={() => api(`/projects/${id}/unarchive`, { body: {} }).then(() => { reload(true); toast({ title: `Restored ${p.name}` }); window.dispatchEvent(new Event('mm:projects-changed')); })}>Restore project</Button>
          </div>
        </Notice>
      )}
      {sub === 'overview' && !p.archived_at && runs.data && <FirstProjectGuide id={id} questions={project.questions || []}
        models={project.models || []} runs={runs.data} onPreview={() => setRunOpen(true)} />}
      <Tabs items={tabs} active={tabKey} />
      {sub === 'overview' && <Overview id={id} route={route} onRun={() => setRunOpen(true)} />}
      {sub === 'questions' && <Questions id={id} project={p} onChange={() => reload(true)} />}
      {sub === 'q' && <QuestionPage id={id} qid={route.path[3]} project={p} />}
      {sub === 'a' && <AnswerPage key={route.path[3]} id={id} rid={route.path[3]} />}
      {sub === 'runs' && (route.path[3] ? <RunDetail id={id} runId={route.path[3]} onChange={() => runs.reload(true)} /> : <Runs id={id} runs={runs.data || []} />)}
      {sub === 'reports' && <Reports id={id} project={p} report={route.path[3] || 'digest'} route={route} />}
      {sub === 'c' && <CompetitorPage id={id} name={route.path[3]} />}
      {sub === 'ai' && <AIPage id={id} project={p} />}
      {sub === 'actions' && <Actions id={id} actionId={route.path[3] || undefined} />}
      {sub === 'settings' && <ProjectSettings id={id} onSaved={() => reload(true)} />}
      <RunModal open={runOpen} onClose={() => setRunOpen(false)} project={project} onStarted={() => { setRunOpen(false); runs.reload(true); }} />
    </>
  );
}
