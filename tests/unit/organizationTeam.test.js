const { expect, test } = require('bun:test');
const { renderToStaticMarkup } = require('react-dom/server');
const React = require('react');
const { invitationOrigin, inviteTeamMember, loadTeam } = require('../../lib/organizationTeam');
const { OrganizationTeam } = require('../../src/views/OrganizationTeam');

const org = 'org_TeamFixtureA';
const user = 'user_TeamFixtureA';
const session = { orgId: org, userId: user, orgRole: 'org:admin' };
const origin = 'https://pilot.example.test';
const env = { MM_FREE_BYOK_ORG_ID: org, MM_ORG_TEAM_INVITES_ENABLED: 'true', MM_ORG_TEAM_INVITES_ORIGIN: origin };
const body = { orgId: org, email: '  Team@example.test ' };
const input = { origin, env, boundOrg: org, isApproved: async (email) => email === 'team@example.test' };

function fixture({ role = 'org:admin', membershipOrg = org, rosterOrg = org } = {}) {
  const calls = [], creates = [];
  return {
    calls, creates,
    getOrganizationMembershipList(params) {
      calls.push(params);
      if (params.userId) return { totalCount: 1, data: [{ id: 'orgmem_Actor', role,
        organization: { id: membershipOrg, name: 'Team Alpha' }, publicUserData: { userId: user, firstName: 'Alpha' } }] };
      return { totalCount: 18, data: [{ id: 'orgmem_Roster', role: 'org:member', organization: { id: rosterOrg }, privateMetadata: 'not-shared',
        publicUserData: { userId: 'user_Other', firstName: 'Casey', lastName: 'Tester', identifier: 'private@example.test' } }] };
    },
    createOrganizationInvitation(params) {
      creates.push(params);
      return { status: 'pending', emailAddress: params.emailAddress, organizationId: params.organizationId, role: params.role, url: 'private-invite' };
    },
  };
}

test('team only reads the verified active organization, pages the roster and ignores contact details', async () => {
  const client = fixture({ role: 'org:member' });
  const team = await loadTeam(client, session, { offset: 0, boundOrg: org, env });
  expect(client.calls).toEqual([{ organizationId: org, userId: [user], limit: 1 }, { organizationId: org, limit: 15, offset: 0 }]);
  expect(team).toMatchObject({ role: 'org:member', name: 'Team Alpha', memberCount: 18, nextOffset: 15, invitesAvailable: false });
  expect(team.members).toEqual([{ id: 'orgmem_Roster', name: 'Casey Tester', role: 'org:member' }]);
  expect(JSON.stringify(team)).not.toMatch(/not-shared|private@example/);
  await expect(loadTeam(fixture({ membershipOrg: 'org_Wrong' }), session)).rejects.toMatchObject({ status: 403 });
  await expect(loadTeam(fixture({ rosterOrg: 'org_Wrong' }), session)).rejects.toMatchObject({ status: 503 });
  expect((await loadTeam(fixture(), session, { boundOrg: null, env })).invitesAvailable).toBeFalse();
  expect((await loadTeam(fixture(), session, { boundOrg: org, env })).invitesAvailable).toBeTrue();
});

test('invites fail before any write for unbound, production, wrong origin, unapproved, or non-admin callers', async () => {
  const client = fixture({ role: 'org:member' });
  await expect(inviteTeamMember(client, session, body, input)).rejects.toMatchObject({ status: 403 });
  expect(client.creates).toHaveLength(0);
  const admin = fixture();
  for (const override of [
    { origin: 'https://other.example.test' }, { boundOrg: null },
    { env: { ...env, VERCEL_ENV: 'production' } }, { env: { ...env, VERCEL_TARGET_ENV: 'production' } }, { env: { ...env, MM_ORG_TEAM_INVITES_ENABLED: '' } },
    { isApproved: async () => false },
  ]) {
    await expect(inviteTeamMember(admin, session, body, { ...input, ...override })).rejects.toMatchObject({ status: 403 });
  }
  expect(admin.creates).toHaveLength(0);
  expect(invitationOrigin(org, { ...env, MM_ORG_TEAM_INVITES_ORIGIN: 'https://app.mentionmoth.com' })).toBeNull();
  expect(invitationOrigin(org, { ...env, MM_ORG_TEAM_INVITES_ORIGIN: 'https://pilot.example.test/path' })).toBeNull();
});

test('an approved org admin can only invite a member in this same organization', async () => {
  const admin = fixture();
  await expect(inviteTeamMember(admin, session, { ...body, orgId: 'org_Other' }, input)).rejects.toMatchObject({ status: 400 });
  await expect(inviteTeamMember(admin, session, { ...body, role: 'org:admin' }, input)).rejects.toMatchObject({ status: 400 });
  await expect(inviteTeamMember(admin, session, { ...body, email: 'foo@example.test\nbar@example.test' }, input)).rejects.toMatchObject({ status: 400 });
  const out = await inviteTeamMember(admin, session, body, input);
  expect(admin.creates).toEqual([{ organizationId: org, inviterUserId: user, role: 'org:member',
    emailAddress: 'team@example.test', expiresInDays: 7, redirectUrl: origin + '/sign-up' }]);
  expect(out).toEqual({ sent: true, email: 'team@example.test' });
});

test('team view distinguishes member access and only renders the form when enabled', async () => {
  const member = await loadTeam(fixture({ role: 'org:member' }), session, { boundOrg: org, env });
  expect(renderToStaticMarkup(React.createElement(OrganizationTeam, { team: member, offset: 0 })))
    .toContain('Only an organization admin can invite members.');
  const admin = await loadTeam(fixture(), session, { boundOrg: org, env });
  const html = renderToStaticMarkup(React.createElement(OrganizationTeam, { team: admin, offset: 0 }));
  expect(html).toContain('Send member invitation');
  expect(html).toContain('Next members');
  expect(html).not.toContain('private@example.test');
});
