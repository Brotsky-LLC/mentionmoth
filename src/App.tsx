import { useRouter } from 'next/navigation';
import { useLive } from './lib/realtime';
import { MothMark } from './components/MothLogo';
import { AccountButton } from './components/AccountButton';
import { ThemeToggle } from './components/ThemeToggle';
import { useEffect, useState, type ReactNode } from 'react';
import { Bell, Boxes, Home as HomeIcon, MessageSquareText, Plus, Settings as SettingsIcon, ShieldCheck } from 'lucide-react';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupAction, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarSeparator,
  SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger,
} from '@coss/ui/components/sidebar';
import { Separator } from '@coss/ui/components/separator';
import { api, useApi, usePoll } from './lib/api';
import { ProjectIcon } from './components/ProjectIcon';
import { AppCtx, type ProjectLite, type Status } from './lib/app';
import { useRoute, href } from './lib/router';
import { cn } from './lib/cn';
import { organizationBalanceLabel } from './lib/usageDisplay';
import { Home } from './views/Home';
import { ProjectPage } from './views/Project';
import { Models } from './views/Models';
import { billingClient, extensionPages, hasFeature } from './extensions';
import { canManageBilling } from './lib/billingAccess';
import { AppSettings } from './views/AppSettings';
import { Feedback } from './views/Feedback';
import { Notifications } from './views/Notifications';
import { NewProjectModal } from './views/ProjectSettings';
import { Loading } from './components/ui';
import { SidebarOrganizations } from './components/SidebarOrganizations';
import { OrganizationProjectSidebar } from './components/OrganizationProjectSidebar';
import { organizationsHref, orgAppHref, type SidebarOrganization, type SidebarProject } from './lib/organizationNavigation';

export type AppProps = {
  admin?: boolean;
  organizations?: SidebarOrganization[];
  directory?: { activeSlug?: string; trackerAccess: boolean; projects: SidebarProject[] };
  scope?: { slug: string; projects: SidebarProject[] };
  organizationHome?: ReactNode;
  children?: ReactNode;
};

export function App({ admin = false, organizations, directory, scope, organizationHome, children }: AppProps) {
  const route = useRoute();
  const router = useRouter();
  const trackerAccess = directory?.trackerAccess ?? true;
  const orgNavigation = organizations !== undefined && (!directory || directory.trackerAccess);
  const scopedSlug = directory?.activeSlug ?? scope?.slug;
  const activeOrganization = organizations?.find(org => org.slug === scopedSlug);
  const scopedProjects = directory?.projects ?? scope?.projects ?? [];
  const appLink = scopedSlug ? orgAppHref(scopedSlug) : directory ? '/app' : '';
  const homeLink = orgNavigation ? '/app' : appLink + '#/';
  const status = useApi<Status>(trackerAccess ? '/status' : null);
  const projects = useApi<ProjectLite[]>(trackerAccess && !directory && organizations === undefined ? '/projects' : null);
  const [newOpen, setNewOpen] = useState(false);
  const reloadProjectNavigation = () => scopedSlug ? router.refresh() : projects.reload(true);
  // Unread alerts and the project list update live; the status poll stays as a slow fallback (it also refreshes key info).
  const liveAlerts = useLive('notifications', null, () => status.reload(true), trackerAccess);
  useLive('projects', null, () => projects.reload(true), trackerAccess && !directory && organizations === undefined);
  usePoll(() => status.reload(true), liveAlerts ? 120000 : 30000, trackerAccess);
  useEffect(() => { window.scrollTo(0, 0); }, [route.path.join('/')]);
  // Links from before prefixed ids (#/p/1/runs/42, old bookmarks and alerts): swap in the new ids once.
  useEffect(() => {
    if (directory || !/(^|\/)(p|runs|q|a|actions)\/\d+(\/|$)/.test(route.path.join('/'))) return;
    api<{ path: string }>(`/legacy-path?path=${encodeURIComponent(location.hash)}`).then((r) => { if (r.path !== location.hash) location.replace(r.path); }).catch(() => {});
  }, [route.path.join('/')]);
  useEffect(() => { const f = () => projects.reload(true); window.addEventListener('mm:projects-changed', f); return () => window.removeEventListener('mm:projects-changed', f); }, []);
  // #/new opens the new-project dialog over the dashboard (used at the end of first-time setup).
  useEffect(() => { if (!directory && route.path[0] === 'new' && (organizations === undefined || activeOrganization)) { setNewOpen(true); location.replace('#/'); } }, [route.path[0], Boolean(activeOrganization), directory, organizations === undefined]);

  const [section, id] = directory ? [] : route.path;
  const activeProject = section === 'p' ? id : null;
  // Pages added by the billing provider (src/extensions), such as Plans & usage.
  // Billing pages are for owners and admins only: members get no link, and the URL falls back to the dashboard.
  const addedPages = extensionPages(status.data).filter((p) => !p.billing || canManageBilling(activeOrganization?.role));
  const addedPage = addedPages.find((p) => p.section === section);
  const needsKey = status.data && !status.data.key_configured && section !== 'settings' && !addedPage?.allowWithoutKey;

  let page;
  if (directory) page = children;
  else if (!section && organizationHome) page = organizationHome;
  else if (!status.data && status.loading) page = <Loading />;
  else if (needsKey) page = <AppSettings firstRun />;
  else if (section === 'p' && id && scope && !scopedProjects.some(project => project.id === id)) page = <div className="rounded-xl border bg-card p-5">
    <h2 className="text-lg font-semibold">Project not found in this organization</h2>
    <p className="mt-2 text-sm text-muted-foreground">It may have moved, or you no longer have access to it.</p>
    <a href={orgAppHref(scope.slug)} className="mt-3 inline-block text-sm underline">Back to organization projects</a>
  </div>;
  else if (section === 'p' && id) page = <ProjectPage key={id} id={id} route={route} admin={admin} />;
  else if (section === 'models') page = <Models />;
  else if (section === 'settings') page = <AppSettings tab={id} />;
  else if (addedPage) page = addedPage.render({ organization: activeOrganization, status: status.data });
  else if (section === 'feedback') page = <Feedback />;
  else if (section === 'notifications') page = <Notifications onRead={() => status.reload(true)} />;
  else page = <Home onNew={() => setNewOpen(true)} />;

  const canViewProviderCosts = admin && status.data?.can_view_provider_costs === true;
  const balanceSection = hasFeature(status.data, 'creditBalance') && addedPages.some((p) => p.section === billingClient().creditBalanceSection)
    ? billingClient().creditBalanceSection : null;
  const heading = directory ? (activeOrganization ? 'Overview' : 'Organizations') : section === 'p' ? (scopedProjects.find((p) => p.id === activeProject)?.name ?? projects.data?.find((p) => p.id === activeProject)?.name ?? 'Project')
    : section ? ({ models: 'Models', settings: 'Settings', feedback: 'Feedback inbox', notifications: 'Alerts' } as Record<string, string>)[section] ?? addedPage?.label ?? section
    : activeOrganization ? 'Overview' : (orgNavigation ? 'Your organizations' : 'All projects');

  return (
    <AppCtx.Provider value={{ canViewProviderCosts, organization: activeOrganization, status: status.data, projects: projects.data || [], reloadStatus: () => status.reload(true), reloadProjects: reloadProjectNavigation,
      projectOrganization: activeOrganization && scopedProjects.some(p => p.id === activeProject) ? activeOrganization : undefined,
      transferDestinations: organizations?.filter(org => org.role === 'owner' && org.slug !== scopedSlug) }}>
      <SidebarProvider>
        <Sidebar collapsible="icon" className="no-print">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton size="lg" render={<a href={homeLink} />} tooltip="MentionMoth" className="mm-flap-host">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#543bc4]"><MothMark tone="mono-dark" size={22} title={null} /></span>
                  <span className="grid leading-tight"><span className="font-semibold text-[15px] text-foreground tracking-tight">Mention<b className="font-bold">Moth</b></span><span className="text-muted-foreground text-xs">Know when AI recommends you</span></span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {organizations !== undefined && <SidebarOrganizations organizations={organizations} activeSlug={scopedSlug} directory={!!directory} />}
            </SidebarMenu>
          </SidebarHeader>

          <SidebarContent>
            {/* The switcher above links to every organization (or to the directory when you have none). */}
            {!activeOrganization && !(organizations && organizations.length === 0) && <SidebarGroup>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive={!directory && !section} render={<a href={homeLink} />} tooltip={orgNavigation ? "All organizations" : "All projects"}><HomeIcon /><span>{orgNavigation ? "All organizations" : "All projects"}</span></SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>}
            {activeOrganization ? <OrganizationProjectSidebar key={activeOrganization.slug} organization={activeOrganization}
              projects={scopedProjects} activeProject={activeProject} overview={!!directory || !section}
              newProjectHref={trackerAccess && directory ? orgAppHref(activeOrganization.slug, 'new') : undefined}
              onNewProject={trackerAccess && !directory ? () => setNewOpen(true) : undefined}
            /> : organizations === undefined && <SidebarGroup>
              <SidebarGroupLabel>Projects</SidebarGroupLabel>
              {trackerAccess && <SidebarGroupAction onClick={() => setNewOpen(true)} title="New project"><Plus /><span className="sr-only">New project</span></SidebarGroupAction>}
              <SidebarGroupContent>
                <SidebarMenu>
                  <SortableProjects projects={(projects.data || []).filter((p) => !p.archived_at)} active={activeProject}
                    onReordered={(order) => { projects.setData((l) => order.map((id) => (l || []).find((p) => p.id === id)!).concat((l || []).filter((p) => p.archived_at))); }}
                    onSaved={() => projects.reload(true)} />
                  {!(projects.data || []).some((p) => !p.archived_at) && <div className="px-2 py-1 text-muted-foreground text-xs">No projects yet</div>}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>}
          </SidebarContent>

          <SidebarFooter className="pb-24">
            <SidebarGroupLabel className="px-2">Workspace</SidebarGroupLabel>
            <SidebarMenu aria-label="Workspace">
              <SidebarMenuItem>
                <SidebarMenuButton isActive={section === 'notifications'} render={<a href={appLink + "#/notifications"} />} tooltip="Alerts"><Bell /><span>Alerts</span></SidebarMenuButton>
                {status.data?.unread ? <SidebarMenuBadge className="bg-destructive text-white">{status.data.unread}</SidebarMenuBadge> : null}
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton isActive={section === 'feedback'} render={<a href={appLink + "#/feedback"} />} tooltip="Feedback inbox"><MessageSquareText /><span>Feedback inbox</span></SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton isActive={section === 'models'} render={<a href={appLink + "#/models"} />} tooltip="Models"><Boxes /><span>Models</span></SidebarMenuButton>
              </SidebarMenuItem>
              {addedPages.map(({ section: added, label, icon: Icon }) => (
                <SidebarMenuItem key={added}>
                  <SidebarMenuButton isActive={section === added} render={<a href={appLink + '#/' + added} />} tooltip={label}><Icon /><span>{label}</span></SidebarMenuButton>
                </SidebarMenuItem>
              ))}
              <SidebarMenuItem>
                <SidebarMenuButton isActive={section === 'settings'} render={<a href={appLink + "#/settings"} />} tooltip="Settings"><SettingsIcon /><span>Settings</span></SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            {!directory && balanceSection && <a href={appLink + '#/' + balanceSection} aria-label="Organization credit balance" className="px-2 pt-1 text-muted-foreground text-xs no-underline group-data-[collapsible=icon]:hidden">
              <span className="block font-medium text-foreground">Organization credits</span>
              <span className="block tabular-nums">{organizationBalanceLabel(status.data?.org_check_credit_balance ?? activeOrganization?.usage?.credits)}</span>
            </a>}
            {/* Platform admin is MentionMoth-wide, not part of this organization's workspace, so it sits apart, next to the account. */}
            {admin && <>
              <SidebarSeparator className="mx-0 my-1" />
              <SidebarMenu aria-label="Platform">
                <SidebarMenuItem>
                  <SidebarMenuButton render={<a href="/admin" />} tooltip="Admin console (all of MentionMoth)" className="text-muted-foreground">
                    <ShieldCheck /><span>Admin console</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </>}
            <AccountButton />
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>

        <SidebarInset className="min-w-0">
          <header className="no-print sticky top-0 z-10 flex h-12 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur">
            <SidebarTrigger />
            <Separator orientation="vertical" className="h-4" />
            {activeOrganization && <>
              <a href={organizationsHref(activeOrganization.slug)} className="max-w-[36%] shrink-0 truncate text-sm text-muted-foreground hover:underline">{activeOrganization.name}</a>
              <span aria-hidden="true" className="text-muted-foreground">/</span>
            </>}
            <span className="truncate text-muted-foreground text-sm">{heading}</span>
            <ThemeToggle className="ms-auto" />
          </header>
          <main className="print-page min-w-0 px-6 pt-6 pb-16 lg:px-8">{page}</main>
        </SidebarInset>
      </SidebarProvider>
      <NewProjectModal key={scopedSlug ?? "unscoped"} open={newOpen && (organizations === undefined || !!activeOrganization)} initialOrgSlug={scopedSlug} onClose={() => setNewOpen(false)} onCreated={reloadProjectNavigation} />
    </AppCtx.Provider>
  );
}

export { api };

/**
 * Sidebar projects you can reorder: drag one onto another, or focus one and press Alt+↑ / Alt+↓.
 * The new order shows at once and is saved with PUT /api/projects/order.
 */
function SortableProjects({ projects, active, onReordered, onSaved }: {
  projects: ProjectLite[]; active: string | null; onReordered: (ids: string[]) => void; onSaved: () => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const ids = projects.map((p) => p.id);
  const move = async (id: string, to: number) => {
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    const next = [...ids];
    next.splice(to, 0, ...next.splice(from, 1));
    onReordered(next);
    setAnnounce(`${projects[from].name} moved to position ${to + 1} of ${ids.length}`);
    try { await api('/projects/order', { method: 'PUT', body: { ids: next } }); } finally { onSaved(); }
  };
  return (
    <>
      {projects.map((p, i) => (
        <SidebarMenuItem key={p.id} draggable data-testid="sidebar-project"
          onDragStart={(e) => { setDragId(p.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(p.id)); }}
          onDragOver={(e) => { if (dragId == null) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOverId(p.id); }}
          onDragLeave={() => setOverId((o) => (o === p.id ? null : o))}
          onDrop={(e) => { e.preventDefault(); if (dragId != null) move(dragId, i); setDragId(null); setOverId(null); }}
          onDragEnd={() => { setDragId(null); setOverId(null); }}
          className={cn('rounded-md', dragId === p.id && 'opacity-50', overId === p.id && dragId !== p.id && 'ring-2 ring-primary/60')}>
          <SidebarMenuButton isActive={active === p.id} tooltip={p.name}
            render={<a href={href('p', p.id)} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" title={`${p.name} (drag, or Alt+↑/↓, to reorder)`}
              onKeyDown={(e) => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(p.id, i + (e.key === 'ArrowUp' ? -1 : 1)).then(() => (document.querySelector(`[data-project-link="${p.id}"]`) as HTMLElement | null)?.focus()); } }}
              data-project-link={p.id} />}>
            <ProjectIcon project={p} size="small" /><span data-testid="sidebar-project-name">{p.name}</span>
          </SidebarMenuButton>
          <SidebarMenuBadge>{p.question_count}</SidebarMenuBadge>
        </SidebarMenuItem>
      ))}
      <span className="sr-only" aria-live="polite">{announce}</span>
    </>
  );
}
