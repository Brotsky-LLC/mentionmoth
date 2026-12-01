import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SidebarProvider } from '@coss/ui/components/sidebar';
import { SidebarOrganizations } from '../../src/components/SidebarOrganizations';
import { organizationsHref, orgProjectHref } from '../../src/lib/organizationNavigation';
import { OrganizationDirectory } from '../../src/components/OrganizationDirectory';

test('sidebar shows only supplied organizations and selects the current one', () => {
  const html = renderToStaticMarkup(<SidebarProvider>
    <SidebarOrganizations directory organizations={[
      { name: 'First team', slug: 'first-team' },
      { name: 'Second team', slug: 'second-team' },
    ]} activeSlug="second-team" />
  </SidebarProvider>);
  expect(html).toContain('aria-label="Switch organization"');
  expect(html).toContain('<option value="first-team">First team</option>');
  expect(html).toContain('<option value="second-team" selected="">Second team</option>');
  expect(html).not.toContain('brotsky-llc');
  expect(organizationsHref('second-team')).toBe('/app/organizations?org=second-team');
  expect(organizationsHref()).toBe('/app/organizations');
});

test('app home shows all memberships, and an organization shows links only for its projects', () => {
  const organizations = [
    { name: 'First team', slug: 'first-team', role: 'owner' as const },
    { name: 'Second team', slug: 'second-team', role: 'member' as const },
  ];
  const home = renderToStaticMarkup(<OrganizationDirectory organizations={organizations} projects={[]} verified trackerAccess />);
  expect(home).toContain('Your organizations');
  expect(home).toContain('/app/organizations?org=first-team');
  expect(home).toContain('/app/organizations?org=second-team');
  expect(home).not.toContain('No projects are assigned');
  const selected = renderToStaticMarkup(<OrganizationDirectory organizations={organizations} active={organizations[0]}
    projects={[{ id: 'prj_First123', name: 'Scoped project' }]} verified trackerAccess backLink />);
  expect(selected).toContain('Scoped project');
  expect(selected).not.toContain('Second team');
  expect(selected).toContain(orgProjectHref('first-team', 'prj_First123'));
  expect(selected).toContain('All organizations');
});

test('the project link includes its domain and preserves the directory access gate', () => {
  const active = { name: 'Brotsky, LLC', slug: 'brotsky', role: 'member' as const };
  const props = { organizations: [active], active, projects: [
    { id: 'prj_WithDomain', name: 'Brotsky Designs', target_domain: 'brotskydesigns.com' },
    { id: 'prj_NoDomain', name: 'Untitled domain' },
  ], verified: true };
  const href = '/app?org=brotsky#/p/prj_WithDomain';
  const html = renderToStaticMarkup(<OrganizationDirectory {...props} trackerAccess />);
  const anchor = html.match(/<a[^>]*href="[^"]*prj_WithDomain"[^>]*>.*?<\/a>/)?.[0];
  expect(anchor).toContain(href);
  expect(anchor).toContain('Brotsky Designs');
  expect(anchor).toContain('brotskydesigns.com');
  expect(html.match(/<a[^>]*href="[^"]*prj_NoDomain"[^>]*>.*?<\/a>/)?.[0]).toContain('Untitled domain');

  const readOnly = renderToStaticMarkup(<OrganizationDirectory {...props} trackerAccess={false} />);
  expect(readOnly).toContain('brotskydesigns.com');
  expect(readOnly).not.toContain(href);
});
