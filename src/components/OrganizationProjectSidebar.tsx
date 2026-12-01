'use client';

import { useState } from 'react';
import { LayoutGrid, Plus, Search, UsersRound } from 'lucide-react';
import { ProjectIcon } from './ProjectIcon';
import { SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@coss/ui/components/sidebar';
import { activeOrganizationProjects, filterOrganizationProjects, organizationsHref, organizationTeamHref, orgProjectHref, type SidebarOrganization, type SidebarProject } from '../lib/organizationNavigation';

export function OrganizationProjectSidebar({ organization, projects, activeProject, overview, team, newProjectHref, onNewProject }: {
  organization: SidebarOrganization;
  projects: SidebarProject[];
  activeProject: string | null;
  overview: boolean;
  team?: boolean;
  newProjectHref?: string;
  onNewProject?: () => void;
}) {
  const { isMobile, setOpenMobile } = useSidebar();
  const [query, setQuery] = useState('');
  const activeProjects = activeOrganizationProjects(projects);
  const visible = filterOrganizationProjects(activeProjects, query);
  const overviewHref = organizationsHref(organization.slug);
  const closeOnNavigation = (event: React.MouseEvent) => {
    if (isMobile && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) setOpenMobile(false);
  };
  const createLabel = `New project in ${organization.name}`;

  // Two blocks: the organization's own pages, then its projects (with "New project" at the head of the list).
  return <div role="region" aria-label={`${organization.name} projects`} className="flex min-w-0 flex-col">
    <SidebarGroup>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton isActive={overview} render={<a href={overviewHref} />} aria-current={overview ? 'page' : undefined}
            onClick={closeOnNavigation} tooltip="Organization overview"><LayoutGrid /><span>Organization overview</span></SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton isActive={team} aria-current={team ? 'page' : undefined}
            render={<a href={organizationTeamHref(organization.slug)} />} onClick={closeOnNavigation} tooltip="Team and invitations">
            <UsersRound /><span>Team</span></SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
    <SidebarGroup>
      <SidebarGroupLabel className="justify-between group-data-[collapsible=icon]:hidden">
        <span className="truncate">Projects</span>
        <span className="pl-1 tabular-nums" aria-label={`${activeProjects.length} active projects`}>{activeProjects.length}</span>
      </SidebarGroupLabel>
      <SidebarGroupContent>
        {(activeProjects.length >= 7 || !!query) && <label className="relative mb-2 block group-data-[collapsible=icon]:hidden">
          <Search aria-hidden="true" className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input aria-label={`Search projects in ${organization.name}`} type="search" value={query} onChange={event => setQuery(event.target.value)}
            placeholder="Find a project…" className="h-9 w-full rounded-md border border-input bg-background pl-7 pr-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" />
        </label>}
        <SidebarMenu aria-label="Active projects">
          {visible.map(project => <SidebarMenuItem key={project.id}>
            <SidebarMenuButton isActive={activeProject === project.id} aria-current={activeProject === project.id ? 'page' : undefined}
              render={<a href={orgProjectHref(organization.slug, project.id)} />} onClick={closeOnNavigation} tooltip={project.name}>
              <ProjectIcon project={project} size="small" /><span>{project.name}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>)}
        </SidebarMenu>
        {visible.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden" role="status">
          {activeProjects.length ? 'No projects match your search.' : 'No active projects in this organization yet.'}
        </p>}
        {(newProjectHref || onNewProject) && <SidebarMenu className="mt-1">
          <SidebarMenuItem>
            <SidebarMenuButton render={newProjectHref ? <a href={newProjectHref} /> : undefined} className="text-muted-foreground"
              aria-label={createLabel} tooltip={createLabel} onClick={(event) => {
                closeOnNavigation(event);
                onNewProject?.();
              }}><Plus /><span>New project</span></SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>}
      </SidebarGroupContent>
    </SidebarGroup>
  </div>;
}
