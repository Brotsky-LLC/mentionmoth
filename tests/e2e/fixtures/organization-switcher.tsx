import { createRoot } from 'react-dom/client';
import { Sidebar, SidebarHeader, SidebarMenu, SidebarProvider, SidebarTrigger } from '../../../src/coss/components/sidebar';
import { SidebarOrganizations } from '../../../src/components/SidebarOrganizations';
import type { SidebarOrganization } from '../../../src/lib/organizationNavigation';

const organizations: SidebarOrganization[] = [
  { name: 'Brotsky, LLC', slug: 'brotsky', role: 'owner' },
  { name: 'MyGuardForce', slug: 'myguardforce', role: 'admin' },
  { name: 'PRLane', slug: 'prlane', role: 'member' },
  { name: 'Starter team', slug: 'starter', role: 'member' },
  { name: 'Another team', slug: 'second-team', role: 'member' },
];

const current = new URLSearchParams(location.search).get('org') ?? 'brotsky';
createRoot(document.getElementById('root')!).render(
  <SidebarProvider>
    <Sidebar collapsible="icon">
      <SidebarHeader><SidebarMenu><SidebarOrganizations organizations={organizations} activeSlug={current} directory /></SidebarMenu></SidebarHeader>
    </Sidebar>
    <main><SidebarTrigger /></main>
  </SidebarProvider>,
);
