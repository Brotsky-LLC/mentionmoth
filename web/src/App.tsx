import { useEffect, useState } from 'react';
import { Bell, Boxes, Home as HomeIcon, MessageSquareText, Plus, Settings as SettingsIcon } from 'lucide-react';
import { api, useApi, usePoll } from './lib/api';
import { AppCtx, type ProjectLite, type Status } from './lib/app';
import { useRoute, href } from './lib/router';
import { cn } from './lib/cn';
import { money } from './lib/format';
import { Home } from './pages/Home';
import { ProjectPage } from './pages/Project';
import { Models } from './pages/Models';
import { AppSettings } from './pages/AppSettings';
import { Feedback } from './pages/Feedback';
import { Notifications } from './pages/Notifications';
import { NewProjectModal } from './pages/ProjectSettings';
import { Loading } from './components/ui';

export function App() {
  const route = useRoute();
  const status = useApi<Status>('/status');
  const projects = useApi<ProjectLite[]>('/projects');
  const [newOpen, setNewOpen] = useState(false);
  usePoll(() => status.reload(true), 30000, true);
  useEffect(() => { window.scrollTo(0, 0); }, [route.path.join('/')]);

  const [section, id] = route.path;
  const activeProject = section === 'p' ? Number(id) : null;
  const needsKey = status.data && !status.data.key_configured && section !== 'settings';

  let page;
  if (!status.data && status.loading) page = <Loading />;
  else if (needsKey) page = <AppSettings firstRun />;
  else if (section === 'p' && id) page = <ProjectPage key={id} id={Number(id)} route={route} />;
  else if (section === 'models') page = <Models />;
  else if (section === 'settings') page = <AppSettings />;
  else if (section === 'feedback') page = <Feedback />;
  else if (section === 'notifications') page = <Notifications onRead={() => status.reload(true)} />;
  else page = <Home onNew={() => setNewOpen(true)} />;

  return (
    <AppCtx.Provider value={{ status: status.data, projects: projects.data || [], reloadStatus: () => status.reload(true), reloadProjects: () => projects.reload(true) }}>
      <div className="grid min-h-svh grid-cols-[236px_1fr]">
        <aside className="no-print sticky top-0 flex h-svh flex-col gap-1 bg-sidebar px-3 py-4 text-[#dfe6e1]">
          <a href="#/" className="mb-3 flex items-center gap-2.5 px-2 no-underline">
            <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden><rect width="32" height="32" rx="8" fill="#224f45" /><path d="M9 21l5-10 4 7 2-3 3 6" stroke="#d7f5c8" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <div><div className="text-[14px] font-semibold text-white">Question Tracker</div><div className="text-[11.5px] text-[#93a39a]">LLM answer monitoring</div></div>
          </a>
          <NavLink href="#/" active={!section} icon={<HomeIcon className="size-4" />}>All projects</NavLink>
          <div className="mt-2 flex items-center justify-between px-2 pb-1 pt-2 text-[11px] uppercase tracking-[0.08em] text-[#8b9b92]">
            Projects
            <button onClick={() => setNewOpen(true)} className="rounded p-1 text-[#cfd8d2] hover:bg-[#2f4a40]" title="New project"><Plus className="size-3.5" /></button>
          </div>
          <nav className="flex flex-1 flex-col gap-0.5 overflow-auto">
            {(projects.data || []).map((p) => (
              <a key={p.id} href={href('p', p.id)} className={cn('flex justify-between rounded-md px-2.5 py-1.5 no-underline', activeProject === p.id ? 'bg-[#2f4a40] text-white' : 'text-[#cfd8d2] hover:bg-[#26322d]')}>
                <span className="truncate">{p.name}</span><span className="text-[12px] text-[#84948b]">{p.question_count}</span>
              </a>
            ))}
            {projects.data?.length === 0 && <div className="px-2.5 py-1 text-[12.5px] text-[#84948b]">No projects yet</div>}
          </nav>
          <div className="flex flex-col gap-0.5 border-t border-[#2c3833] pb-14 pt-2.5">
            <NavLink href="#/notifications" active={section === 'notifications'} icon={<Bell className="size-4" />}>
              Alerts {status.data?.unread ? <span className="ml-auto rounded-full bg-[#e2786d] px-1.5 text-[11px] font-semibold text-white">{status.data.unread}</span> : null}
            </NavLink>
            <NavLink href="#/feedback" active={section === 'feedback'} icon={<MessageSquareText className="size-4" />}>Feedback inbox</NavLink>
            <NavLink href="#/models" active={section === 'models'} icon={<Boxes className="size-4" />}>Models</NavLink>
            <NavLink href="#/settings" active={section === 'settings'} icon={<SettingsIcon className="size-4" />}>Settings</NavLink>
            <a href="#/settings" className="px-2.5 pt-1.5 text-[12px] text-[#93a39a] no-underline">
              <span className={cn('mr-1.5 inline-block size-[7px] rounded-full', status.data?.key_configured ? (status.data.key?.error ? 'bg-[#e2786d]' : 'bg-[#7fd49d]') : 'bg-[#e2786d]')} />
              {status.data?.key_configured ? (status.data.key?.error ? 'OpenRouter key error' : 'OpenRouter connected') : 'Add OpenRouter key'}
              {status.data?.key?.usage != null && <div className="pl-3.5">{money(status.data.key.usage)} used{status.data.key.limit ? ` of ${money(status.data.key.limit)}` : ''}</div>}
            </a>
          </div>
        </aside>
        <main className="print-page min-w-0 px-8 pb-16 pt-6">{page}</main>
      </div>
      <NewProjectModal open={newOpen} onClose={() => setNewOpen(false)} onCreated={() => projects.reload(true)} />
    </AppCtx.Provider>
  );
}

function NavLink({ href: h, active, icon, children }: { href: string; active: boolean; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <a href={h} className={cn('flex items-center gap-2 rounded-md px-2.5 py-1.5 no-underline', active ? 'bg-[#2f4a40] text-white' : 'text-[#cfd8d2] hover:bg-[#26322d]')}>
      {icon}{children}
    </a>
  );
}

export { api };
