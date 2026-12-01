'use client';

import { Popover } from '@base-ui/react/popover';
import { Building2, Check, ChevronsUpDown, Search, UsersRound } from 'lucide-react';
import { useCallback, useState } from 'react';
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from '@coss/ui/components/sidebar';

import { filterSidebarOrganizations, organizationInitials, organizationsHref, type SidebarOrganization } from '../lib/organizationNavigation';

const SEARCH_THRESHOLD = 5;

function OrganizationMark({ name }: { name?: string }) {
  return <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-xs font-semibold text-primary">
    {name ? organizationInitials(name) : <Building2 className="size-4" />}
  </span>;
}

export function SidebarOrganizations({ organizations, activeSlug, directory }: {
  organizations: SidebarOrganization[];
  activeSlug?: string;
  directory: boolean;
}) {
  const { isMobile, state } = useSidebar();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // Portal inside the mobile sheet so its focus trap still includes the search and links.
  const [mobileContainer, setMobileContainer] = useState<HTMLElement | null>(null);
  const findMobileContainer = useCallback((node: HTMLButtonElement | null) => {
    setMobileContainer(node?.closest<HTMLElement>('[data-mobile="true"][data-sidebar="sidebar"]') ?? null);
  }, []);
  const active = organizations.find(({ slug }) => slug === activeSlug);
  const searchable = organizations.length >= SEARCH_THRESHOLD;
  const visible = filterSidebarOrganizations(organizations, query);

  if (organizations.length === 0) return <SidebarMenuItem>
    <SidebarMenuButton isActive={directory} render={<a href={organizationsHref()} />} tooltip="Organizations">
      <UsersRound /><span>Organizations</span>
    </SidebarMenuButton>
  </SidebarMenuItem>;

  return <SidebarMenuItem>
    <Popover.Root open={open} onOpenChange={(nextOpen) => {
      setOpen(nextOpen);
      if (!nextOpen) setQuery('');
    }}>
      <Popover.Trigger ref={findMobileContainer} aria-label={active ? `Switch organization: ${active.name}` : 'Switch organization'}
        render={<SidebarMenuButton size="lg" className="gap-2 data-popup-open:bg-sidebar-accent group-data-[collapsible=icon]:p-0!" />}>
        <OrganizationMark name={active?.name} />
        <span className="min-w-0 flex-1 text-left group-data-[collapsible=icon]:hidden">
          <span className="block truncate font-semibold" title={active?.name}>{active?.name ?? 'Select an organization'}</span>
          <span className="block truncate text-xs capitalize text-muted-foreground">{active?.role ?? 'Organizations'}</span>
        </span>
        <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden" />
      </Popover.Trigger>
      <Popover.Portal container={isMobile ? mobileContainer : undefined}>
        <Popover.Positioner side={state === 'collapsed' && !isMobile ? 'right' : 'bottom'} align="start" sideOffset={6}
          collisionPadding={12} className="z-[60]">
          <Popover.Popup className="flex max-h-(--available-height) w-[min(18rem,var(--available-width))] flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg outline-none"
            style={isMobile ? { width: 'min(var(--anchor-width), var(--available-width))' } : undefined}>
            <Popover.Title className="px-3 pb-2 pt-3 text-xs font-semibold text-muted-foreground">Switch organization</Popover.Title>
            {searchable && <label className="relative mx-2 mb-2 block">
              <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <span className="sr-only">Search organizations</span>
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search organizations…"
                className="h-10 w-full rounded-md border border-input bg-background pl-8 pr-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" />
            </label>}
            <ul aria-label="Organizations" className="min-h-0 overflow-y-auto overscroll-contain px-1.5">
              {visible.map((org) => <li key={org.slug}>
                <a href={organizationsHref(org.slug)} aria-current={org.slug === active?.slug ? 'page' : undefined}
                  className="flex min-h-11 items-center gap-2 rounded-md px-2 py-1.5 text-sm no-underline hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:bg-accent">
                  <OrganizationMark name={org.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" title={org.name}>{org.name}</span>
                    {org.role && <span className="block text-xs capitalize text-muted-foreground">{org.role}</span>}
                  </span>
                  {org.slug === active?.slug && <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />}
                </a>
              </li>)}
              {visible.length === 0 && <li role="status" className="px-3 py-4 text-center text-sm text-muted-foreground">No organizations match your search.</li>}
            </ul>
            <div className="mt-1 border-t p-1.5">
              <a href="/app" className="flex min-h-10 items-center gap-2 rounded-md px-2 text-sm font-medium no-underline hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                <UsersRound aria-hidden="true" className="size-4" /> View all organizations
              </a>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  </SidebarMenuItem>;
}
