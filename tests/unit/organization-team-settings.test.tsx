import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SidebarProvider } from '@coss/ui/components/sidebar';
import { AppCtx } from '../../src/lib/app';
import { AppSettings } from '../../src/views/AppSettings';
import { OrganizationProjectSidebar } from '../../src/components/OrganizationProjectSidebar';
import { organizationInScope, organizationTeamHref, settingsTab } from '../../src/lib/organizationNavigation';
import TeamPage from '../../app/app/organizations/team/page';
import { OrganizationMemberList } from '../../src/components/OrganizationMembers';

const org = { slug: 'brotsky', name: 'Brotsky', role: 'owner' as const };
const status = { key_configured: true, key_source: 'organization', key_hint: null, key: null, unread: 0 };

test('Team links point at the Team tab of the organization settings, with the slug encoded', () => {
  expect(organizationInScope([org], 'brotsky')).toBe(org);
  for (const requested of [undefined, 'not-a-member', ['brotsky', 'other'], ['brotsky']]) {
    expect(organizationInScope([org], requested)).toBeUndefined();
  }
  expect(organizationTeamHref('brotsky')).toBe('/app?org=brotsky#/settings/team');
  expect(organizationTeamHref('team+x&y')).toBe('/app?org=team%2Bx%26y#/settings/team');
});

test('the Team settings tab needs an organization and falls back to general', () => {
  expect(settingsTab('team', true)).toBe('team');
  expect(settingsTab('team', false)).toBe('general');
  for (const tab of [undefined, '', 'general', 'billing']) expect(settingsTab(tab, true)).toBe('general');
});

test('the organization sidebar no longer has its own Team item', () => {
  const sidebar = renderToStaticMarkup(<SidebarProvider>
    <OrganizationProjectSidebar organization={org} projects={[]} activeProject={null} overview />
  </SidebarProvider>);
  expect(sidebar).toContain('Organization overview');
  expect(sidebar).not.toContain('>Team<');
  expect(sidebar).not.toContain('/settings/team');
  expect(sidebar).not.toContain('/app/organizations/team');
});

const settings = (tab: string | undefined, organization?: typeof org) => renderToStaticMarkup(
  <AppCtx.Provider value={{ canViewProviderCosts: false, organization, status, projects: [], reloadStatus: () => {}, reloadProjects: () => {} }}>
    <AppSettings tab={tab} />
  </AppCtx.Provider>);

test('organization settings show General and Team tabs, and the Team tab holds invitations', () => {
  const team = settings('team', org);
  expect(team).toContain('href="#/settings"');
  expect(team).toContain('href="#/settings/team"');
  expect(team).toContain('>Team</h2>');
  expect(team).toContain('Your role: <span class="capitalize">owner</span>');
  expect(team).toContain('Manage invitation links');
  expect(team).toContain('>Members</h2>');
  expect(team).not.toContain('OpenRouter API key');

  const general = settings(undefined, org);
  expect(general).toContain('href="#/settings/team"');
  expect(general).toContain('OpenRouter API key (global)');
  expect(general).not.toContain('Manage invitation links');
});

test('settings outside an organization have no Team tab, even at #/settings/team', () => {
  const html = settings('team');
  expect(html).not.toContain('href="#/settings/team"');
  expect(html).not.toContain('Manage invitation links');
  expect(html).toContain('OpenRouter API key (global)');
});

async function redirectFor(org: string | string[] | undefined) {
  try {
    await TeamPage({ searchParams: Promise.resolve({ org }) });
  } catch (error) {
    return String((error as { digest?: string }).digest);
  }
  throw new Error('expected the old Team route to redirect or 404');
}

test('the old Team page redirects to Settings → Team and 404s without one organization', async () => {
  expect(await redirectFor('aegis')).toContain(';/app?org=aegis#/settings/team;');
  expect(await redirectFor('team+x&y')).toContain(';/app?org=team%2Bx%26y#/settings/team;');
  for (const org of [undefined, '', ['aegis', 'other']]) expect(await redirectFor(org)).toContain('NEXT_HTTP_ERROR_FALLBACK;404');
});

test('the member list shows everyone, marks you, and falls back to email when there is no name', () => {
  const html = renderToStaticMarkup(<OrganizationMemberList roster={{ total: 3, members: [
    { id: 'user_a', role: 'owner', joinedAt: '2026-11-01T00:00:00Z', name: 'Brandon B', email: 'b@example.test', imageUrl: null, self: true },
    { id: 'user_b', role: 'admin', joinedAt: '2026-11-02T00:00:00Z', name: null, email: 'admin@example.test', imageUrl: null },
    { id: 'user_c', role: 'member', joinedAt: '2026-11-03T00:00:00Z', name: null, email: null, imageUrl: null },
  ] }} />);
  expect(html).toContain('Brandon B<span class="font-normal text-muted-foreground"> (you)</span>');
  expect(html).toContain('b@example.test');
  expect(html).toContain('admin@example.test');
  expect(html).toContain('Team member');
  for (const role of ['owner', 'admin', 'member']) expect(html).toContain(`>${role}</p>`);
  expect(html).not.toContain('Showing the first');
});

test('owners get role pickers and Make owner for everyone else; other viewers see roles only', () => {
  const members = [
    { id: 'user_a', role: 'owner' as const, joinedAt: '2026-11-01T00:00:00Z', name: 'Olive Owner', email: null, imageUrl: null, self: true as const },
    { id: 'user_b', role: 'admin' as const, joinedAt: '2026-11-02T00:00:00Z', name: 'Ada Admin', email: null, imageUrl: null },
    { id: 'user_c', role: 'member' as const, joinedAt: '2026-11-03T00:00:00Z', name: 'Max Member', email: null, imageUrl: null },
  ];
  const noop = () => {};
  const owner = renderToStaticMarkup(<OrganizationMemberList roster={{ total: 3, viewerRole: 'owner', members }} onRoleChange={noop} onTransfer={noop} />);
  for (const name of ['Ada Admin', 'Max Member']) {
    expect(owner).toContain(`aria-label="Role for ${name}"`);
    expect(owner).toContain(`aria-label="Make ${name} the owner"`);
  }
  expect(owner).not.toContain('Role for Olive Owner');
  const admin = renderToStaticMarkup(<OrganizationMemberList roster={{ total: 3, viewerRole: 'admin', members }} onRoleChange={noop} onTransfer={noop} />);
  expect(admin).not.toContain('Make ');
  expect(admin).not.toContain('Role for');
});
