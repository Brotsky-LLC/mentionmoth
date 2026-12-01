import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SidebarProvider } from '@coss/ui/components/sidebar';
import { SidebarOrganizations } from '../../src/components/SidebarOrganizations';
import { activeOrganizationProjects, filterOrganizationProjects, filterSidebarOrganizations, organizationInitials, organizationsHref, orgProjectHref } from '../../src/lib/organizationNavigation';
import { OrganizationDirectory } from '../../src/components/OrganizationDirectory';

test('sidebar identifies the current membership and keeps a link for an empty directory', () => {
  const html = renderToStaticMarkup(<SidebarProvider>
    <SidebarOrganizations directory organizations={[
      { name: 'First team', slug: 'first-team', role: 'member' },
      { name: 'Second team', slug: 'second-team', role: 'owner' },
    ]} activeSlug="second-team" />
  </SidebarProvider>);
  expect(html).toContain('aria-label="Switch organization: Second team"');
  expect(html).toContain('>Second team</span>');
  expect(html).toContain('>owner</span>');
  expect(html).not.toContain('First team');
  const fallback = renderToStaticMarkup(<SidebarProvider><SidebarOrganizations organizations={[]} directory /></SidebarProvider>);
  expect(fallback).toContain('href="/app/organizations"');
  expect(organizationsHref('second-team')).toBe('/app/organizations?org=second-team');
  expect(organizationsHref()).toBe('/app/organizations');
});

test('organization search filters memberships by name or slug without changing their order', () => {
  const organizations = [{ name: 'First team', slug: 'first-team' }, { name: 'Other Team', slug: 'brotsky' }];
  expect(filterSidebarOrganizations(organizations, ' TEAM ')).toEqual(organizations);
  expect(filterSidebarOrganizations(organizations, 'BROTSKY')).toEqual([organizations[1]!]);
  expect(filterSidebarOrganizations(organizations, '  ')).toBe(organizations);
  expect(filterSidebarOrganizations(organizations, 'unrelated')).toEqual([]);
});

test('organization fallback initials use readable name characters', () => {
  expect(organizationInitials(' Brotsky, LLC ')).toBe('BL');
  expect(organizationInitials('MentionMoth')).toBe('ME');
  expect(organizationInitials('Å Équipe')).toBe('ÅÉ');
  expect(organizationInitials('😃')).toBe('?');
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

test('project cards include their domain and icon and preserve the directory access gate', () => {
  const active = { name: 'Brotsky, LLC', slug: 'brotsky', role: 'member' as const };
  const props = { organizations: [active], active, projects: [
    { id: 'prj_WithDomain', name: 'Brotsky Designs', target_domain: 'brotskydesigns.com' },
    { id: 'prj_NoDomain', name: 'Untitled domain', archived_at: '2026-12-01' },
  ], verified: true };
  const href = '/app?org=brotsky#/p/prj_WithDomain';
  const html = renderToStaticMarkup(<OrganizationDirectory {...props} trackerAccess />);
  const anchor = html.match(/<a[^>]*href="[^"]*prj_WithDomain"[^>]*>.*?<\/a>/)?.[0];
  expect(anchor).toContain(href);
  expect(anchor).toContain('Brotsky Designs');
  expect(anchor).toContain('brotskydesigns.com');
  expect(anchor).toContain('/api/projects/prj_WithDomain/icon?site=brotskydesigns.com');
  expect(html).toContain('aria-label="Organization projects"');
  expect(html).toContain('>Archived</span>');
  expect(html.match(/<a[^>]*href="[^"]*prj_NoDomain"[^>]*>.*?<\/a>/)?.[0]).toContain('Untitled domain');

  const readOnly = renderToStaticMarkup(<OrganizationDirectory {...props} trackerAccess={false} />);
  expect(readOnly).toContain('brotskydesigns.com');
  expect(readOnly).not.toContain(href);
  expect(readOnly).not.toContain('/api/projects/prj_WithDomain/icon');
});

test('sidebar filters active project names or websites without leaking archived projects', () => {
  const orbit = { id: 'a', name: 'Orbit', target_domain: 'workspace.example' };
  const scout = { id: 'b', name: 'Scout' };
  const archived = { id: 'c', name: 'Archived Orbit', archived_at: '2026-12-01' };
  const active = activeOrganizationProjects([orbit, scout, archived]);
  expect(active).toEqual([orbit, scout]);
  expect(filterOrganizationProjects(active, ' WORKSPACE.Example ')).toEqual([orbit]);
  expect(filterOrganizationProjects(active, 'scOUT')).toEqual([scout]);
  expect(filterOrganizationProjects(active, 'archived')).toEqual([]);
  expect(filterOrganizationProjects(active, '')).toBe(active);
});
