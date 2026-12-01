import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SidebarProvider } from '@coss/ui/components/sidebar';
import { OrganizationTeamPage } from '../../src/components/OrganizationTeamPage';
import { OrganizationProjectSidebar } from '../../src/components/OrganizationProjectSidebar';
import { organizationInScope, organizationTeamHref } from '../../src/lib/organizationNavigation';

const org = { slug: 'brotsky', name: 'Brotsky', role: 'owner' as const };

test('team selects one exact app-owned membership and encodes the route query', () => {
  expect(organizationInScope([org], 'brotsky')).toBe(org);
  for (const requested of [undefined, 'not-a-member', ['brotsky', 'other'], ['brotsky']]) {
    expect(organizationInScope([org], requested)).toBeUndefined();
  }
  expect(organizationTeamHref('team+x&y')).toBe('/app/organizations/team?org=team%2Bx%26y');
});

test('Team takes the sidebar active state and keeps invitations on the dedicated page', () => {
  const sidebar = renderToStaticMarkup(<SidebarProvider>
    <OrganizationProjectSidebar organization={org} projects={[]} activeProject={null} overview={false} team />
  </SidebarProvider>);
  expect(sidebar.match(/<a[^>]*aria-current="page"[^>]*>/g)).toHaveLength(1);
  const team = sidebar.match(/<a[^>]*href="\/app\/organizations\/team\?org=brotsky"[^>]*>/)?.[0];
  expect(team).toContain('aria-current="page"');
  const page = renderToStaticMarkup(<OrganizationTeamPage organization={org} />);
  expect(page).toContain('>Team</h1>');
  expect(page).toContain('href="/app/organizations?org=brotsky"');
  expect(page).toContain('Manage invitation links');
});
