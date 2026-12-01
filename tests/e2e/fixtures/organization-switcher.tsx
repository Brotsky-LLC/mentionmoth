import { useState } from 'react';
import { OrganizationProjectSidebar } from '../../../src/components/OrganizationProjectSidebar';
import { NewProjectModal } from '../../../src/views/ProjectSettings';
import { createRoot } from 'react-dom/client';
import { Sidebar, SidebarContent, SidebarHeader, SidebarMenu, SidebarProvider, SidebarTrigger } from '../../../src/coss/components/sidebar';
import { SidebarOrganizations } from '../../../src/components/SidebarOrganizations';
import type { SidebarOrganization } from '../../../src/lib/organizationNavigation';

const organizations: SidebarOrganization[] = [
  { name: 'Brotsky, LLC', slug: 'brotsky', role: 'owner' },
  { name: 'MyGuardForce', slug: 'myguardforce', role: 'admin' },
  { name: 'PRLane', slug: 'prlane', role: 'member' },
  { name: 'Starter team', slug: 'starter', role: 'member' },
  { name: 'Another team', slug: 'second-team', role: 'member' },
];

const params = new URLSearchParams(location.search);
const current = params.get('org') ?? 'brotsky';
const organization = organizations.find(org => org.slug === current);
const projects = current === 'brotsky' ? [
  { id: 'prj_Brotsky', name: 'Brotsky Designs', target_domain: 'brotskydesigns.com' },
  { id: 'prj_Archive', name: 'Archived fixture', archived_at: '2026-12-01' },
  ...Array.from({ length: 6 }, (_, i) => ({ id: 'prj_Base' + i, name: 'Fixture ' + i })),
] : current === 'myguardforce' ? [{ id: 'prj_Guard', name: 'Guard training' }] : [];

function Fixture() {
  const [newOpen, setNewOpen] = useState(false);
  return <SidebarProvider>
    <Sidebar collapsible="icon">
      <SidebarHeader><SidebarMenu><SidebarOrganizations organizations={organizations} activeSlug={current} directory /></SidebarMenu></SidebarHeader>
      <SidebarContent>{organization && <OrganizationProjectSidebar organization={organization} projects={projects}
        activeProject={params.get('project')} overview={!params.has('project')} onNewProject={() => setNewOpen(true)} />}</SidebarContent>
    </Sidebar>
    <main><SidebarTrigger /></main>
    <NewProjectModal open={newOpen} initialOrgSlug={organization?.slug} onClose={() => setNewOpen(false)} onCreated={() => {}} />
  </SidebarProvider>;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
