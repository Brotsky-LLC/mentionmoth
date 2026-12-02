import { createRoot } from 'react-dom/client';
import { useRoute } from '../../../src/lib/router';
import { SidebarProvider } from '@coss/ui/components/sidebar';
import { AppCtx } from '../../../src/lib/app';
import { AppSettings } from '../../../src/views/AppSettings';
import { OrganizationProjectSidebar } from '../../../src/components/OrganizationProjectSidebar';

// The organization app page with its sidebar and the real Settings view, scoped to a fixture membership.
const slug = new URL(location.href).searchParams.get('org')!;
const organization = { slug, name: slug === 'brotsky' ? 'Brotsky' : 'Other organization', role: 'owner' as const };
const status = { key_configured: true, key_source: 'organization', key_hint: null, key: null, unread: 0 };

function Fixture() {
  const [section, tab] = useRoute().path;
  return <AppCtx.Provider value={{ canViewProviderCosts: false, organization, status, projects: [], reloadStatus: () => {}, reloadProjects: () => {} }}>
    <SidebarProvider>
      <OrganizationProjectSidebar organization={organization} projects={[]} activeProject={null} overview={!section} />
      <main>{section === 'settings' ? <AppSettings tab={tab} /> : <h1>Projects overview</h1>}</main>
    </SidebarProvider>
  </AppCtx.Provider>;
}

createRoot(document.getElementById('fixture')!).render(<Fixture />);
