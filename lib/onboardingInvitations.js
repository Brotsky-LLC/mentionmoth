const { createHash, randomBytes, randomUUID } = require('node:crypto');

const PAGE_SIZE = 25;
const HOUR_LIMIT = 12;
const ACTIVE_LIMIT = 25;
const RESEND_LIMIT = 5;
const RESEND_COOLDOWN_MINUTES = 10;
const SECRET = /^[A-Za-z0-9_-]{43}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const USER = /^user_[A-Za-z0-9_]{1,120}$/;
const digest = (text) => createHash('sha256').update(text).digest('hex');
const invalid = (status, message) => Object.assign(new Error(message), { name: 'InvitationError', status });
const recipientMismatch = () => invalid(403, 'This link is for a different email. Switch to the invited account in another tab, then return here and reload this page.');
const states = `CASE WHEN accepted_at IS NOT NULL THEN 'accepted' WHEN revoked_at IS NOT NULL THEN 'revoked'
  WHEN expires_at <= now() THEN 'expired' ELSE 'pending' END`;
const projection = `id, email, to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "expiresAt", ${states} AS status`;

function normalizeInviteEmail(input) {
  if (typeof input !== 'string' || input.length > 260) return null;
  const email = input.trim().toLowerCase();
  const [local, domain] = email.split('@');
  if (email.length > 254 || email.split('@').length !== 2 || !local ||
    local.length > 64 || !/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local) ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain)) return null;
  return email;
}
function requireActor(actor) {
  if (!actor || typeof actor.userId !== 'string' || !USER.test(actor.userId)) throw invalid(401, 'Sign in to use organization invitations.');
  return actor.userId;
}
function checkSlug(slug) {
  if (typeof slug !== 'string' || slug.length > 63 || !SLUG.test(slug)) throw invalid(400, 'Choose a valid organization.');
}
async function scopedOrg(db, actor, slug) {
  const memberId = requireActor(actor);
  checkSlug(slug);
  // Scope the lookup to membership before taking a lock. Check the role again
  // under that lock so a concurrent role removal cannot authorize a write.
  const organization = await db.prepare(`SELECT o.id, o.slug, o.name, o.blocked_at, o.archived_at FROM owned_organizations o
    JOIN owned_organization_members m ON m.organization_id=o.id
    WHERE o.slug=? AND m.auth_user_id=? FOR NO KEY UPDATE OF o`).get(slug, memberId);
  if (!organization || organization.archived_at) throw invalid(404, 'Organization not found.');
  if (organization.blocked_at) throw invalid(403, 'This organization is blocked. Contact MentionMoth support.');
  delete organization.blocked_at; delete organization.archived_at;
  const member = await db.prepare('SELECT role FROM owned_organization_members WHERE organization_id=? AND auth_user_id=? FOR SHARE')
    .get(organization.id, memberId);
  if (!member) throw invalid(404, 'Organization not found.');
  return { ...organization, canManage: member.role === 'owner' || member.role === 'admin', role: member.role, memberId };
}
function manager(org) {
  if (!org.canManage) throw invalid(403, 'Only organization owners and admins can manage invitation links.');
}

async function listOnboardingInvitations(db, actor, slug, offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000 || offset % PAGE_SIZE !== 0) throw invalid(400, 'Invalid invitation page.');
  return db.tx(async () => {
    const org = await scopedOrg(db, actor, slug);
    if (!org.canManage) return { canManage: false, invitations: [], nextOffset: null };
    const rows = await db.prepare(`SELECT ${projection} FROM owned_organization_invitations
      WHERE organization_id=? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(org.id, PAGE_SIZE + 1, offset);
    return { canManage: true, invitations: rows.slice(0, PAGE_SIZE), nextOffset: rows.length > PAGE_SIZE && offset < 1000 ? offset + PAGE_SIZE : null };
  });
}
// Everyone in the organization, for Settings → Team. Any member may see who else belongs.
// Names and emails come from the app's sign-in records (members.clerk_user_id); someone
// with several verified emails shows once, with the email they signed in with most recently.
const MEMBER_LIMIT = 500;
async function listOrganizationMembers(db, actor, slug) {
  return db.tx(async () => {
    const org = await scopedOrg(db, actor, slug);
    const rows = await db.prepare(`SELECT m.auth_user_id AS "userId", m.role,
        to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "joinedAt",
        p.name, p.email, p.image_url AS "imageUrl"
      FROM owned_organization_members m
      LEFT JOIN LATERAL (SELECT name, email, image_url FROM members WHERE clerk_user_id=m.auth_user_id
        ORDER BY last_seen_at DESC NULLS LAST, created_at DESC LIMIT 1) p ON true
      WHERE m.organization_id=?
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, m.created_at, m.auth_user_id
      LIMIT ?`).all(org.id, MEMBER_LIMIT + 1);
    const { total } = await db.prepare('SELECT count(*)::int AS total FROM owned_organization_members WHERE organization_id=?').get(org.id);
    return {
      total: Number(total),
      viewerRole: org.role,
      members: rows.slice(0, MEMBER_LIMIT).map(({ userId, ...row }) => ({
        id: userId, role: row.role, joinedAt: row.joinedAt,
        name: row.name || null, email: row.email || null, imageUrl: row.imageUrl || null,
        ...(userId === org.memberId && { self: true }),
      })),
    };
  });
}
async function createOnboardingInvitation(db, actor, slug, address) {
  const email = normalizeInviteEmail(address);
  if (!email) throw invalid(400, 'Enter one valid email address.');
  return db.tx(async () => {
    const org = await scopedOrg(db, actor, slug);
    manager(org);
    if (await db.prepare(`SELECT id FROM owned_organization_invitations WHERE organization_id=? AND email=?
      AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()`).get(org.id, email)) {
      throw invalid(409, 'This email already has a pending link. Revoke it first if you need a fresh link.');
    }
    const counts = await db.prepare(`SELECT
        count(*) FILTER (WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()) AS active,
        count(*) FILTER (WHERE created_at > now() - interval '1 hour' OR resent_at > now() - interval '1 hour') AS recent
      FROM owned_organization_invitations WHERE organization_id=?`).get(org.id);
    if (Number(counts.active) >= ACTIVE_LIMIT) throw invalid(429, 'This organization has 25 pending links. Revoke an unused invitation before creating another.');
    if (Number(counts.recent) >= HOUR_LIMIT) throw invalid(429, 'This organization has reached its hourly invitation limit. Try again later.');
    const secret = randomBytes(32).toString('base64url');
    const invitation = await db.prepare(`INSERT INTO owned_organization_invitations (id, organization_id, email, secret_hash, invited_by)
      VALUES (?,?,?,?,?) RETURNING ${projection}`).get(randomUUID(), org.id, email, digest(secret), org.memberId);
    return { invitation, secret, organizationName: org.name };
  });
}
async function revokeOnboardingInvitation(db, actor, slug, invitationId) {
  if (typeof invitationId !== 'string' || !UUID.test(invitationId)) throw invalid(400, 'Choose a valid invitation.');
  return db.tx(async () => {
    const org = await scopedOrg(db, actor, slug);
    manager(org);
    const row = await db.prepare(`UPDATE owned_organization_invitations SET revoked_at=now()
      WHERE id=? AND organization_id=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
      RETURNING id`).get(invitationId, org.id);
    if (!row) throw invalid(409, 'That invitation is not pending. Refresh the list and try again.');
    return { revoked: true };
  });
}
// Secrets are stored only as hashes, so a resend issues a fresh link (the old one stops working)
// and restarts the 7 days. Limited per invitation and against the organization's hourly limit.
async function resendOnboardingInvitation(db, actor, slug, invitationId) {
  if (typeof invitationId !== 'string' || !UUID.test(invitationId)) throw invalid(400, 'Choose a valid invitation.');
  return db.tx(async () => {
    const org = await scopedOrg(db, actor, slug);
    manager(org);
    const row = await db.prepare(`SELECT resend_count AS "resendCount",
        coalesce(resent_at, created_at) > now() - make_interval(mins => ?) AS "coolingDown"
      FROM owned_organization_invitations
      WHERE id=? AND organization_id=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
      FOR UPDATE`).get(RESEND_COOLDOWN_MINUTES, invitationId, org.id);
    if (!row) throw invalid(409, 'That invitation is not pending. Refresh the list and try again.');
    if (row.resendCount >= RESEND_LIMIT) throw invalid(429, 'This invitation has been resent 5 times. Revoke it and create a new one if needed.');
    if (row.coolingDown) throw invalid(429, `This invitation was sent less than ${RESEND_COOLDOWN_MINUTES} minutes ago. Try again shortly.`);
    const { recent } = await db.prepare(`SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour'
        OR resent_at > now() - interval '1 hour') AS recent FROM owned_organization_invitations WHERE organization_id=?`).get(org.id);
    if (Number(recent) >= HOUR_LIMIT) throw invalid(429, 'This organization has reached its hourly invitation limit. Try again later.');
    const secret = randomBytes(32).toString('base64url');
    const invitation = await db.prepare(`UPDATE owned_organization_invitations
      SET secret_hash=?, resent_at=now(), resend_count=resend_count+1, expires_at=now() + interval '7 days'
      WHERE id=? RETURNING ${projection}, resend_count AS "resendCount"`).get(digest(secret), invitationId);
    const { resendCount, ...rest } = invitation;
    return { invitation: rest, secret, organizationName: org.name, sendNumber: resendCount };
  });
}
async function acceptOnboardingInvitation(db, actor, secret) {
  const userId = requireActor(actor);
  if (typeof secret !== 'string' || !SECRET.test(secret)) throw invalid(400, 'This invitation link is incomplete. Ask your teammate for a new one.');
  const emails = new Set((Array.isArray(actor.verifiedEmails) ? actor.verifiedEmails : []).map(normalizeInviteEmail));
  return db.tx(async () => {
    const invitation = await db.prepare(`SELECT i.id, i.organization_id, i.email, i.accepted_by,
      i.revoked_at IS NOT NULL AS revoked, i.expires_at <= now() AS expired, o.slug
      FROM owned_organization_invitations i JOIN owned_organizations o ON o.id=i.organization_id
      WHERE i.secret_hash=? FOR UPDATE OF i`).get(digest(secret));
    if (!invitation) throw invalid(404, 'This invitation wasn’t found. Ask your teammate for a new link.');
    if (!emails.has(invitation.email)) throw recipientMismatch();
    if (invitation.accepted_by) {
      if (invitation.accepted_by === userId &&
        await db.prepare('SELECT 1 AS present FROM owned_organization_members WHERE organization_id=? AND auth_user_id=?')
          .get(invitation.organization_id, userId)) return { organizationSlug: invitation.slug, alreadyAccepted: true };
      throw invalid(409, 'This invitation has already been used. Ask your teammate for a fresh link.');
    }
    if (invitation.revoked || invitation.expired) throw invalid(410, invitation.revoked
      ? 'This invitation was revoked. Ask your teammate for a new link.'
      : 'This invitation has expired. Ask your teammate for a new link.');
    await db.prepare(`INSERT INTO owned_organization_members (organization_id, auth_user_id, role)
      VALUES (?,?,'member') ON CONFLICT (organization_id, auth_user_id) DO NOTHING`).run(invitation.organization_id, userId);
    await db.prepare('UPDATE owned_organization_invitations SET accepted_at=now(), accepted_by=? WHERE id=?').run(userId, invitation.id);
    return { organizationSlug: invitation.slug, alreadyAccepted: false };
  });
}

module.exports = { normalizeInviteEmail, listOnboardingInvitations, listOrganizationMembers, createOnboardingInvitation, revokeOnboardingInvitation,
  resendOnboardingInvitation, acceptOnboardingInvitation };
