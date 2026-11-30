import { useLive } from './lib/realtime';
import { MothMark } from './components/MothLogo';
import { AccountButton } from './components/AccountButton';
import { useEffect, useState } from 'react';
import { Bell, Boxes, CreditCard, FolderKanban, Home as HomeIcon, MessageSquareText, Plus, Settings as SettingsIcon, ShieldCheck } from 'lucide-react';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupAction, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger,
} from '@coss/ui/components/sidebar';
import { Separator } from '@coss/ui/components/separator';
import { api, useApi, usePoll } from './lib/api';
import { AppCtx, type ProjectLite, type Status } from './lib/app';
import { useRoute, href } from './lib/router';
import { cn } from './lib/cn';
import { money } from './lib/format';
import { Home } from './views/Home';
import { ProjectPage } from './views/Project';
import { Models } from './views/Models';
import { PlansAndUsage } from './views/PlansAndUsage';
import { AppSettings } from './views/AppSettings';
import { Feedback } from './views/Feedback';
import { Notifications } from './views/Notifications';
import { NewProjectModal } from './views/ProjectSettings';
import { Loading } from './components/ui';

export function App({ admin = false }: { admin?: boolean }) {
  const route = useRoute();
  const status = useApi<Status>('/status');
  const projects = useApi<ProjectLite[]>('/projects');
  const [newOpen, setNewOpen] = useState(false);
  // Unread alerts and the project list update live; the status poll stays as a slow fallback (it also refreshes key info).
  const liveAlerts = useLive('notifications', null, () => status.reload(true));
  useLive('projects', null, () => projects.reload(true));
  usePoll(() => status.reload(true), liveAlerts ? 120000 : 30000, true);
  useEffect(() => { window.scrollTo(0, 0); }, [route.path.join('/')]);
  // #/new opens the new-project dialog over the dashboard (used at the end of first-time setup).
  useEffect(() => { if (route.path[0] === 'new') { setNewOpen(true); location.replace('#/'); } }, [route.path[0]]);

  const [section, id] = route.path;
  const activeProject = section === 'p' ? Number(id) : null;
  const needsKey = status.data && !status.data.key_configured && section !== 'settings' && section !== 'plans';

  let page;
  if (!status.data && status.loading) page = <Loading />;
  else if (needsKey) page = <AppSettings firstRun />;
  else if (section === 'p' && id) page = <ProjectPage key={id} id={Number(id)} route={route} />;
  else if (section === 'models') page = <Models />;
  else if (section === 'settings') page = <AppSettings />;
  else if (section === 'plans') page = <div className="max-w-[1100px]"><PlansAndUsage quota={status.data?.free_quota} /></div>;
  else if (section === 'feedback') page = <Feedback />;
  else if (section === 'notifications') page = <Notifications onRead={() => status.reload(true)} />;
  else page = <Home onNew={() => setNewOpen(true)} />;

  const keyOk = status.data?.key_configured && !status.data.key?.error;
  const heading = section === 'p' ? projects.data?.find((p) => p.id === activeProject)?.name
    : section ? ({ models: 'Models', settings: 'Settings', plans: 'Plans & usage', feedback: 'Feedback inbox', notifications: 'Alerts' } as Record<string, string>)[section] ?? section : 'All projects';

  return (
    <AppCtx.Provider value={{ status: status.data, projects: projects.data || [], reloadStatus: () => status.reload(true), reloadProjects: () => projects.reload(true) }}>
      <SidebarProvider>
        <Sidebar collapsible="icon" className="no-print">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton size="lg" render={<a href="#/" />} tooltip="MentionMoth" className="mm-flap-host">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#543bc4]"><MothMark tone="mono-dark" size={22} title={null} /></span>
                  <span className="grid leading-tight"><span className="font-semibold text-[15px] text-foreground tracking-tight">Mention<b className="font-bold">Moth</b></span><span className="text-muted-foreground text-xs">Know when AI recommends you</span></span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>

          <SidebarContent>
            <SidebarGroup>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive={!section} render={<a href="#/" />} tooltip="All projects"><HomeIcon /><span>All projects</span></SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>
            <SidebarGroup>
              <SidebarGroupLabel>Projects</SidebarGroupLabel>
              <SidebarGroupAction onClick={() => setNewOpen(true)} title="New project"><Plus /><span className="sr-only">New project</span></SidebarGroupAction>
              <SidebarGroupContent>
                <SidebarMenu>
                  {(projects.data || []).map((p) => (
                    <SidebarMenuItem key={p.id}>
                      <SidebarMenuButton isActive={activeProject === p.id} render={<a href={href('p', p.id)} />} tooltip={p.name}>
                        <FolderKanban /><span>{p.name}</span>
                      </SidebarMenuButton>
                      <SidebarMenuBadge>{p.question_count}</SidebarMenuBadge>
                    </SidebarMenuItem>
                  ))}
                  {projects.data?.length === 0 && <div className="px-2 py-1 text-muted-foreground text-xs">No projects yet</div>}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>

          <SidebarFooter className="pb-24">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton isActive={section === 'notifications'} render={<a href="#/notifications" />} tooltip="Alerts"><Bell /><span>Alerts</span></SidebarMenuButton>
                {status.data?.unread ? <SidebarMenuBadge className="bg-destructive text-white">{status.data.unread}</SidebarMenuBadge> : null}
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton isActive={section === 'feedback'} render={<a href="#/feedback" />} tooltip="Feedback inbox"><MessageSquareText /><span>Feedback inbox</span></SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton isActive={section === 'models'} render={<a href="#/models" />} tooltip="Models"><Boxes /><span>Models</span></SidebarMenuButton>
              </SidebarMenuItem>
              {admin && (
                <SidebarMenuItem>
                  <SidebarMenuButton render={<a href="/admin" />} tooltip="Admin"><ShieldCheck /><span>Admin</span></SidebarMenuButton>
                </SidebarMenuItem>
              )}
              <SidebarMenuItem>
                <SidebarMenuButton isActive={section === 'plans'} render={<a href="#/plans" />} tooltip="Plans & usage"><CreditCard /><span>Plans &amp; usage</span></SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton isActive={section === 'settings'} render={<a href="#/settings" />} tooltip="Settings"><SettingsIcon /><span>Settings</span></SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            <a href="#/settings" className="px-2 pt-1 text-muted-foreground text-xs no-underline group-data-[collapsible=icon]:hidden">
              <span className={cn('me-1.5 inline-block size-1.5 rounded-full align-middle', keyOk ? 'bg-success' : 'bg-destructive')} />
              {status.data?.key_configured ? (status.data.key?.error ? 'OpenRouter key error' : 'OpenRouter connected') : 'Add OpenRouter key'}
              {status.data?.key?.usage != null && <div className="ps-3">{money(status.data.key.usage)} used{status.data.key.limit ? ` of ${money(status.data.key.limit)}` : ''}</div>}
            </a>
            <AccountButton />
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>

        <SidebarInset className="min-w-0">
          <header className="no-print sticky top-0 z-10 flex h-12 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur">
            <SidebarTrigger />
            <Separator orientation="vertical" className="h-4" />
            <span className="truncate text-muted-foreground text-sm">{heading}</span>
          </header>
          <main className="print-page min-w-0 px-6 pt-6 pb-16 lg:px-8">{page}</main>
        </SidebarInset>
      </SidebarProvider>
      <NewProjectModal open={newOpen} onClose={() => setNewOpen(false)} onCreated={() => projects.reload(true)} />
    </AppCtx.Provider>
  );
}

export { api };
