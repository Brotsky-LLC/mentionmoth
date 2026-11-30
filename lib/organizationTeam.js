const fail = (status, message) => Object.assign(new Error(message), { status });
const orgId = (id) => typeof id === 'string' && /^org_[a-zA-Z0-9]{1,100}$/.test(id);
const userId = (id) => typeof id === 'string' && /^user_[a-zA-Z0-9]{1,100}$/.test(id);

function invitationOrigin(org, env = process.env) {
  if (env.MM_ORG_TEAM_INVITES_ENABLED !== 'true' || [env.VERCEL_ENV, env.VERCEL_TARGET_ENV].includes('production')
      || !orgId(org) || org !== env.MM_FREE_BYOK_ORG_ID) return null;
  try {
    const url = new URL(env.MM_ORG_TEAM_INVITES_ORIGIN);
    const publicHosts = ['app.mentionmoth.com', 'mentionmoth.com', 'www.mentionmoth.com'];
    if (url.protocol !== 'https:' || url.href !== url.origin + '/' || publicHosts.includes(url.hostname)) return null;
    return url.origin;
  } catch { return null; }
}

async function verifiedMembership(directory, session) {
  if (!userId(session?.userId)) throw fail(401, 'Sign in to see your organization.');
  if (!orgId(session.orgId)) throw fail(403, 'Select an organization.');
  let result;
  try {
    result = await directory.getOrganizationMembershipList({ organizationId: session.orgId, userId: [session.userId], limit: 1 });
  } catch { throw fail(503, 'Could not verify your Clerk organization membership.'); }
  const member = result?.data?.[0];
  if (result?.totalCount !== 1 || !Array.isArray(result.data) || result.data.length !== 1 || member?.organization?.id !== session.orgId
      || member.publicUserData?.userId !== session.userId) throw fail(403, 'Your active organization membership could not be verified.');
  return member;
}

/** @param {{offset?: number, boundOrg?: string | null, env?: Record<string, string | undefined>}} options */
async function loadTeam(directory, session, options = {}) {
  const { offset = 0, boundOrg = null, env = process.env } = options;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 99999) throw fail(400, 'Invalid team page.');
  const membership = await verifiedMembership(directory, session);
  let team;
  try { team = await directory.getOrganizationMembershipList({ organizationId: session.orgId, limit: 15, offset }); }
  catch { throw fail(503, 'Could not load the organization team.'); }
  if (!Array.isArray(team?.data) || !Number.isSafeInteger(team.totalCount) || team.totalCount < 0
      || team.data.some((member) => member.organization?.id !== session.orgId)) throw fail(503, 'Could not verify the organization team.');
  return {
    id: membership.organization.id,
    name: membership.organization.name,
    role: membership.role,
    memberCount: team.totalCount,
    nextOffset: offset + 15 < team.totalCount ? offset + 15 : null,
    members: team.data.map(({ id, role, publicUserData }) => ({
      id, role,
      name: [publicUserData?.firstName, publicUserData?.lastName].filter(Boolean).join(' ') || 'Team member',
      ...(publicUserData?.userId === session.userId && { self: true }),
    })),
    invitesAvailable: boundOrg === session.orgId && membership.role === 'org:admin' && !!invitationOrigin(session.orgId, env),
  };
}

function validInvitation(body, org) {
  if (!body || Object.keys(body).length !== 2 || body.orgId !== org || typeof body.email !== 'string') {
    throw fail(400, 'Select this organization and enter one team member email.');
  }
  const email = body.email.trim().toLowerCase();
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) {
    throw fail(400, 'Enter one valid email address.');
  }
  return email;
}

async function inviteTeamMember(directory, session, body, { origin, boundOrg, isApproved, env = process.env }) {
  if (!userId(session?.userId)) throw fail(401, 'Sign in to invite a team member.');
  const allowedOrigin = invitationOrigin(session.orgId, env);
  if (!allowedOrigin || boundOrg !== session.orgId || origin !== allowedOrigin) throw fail(403, 'Team invitations aren’t enabled on this deployment.');
  const membership = await verifiedMembership(directory, session);
  if (membership.role !== 'org:admin') throw fail(403, 'Only an organization admin may invite members.');
  const emailAddress = validInvitation(body, session.orgId);
  if (!await isApproved(emailAddress)) throw fail(403, 'This address is not approved for MentionMoth. Ask a platform admin to verify access first.');
  try {
    const invite = await directory.createOrganizationInvitation({
      organizationId: session.orgId, inviterUserId: session.userId, role: 'org:member',
      emailAddress, expiresInDays: 7, redirectUrl: allowedOrigin + '/sign-up',
    });
    if (invite?.organizationId !== session.orgId || invite.role !== 'org:member' || invite.status !== 'pending'
        || invite.emailAddress?.toLowerCase() !== emailAddress) throw fail(502, 'Could not verify the invitation. Check Clerk before retrying.');
  } catch (error) {
    if (error.status === 409 || error.status === 422) throw fail(409, 'Clerk could not create this invitation. Check if the person is already a member or has a pending invitation.');
    if (error.status === 429) throw fail(429, 'Clerk’s invitation limit was reached. Try again later.');
    throw fail(502, 'Could not verify the invitation. Check Clerk before retrying.');
  }
  return { sent: true, email: emailAddress };
}

module.exports = { invitationOrigin, loadTeam, inviteTeamMember };
