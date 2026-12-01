import { orgAppHref, orgProjectHref } from './organizationNavigation';

// Shape of one row from GET /api/home (lib/reports.js home()). Archived rows carry no stats.
export type HomeProject = {
  id: string; name: string; description?: string; target_domain?: string; archived_at?: string | null;
  questions?: number; active_questions?: number; models?: number;
  kpis?: { visibility: number | null; recommended_rate: number | null; avg_position: number | null; cells: number; inaccurate_cells: number };
  trend?: { id: string; visibility: number | null }[];
  last_run?: { id: string; status: string; created_at: string; completed?: number; failed?: number; total?: number } | null;
  open_actions?: number;
  schedule?: { freq?: string };
};

export type StageKey = 'archived' | 'questions' | 'models' | 'running' | 'first-run' | 'attention' | 'tracking';
export type ProjectStage = { key: StageKey; label: string; action: string; href: string; tone: 'default' | 'info' | 'warn' | 'ok' | 'err' };

/** Where a project is on the way to (and after) its first report, and the one link that moves it forward. */
export function projectStage(slug: string, p: HomeProject): ProjectStage {
  const project = (...parts: string[]) => orgProjectHref(slug, p.id, ...parts);
  if (p.archived_at) return { key: 'archived', label: 'Archived', action: 'Open settings', href: project('settings'), tone: 'default' };
  if (!(p.active_questions ?? p.questions ?? 0)) return { key: 'questions', label: 'Needs questions', action: 'Add buyer questions', href: project('questions'), tone: 'warn' };
  if (!p.models) return { key: 'models', label: 'Needs models', action: 'Choose models', href: orgAppHref(slug, 'models'), tone: 'warn' };
  if (p.last_run?.status === 'running') return { key: 'running', label: 'Run in progress', action: 'Follow the run', href: project('runs', p.last_run.id), tone: 'info' };
  if (!p.kpis?.cells) return { key: 'first-run', label: 'Ready for first run', action: 'Run questions', href: project(), tone: 'info' };
  const failedRun = p.last_run && p.last_run.status !== 'pending' && (p.last_run.failed ?? 0) > 0;
  if (p.kpis.inaccurate_cells > 0 || failedRun) return {
    key: 'attention', label: 'Needs attention', tone: 'err',
    action: p.kpis.inaccurate_cells > 0 ? 'Review inaccurate answers' : 'Review the failed run',
    href: p.kpis.inaccurate_cells > 0 ? project('reports', 'accuracy') : project('runs', p.last_run!.id),
  };
  return { key: 'tracking', label: 'Tracking', action: 'Open dashboard', href: project(), tone: 'ok' };
}

export type SetupStep = { key: 'organization' | 'project' | 'setup' | 'report' | 'team'; label: string; detail: string; done: boolean; href?: string; optional?: boolean };

/**
 * The organization's road to its first report. `next` is the first unfinished required step;
 * `complete` turns true once any project has answers, after which the dashboard hides the checklist.
 */
export function organizationSetup(slug: string, projects: HomeProject[] | null, teamHref: string) {
  const active = (projects ?? []).filter((p) => !p.archived_at);
  const configured = active.find((p) => (p.active_questions ?? p.questions ?? 0) > 0 && (p.models ?? 0) > 0);
  const firstWithWork = configured ?? active[0];
  const report = active.find((p) => (p.kpis?.cells ?? 0) > 0);
  const steps: SetupStep[] = [
    { key: 'organization', label: 'Create your organization', detail: 'Your team’s home for brands, projects and reports.', done: true },
    { key: 'project', label: 'Add your first project', detail: 'One brand or website per project.', done: active.length > 0, href: orgAppHref(slug, 'new') },
    { key: 'setup', label: 'Add questions and models', detail: 'A few real buyer questions and two or three models.', done: !!configured,
      href: firstWithWork ? projectStage(slug, firstWithWork).href : undefined },
    { key: 'report', label: 'Run your first check', detail: 'Preview the cost, then capture the first snapshot.', done: !!report,
      href: report ? orgProjectHref(slug, report.id, 'reports') : configured ? orgProjectHref(slug, configured.id) : undefined },
    { key: 'team', label: 'Invite your team', detail: 'Optional. Share an invitation link with a teammate.', done: false, href: teamHref, optional: true },
  ];
  const required = steps.filter((s) => !s.optional);
  return { steps, next: required.find((s) => !s.done) ?? null, completed: required.filter((s) => s.done).length, total: required.length, complete: !!report };
}

/** Headline numbers across an organization's active projects. Visibility averages only projects with answers. */
export function organizationTotals(slug: string, projects: HomeProject[]) {
  const active = projects.filter((p) => !p.archived_at);
  const measured = active.filter((p) => (p.kpis?.cells ?? 0) > 0 && p.kpis?.visibility != null);
  const avgVisibility = measured.length ? measured.reduce((sum, p) => sum + (p.kpis!.visibility as number), 0) / measured.length : null;
  const attention = active.filter((p) => ['questions', 'models', 'attention'].includes(projectStage(slug, p).key)).length;
  const openActions = active.reduce((sum, p) => sum + (p.open_actions ?? 0), 0);
  return { active: active.length, measured: measured.length, avgVisibility, attention, openActions };
}
