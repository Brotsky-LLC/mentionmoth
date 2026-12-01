'use client';

import { useState } from 'react';
import { Archive, ArrowRight, Check, CalendarClock, ChevronRight, ListTodo, Plus, Search, UserPlus } from 'lucide-react';
import { useApi } from '../lib/api';
import { ago, pct } from '../lib/format';
import { cn } from '../lib/cn';
import { orgAppHref, orgProjectHref, organizationInitials, filterOrganizationProjects, organizationsHref, type OrganizationRole, type SidebarProject } from '../lib/organizationNavigation';
import { organizationSetup, organizationTotals, projectStage, type HomeProject } from '../lib/organizationDashboard';
import { Sparkline } from './charts';
import { ProjectIcon } from './ProjectIcon';
import { OnboardingTeam } from './OnboardingTeam';
import { ProjectLimitNotice } from './ProjectLimitNotice';
import { projectLimitReached, type ProjectUsage } from '../lib/projectPlan';

type Org = { name: string; slug: string; role: OrganizationRole; usage?: ProjectUsage };

// Solid tint: the step grids draw their dividers with a bg-border gap, so a translucent fill would turn grey.
export const currentBg = 'bg-[color-mix(in_oklab,var(--color-primary)_7%,var(--color-card))]';

const toneClass = {
  default: 'border-border bg-muted text-muted-foreground',
  info: 'border-info/30 bg-info/10 text-info-foreground',
  warn: 'border-warning/40 bg-warning/10 text-warning-foreground',
  ok: 'border-success/30 bg-success/10 text-success-foreground',
  err: 'border-destructive/30 bg-destructive/10 text-destructive-foreground',
} as const;

export function OrganizationMark({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  return <span aria-hidden="true" className={cn('grid shrink-0 place-items-center rounded-xl bg-primary/12 font-semibold text-primary',
    size === 'lg' ? 'size-12 text-base' : 'size-9 text-xs')}>{organizationInitials(name)}</span>;
}

/**
 * One organization's home: who you are here, the road to the first report, headline numbers,
 * a card per project that says what it needs next, and the team. Stats load from /api/home
 * for this org's project ids only; until they arrive (or without tracker access) the cards
 * still show each project's name, website and icon.
 */
export function OrganizationDashboard({ organization, projects, verified, trackerAccess }: {
  organization: Org; projects: SidebarProject[]; verified: boolean; trackerAccess: boolean;
}) {
  const ids = projects.map((p) => p.id);
  const home = useApi<{ projects: HomeProject[] }>(trackerAccess && ids.length ? '/home?ids=' + ids.map(encodeURIComponent).join(',') : null, [ids.join(',')]);
  const stats = new Map((home.data?.projects ?? []).map((p) => [p.id, p]));
  const merged: HomeProject[] = projects.map((p) => ({ ...p, ...stats.get(p.id) }));
  const loaded = !trackerAccess || !ids.length || !!home.data;
  const active = merged.filter((p) => !p.archived_at);
  const archived = merged.filter((p) => p.archived_at);
  const teamHref = organizationsHref(organization.slug) + '#team';
  const setup = organizationSetup(organization.slug, loaded ? merged : null, teamHref);
  const totals = organizationTotals(organization.slug, merged);
  const [query, setQuery] = useState('');
  const visible = filterOrganizationProjects(active, query) as HomeProject[];
  const newProject = orgAppHref(organization.slug, 'new');
  const atLimit = projectLimitReached(organization.usage);

  return <div className="min-w-0 space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <OrganizationMark name={organization.name} size="lg" />
        <div className="min-w-0">
          <h1 className="break-words font-heading text-2xl font-semibold tracking-tight">{organization.name}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Your role: <span className="capitalize">{organization.role}</span>
            {' · '}{active.length} active project{active.length === 1 ? '' : 's'}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {verified && <a href="#team" className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium no-underline hover:bg-accent">
          <UserPlus aria-hidden="true" className="size-4" /> Invite teammates</a>}
        {trackerAccess && !atLimit && <a href={newProject} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground no-underline hover:bg-primary/90">
          <Plus aria-hidden="true" className="size-4" /> {active.length ? 'New project' : 'Create your first project'}</a>}
      </div>
    </header>

    {trackerAccess && organization.usage && atLimit && <ProjectLimitNotice organizationSlug={organization.slug} usage={organization.usage} role={organization.role} />}

    {trackerAccess && loaded && (!atLimit || !!active.length) && !setup.complete && <SetupGuide setup={setup} />}

    {trackerAccess && setup.complete && <section aria-label="Organization summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label="Active projects" value={String(totals.active)} sub={`${totals.measured} with answers`} />
      <Stat label="Avg. visibility" value={pct(totals.avgVisibility)} sub="latest answers, across projects" />
      <Stat label="Need attention" value={String(totals.attention)} sub="setup gaps or inaccurate answers" tone={totals.attention ? 'warn' : undefined} />
      <Stat label="Open actions" value={String(totals.openActions)} sub="fixes to make across projects" />
    </section>}

    <section aria-labelledby="organization-projects-title" className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="organization-projects-title" className="text-lg font-semibold">Projects</h2>
        {active.length >= 7 && <label className="relative block w-full sm:w-64">
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" aria-label={`Search projects in ${organization.name}`} value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a project…" className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" />
        </label>}
      </div>
      {active.length === 0 ? <div className="rounded-2xl border border-dashed bg-card p-5 text-sm text-muted-foreground">
        {archived.length ? 'Every project in this organization is archived.' : 'No projects are assigned to this organization yet. Start with a brand or website you want to track.'}
        {trackerAccess && !atLimit && <a href={newProject} className="ms-1 font-medium text-primary underline underline-offset-4">Create a project</a>}
      </div> : <ul aria-label="Organization projects" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-3.5">
        {visible.map((p) => <ProjectCard key={p.id} slug={organization.slug} project={p} trackerAccess={trackerAccess} stats={stats.has(p.id)} />)}
        {visible.length === 0 && <li role="status" className="text-sm text-muted-foreground">No projects match your search.</li>}
      </ul>}
      {home.error && <p role="alert" className="mt-2 text-sm text-muted-foreground">Project numbers could not load. The links still work.</p>}
    </section>

    {archived.length > 0 && <details className="group rounded-2xl border bg-card p-4">
      <summary className="cursor-pointer text-sm font-semibold text-muted-foreground">Archived ({archived.length})</summary>
      <ul aria-label="Archived projects" className="mt-3 flex flex-wrap gap-2">
        {archived.map((p) => <li key={p.id}>
          {trackerAccess ? <a href={orgProjectHref(organization.slug, p.id)} className="inline-flex items-center gap-1.5 rounded-xl border bg-background px-3 py-2 text-sm no-underline hover:border-ring">
            <Archive aria-hidden="true" className="size-3.5 text-muted-foreground" />{p.name}<span className="sr-only"> (Archived)</span>
          </a> : <span className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm">{p.name}<span className="text-xs text-muted-foreground">Archived</span></span>}
        </li>)}
      </ul>
    </details>}

    {verified && <div id="team" className="scroll-mt-16"><OnboardingTeam organizationSlug={organization.slug} /></div>}
  </div>;
}

function SetupGuide({ setup }: { setup: ReturnType<typeof organizationSetup> }) {
  return <section aria-labelledby="org-setup-title" className="overflow-hidden rounded-2xl border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-primary/5 px-4 py-3 sm:px-5">
      <div className="min-w-0">
        <h2 id="org-setup-title" className="font-semibold">Get to your first report</h2>
        <p className="text-sm text-muted-foreground tabular-nums">{setup.completed} of {setup.total} steps done</p>
      </div>
      {setup.next?.href && <a href={setup.next.href} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground no-underline hover:bg-primary/90">
        Next: {setup.next.label} <ArrowRight aria-hidden="true" className="size-4" /></a>}
    </div>
    <progress className="block h-1 w-full accent-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary" aria-label="Organization setup progress" max={setup.total} value={setup.completed} />
    <ol className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-5">
      {setup.steps.map((step, i) => {
        const current = setup.next?.key === step.key;
        const body = <>
          <span aria-hidden="true" className={cn('grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular-nums',
            step.done ? 'border-primary bg-primary text-primary-foreground' : current ? 'border-primary text-primary' : 'text-muted-foreground')}>
            {step.done ? <Check className="size-3.5" /> : i + 1}
          </span>
          <span className="min-w-0">
            <span className={cn('block text-sm font-medium', step.done && 'text-muted-foreground line-through decoration-muted-foreground/50')}>{step.label}
              <span className="sr-only">{step.done ? ' (done)' : current ? ' (next step)' : ''}</span></span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{step.detail}</span>
          </span>
        </>;
        return <li key={step.key} data-step={step.key} data-state={step.done ? 'done' : current ? 'current' : 'todo'} className={current ? currentBg : 'bg-card'}>
          {step.href && !step.done ? <a href={step.href} className="flex h-full items-start gap-3 p-4 no-underline hover:bg-accent/60">{body}</a>
            : <div className="flex h-full items-start gap-3 p-4">{body}</div>}
        </li>;
      })}
    </ol>
  </section>;
}

function ProjectCard({ slug, project: p, trackerAccess, stats }: { slug: string; project: HomeProject; trackerAccess: boolean; stats: boolean }) {
  const stage = projectStage(slug, p);
  const trend = (p.trend ?? []).filter((t) => t.visibility != null);
  const spark = stats && trend.length > 1 ? <span className="mt-1 shrink-0"><Sparkline width={64} height={26} values={trend.map((t) => t.visibility)} /></span> : null;
  const header = <>
    {trackerAccess && <ProjectIcon project={p} />}
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <span className="block text-base font-semibold">{p.name}</span>
      {p.target_domain && <>{' '}<span className="mt-0.5 block text-sm text-muted-foreground">{p.target_domain}</span></>}
    </span>
  </>;
  return <li className="flex min-w-0 flex-col rounded-2xl border bg-card text-card-foreground shadow-xs transition-colors focus-within:border-ring hover:border-ring">
    {trackerAccess ? <a href={orgProjectHref(slug, p.id)} className="flex items-start gap-3 rounded-t-2xl p-4 pb-3 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      {header}
      {spark}
      <ChevronRight aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-foreground" />
    </a> : <div className="flex items-start gap-3 p-4 pb-3">{header}</div>}
    {stats && <div className="space-y-3 px-4 pb-4">
      {p.kpis?.cells ? <dl className="grid grid-cols-3 gap-2">
        <CardStat label="Visibility" value={pct(p.kpis.visibility)} />
        <CardStat label="Recommended" value={pct(p.kpis.recommended_rate)} />
        <CardStat label="Avg. position" value={p.kpis.avg_position ? `#${p.kpis.avg_position.toFixed(1)}` : '—'} />
      </dl> : <p className="text-sm text-muted-foreground">{p.active_questions ?? p.questions ?? 0} question{(p.active_questions ?? p.questions) === 1 ? '' : 's'} · {p.models ?? 0} model{p.models === 1 ? '' : 's'} · no answers yet</p>}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span data-testid="project-stage" className={cn('inline-flex items-center rounded-full border px-2 py-0.5 font-medium', toneClass[stage.tone])}>{stage.label}</span>
        {p.last_run && <span className="text-muted-foreground">Last run {ago(p.last_run.created_at)}</span>}
        {p.schedule?.freq && p.schedule.freq !== 'off' && <span className="inline-flex items-center gap-1 text-muted-foreground"><CalendarClock aria-hidden="true" className="size-3" />{p.schedule.freq}</span>}
        {(p.open_actions ?? 0) > 0 && <span className="inline-flex items-center gap-1 text-muted-foreground"><ListTodo aria-hidden="true" className="size-3" />{p.open_actions} actions</span>}
      </div>
      {trackerAccess && stage.key !== 'tracking' && <a href={stage.href} className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-primary no-underline hover:underline">
        {stage.action}<span className="sr-only"> for {p.name}</span> <ArrowRight aria-hidden="true" className="size-3.5" /></a>}
    </div>}
  </li>;
}

const CardStat = ({ label, value }: { label: string; value: string }) => <div className="min-w-0">
  <dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd>
</div>;

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'warn' }) {
  return <div className="rounded-2xl border bg-card p-4">
    <div className="text-xs text-muted-foreground">{label}</div>
    <div className={cn('mt-1 text-2xl font-semibold tabular-nums', tone === 'warn' && 'text-warning-foreground')}>{value}</div>
    <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>
  </div>;
}
