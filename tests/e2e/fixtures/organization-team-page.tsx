import { createRoot } from 'react-dom/client';
import { SidebarProvider } from '@coss/ui/components/sidebar';
import { OrganizationProjectSidebar } from '../../../src/components/OrganizationProjectSidebar';
import { OrganizationTeamPage } from '../../../src/components/OrganizationTeamPage';

const url = new URL(location.href);
const slug = url.searchParams.get('org')!;
const organization = { slug, name: slug === 'brotsky' ? 'Brotsky' : 'Other organization', role: 'owner' as const };
const team = url.pathname === '/app/organizations/team';
createRoot(document.getElementById('fixture')!).render(<SidebarProvider>
  <OrganizationProjectSidebar organization={organization} projects={[]} activeProject={null} overview={!team} team={team} />
  <main>{team ? <OrganizationTeamPage organization={organization} /> : <h1>Projects overview</h1>}</main>
</SidebarProvider>);
