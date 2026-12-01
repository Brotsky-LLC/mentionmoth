'use client';

import { UsersRound } from 'lucide-react';
import { SidebarMenuButton, SidebarMenuItem } from '@coss/ui/components/sidebar';

import { organizationsHref, type SidebarOrganization } from '../lib/organizationNavigation';

export function SidebarOrganizations({ organizations, activeSlug, directory }: {
  organizations: SidebarOrganization[];
  activeSlug?: string;
  directory: boolean;
}) {
  const indexLink = <a href={organizationsHref()} />;
  if (organizations.length === 0) return <SidebarMenuItem>
    <SidebarMenuButton isActive={directory} render={indexLink} tooltip="Organizations">
      <UsersRound /><span>Organizations</span>
    </SidebarMenuButton>
  </SidebarMenuItem>;

  return <SidebarMenuItem>
    <div className="mx-2 my-1 group-data-[collapsible=icon]:hidden">
      <label className="mb-1 block text-xs font-medium text-muted-foreground" htmlFor="sidebar-organization">Organization</label>
      <select id="sidebar-organization" aria-label="Switch organization"
        className="w-full rounded-md border border-input bg-sidebar px-2 py-1.5 text-sm text-sidebar-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        value={activeSlug ?? ''} onChange={(event) => {
          if (event.target.value) window.location.assign(organizationsHref(event.target.value));
        }}>
        <option value="" disabled>Choose an organization</option>
        {organizations.map((org) => <option value={org.slug} key={org.slug}>{org.name}</option>)}
      </select>
    </div>
    <SidebarMenuButton isActive={directory} render={indexLink} className="hidden group-data-[collapsible=icon]:flex" tooltip="Organizations">
      <UsersRound /><span>Organizations</span>
    </SidebarMenuButton>
  </SidebarMenuItem>;
}
