// Settings → Team: organization roles.
//   owner  — everything, including billing, moving projects between organizations, roles and ownership
//   admin  — manages projects, invitations and billing
//   member — uses the organization's projects
// Owners change other people's roles and can hand ownership to another member, after which they
// become an admin. An organization always keeps at least one owner. Every change is recorded.
const ROLES = ['owner', 'admin', 'member'];
const USER = /^user_[A-Za-z0-9_]{1,120}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const invalid = (status, message) => Object.assign(new Error(message), { name: 'InvitationError', status });

/** Locks the organization and both memberships, and checks the actor is an owner. */
async function ownerScope(db, actor, slug, subjectId) {
  if (!actor || typeof actor.userId !== 'string' || !USER.test(actor.userId)) throw invalid(401, 'Sign in to manage your team.');
  if (typeof slug !== 'string' || slug.length > 63 || !SLUG.test(slug)) throw invalid(400, 'Choose a valid organization.');
  if (typeof subjectId !== 'string' || !USER.test(subjectId)) throw invalid(400, 'Choose a member of this organization.');
  const org = await db.prepare(`SELECT o.id, o.name, o.blocked_at, o.archived_at FROM owned_organizations o
    JOIN owned_organization_members m ON m.organization_id=o.id
    WHERE o.slug=? AND m.auth_user_id=? FOR NO KEY UPDATE OF o`).get(slug, actor.userId);
  if (!org || org.archived_at) throw invalid(404, 'Organization not found.');
  if (org.blocked_at) throw invalid(403, 'This organization is blocked. Contact MentionMoth support.');
  const rows = await db.prepare(`SELECT auth_user_id, role FROM owned_organization_members
    WHERE organization_id=? AND auth_user_id = ANY(?::text[]) FOR UPDATE`).all(org.id, [actor.userId, subjectId]);
  const actorRole = rows.find((r) => r.auth_user_id === actor.userId)?.role;
  if (!actorRole) throw invalid(404, 'Organization not found.');
  if (actorRole !== 'owner') throw invalid(403, 'Only an organization owner can change roles or transfer ownership.');
  if (subjectId === actor.userId) throw invalid(400, 'You can’t change your own role here. Transfer ownership to someone else instead.');
  const subjectRole = rows.find((r) => r.auth_user_id === subjectId)?.role;
  if (!subjectRole) throw invalid(404, 'That person isn’t a member of this organization.');
  return { org, actorRole, subjectRole };
}

async function record(db, orgId, actorId, subjectId, prior, next, reason) {
  await db.prepare(`INSERT INTO owned_organization_role_changes
    (organization_id, actor_auth_user_id, subject_auth_user_id, prior_role, new_role, reason) VALUES (?,?,?,?,?,?)`)
    .run(orgId, actorId, subjectId, prior, next, reason);
}

/** An owner makes another member an admin or a member (owners become owners only by transfer). */
async function setOrganizationMemberRole(db, actor, slug, subjectId, role) {
  if (role !== 'admin' && role !== 'member') throw invalid(400, 'Choose Admin or Member. To make someone the owner, transfer ownership.');
  return db.tx(async () => {
    const { org, subjectRole } = await ownerScope(db, actor, slug, subjectId);
    if (subjectRole === role) return { id: subjectId, role };
    // Another owner can be stepped down: the actor is an owner, so one always remains.
    await db.prepare('UPDATE owned_organization_members SET role=? WHERE organization_id=? AND auth_user_id=?').run(role, org.id, subjectId);
    await record(db, org.id, actor.userId, subjectId, subjectRole, role, 'role_change');
    return { id: subjectId, role };
  });
}

/** The owner hands ownership to another member: they become the owner and the actor becomes an admin. */
async function transferOrganizationOwnership(db, actor, slug, subjectId) {
  return db.tx(async () => {
    const { org, subjectRole } = await ownerScope(db, actor, slug, subjectId);
    if (subjectRole === 'owner') throw invalid(409, 'That person is already an owner.');
    await db.prepare("UPDATE owned_organization_members SET role='owner' WHERE organization_id=? AND auth_user_id=?").run(org.id, subjectId);
    await db.prepare("UPDATE owned_organization_members SET role='admin' WHERE organization_id=? AND auth_user_id=?").run(org.id, actor.userId);
    await record(db, org.id, actor.userId, subjectId, subjectRole, 'owner', 'ownership_transfer');
    await record(db, org.id, actor.userId, actor.userId, 'owner', 'admin', 'ownership_transfer');
    return { owner: subjectId, yourRole: 'admin' };
  });
}

module.exports = { ROLES, setOrganizationMemberRole, transferOrganizationOwnership };
