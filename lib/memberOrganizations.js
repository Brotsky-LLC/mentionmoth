// /admin people detail: which MentionMoth organizations a person belongs to, and adding them to more.
// Memberships are keyed by the Clerk user id recorded on sign-in (members.clerk_user_id), so a person
// added ahead of time can join an organization only after they have signed in once.
const db = require('./db');
const members = require('./members');

const norm = (e) => String(e || '').trim().toLowerCase();
const bad = (status, message) => Object.assign(new Error(message), { status });
const ROLES = ['owner', 'admin', 'member'];
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const USER = /^user_[A-Za-z0-9_]{1,120}$/;

async function userIdFor(email) {
  const row = await db.prepare('SELECT clerk_user_id FROM members WHERE email=?').get(norm(email));
  return USER.test(row?.clerk_user_id ?? '') ? row.clerk_user_id : null;
}

async function membershipsOf(userId) {
  if (!userId) return [];
  return db.prepare(`SELECT o.id, o.name, o.slug, m.role, m.created_at
    FROM owned_organization_members m JOIN owned_organizations o ON o.id=m.organization_id
    WHERE m.auth_user_id=? ORDER BY lower(o.name), o.id`).all(userId);
}

/** One person for their /admin page: the people-table fields, their organizations, and every organization to add them to. */
async function detail(email) {
  const e = norm(email);
  const person = (await members.list()).find((m) => m.email === e);
  if (!person) throw bad(404, 'No such person');
  const userId = await userIdFor(e);
  const organizations = await db.prepare('SELECT id, name, slug FROM owned_organizations ORDER BY lower(name), id LIMIT 500').all();
  return { ...person, can_join_organizations: !!userId, memberships: await membershipsOf(userId), all_organizations: organizations };
}

/** Add a person to an organization, or change their role there. An organization always keeps at least one owner. */
async function setMembership(email, organizationId, input) {
  const role = input?.role;
  if (!UUID.test(String(organizationId || ''))) throw bad(400, 'Choose an organization');
  if (!ROLES.includes(role)) throw bad(400, 'Choose owner, admin, or member');
  const userId = await userIdFor(email);
  if (!userId) {
    if (!(await members.rowsFor([email])).length) throw bad(404, 'No such person');
    throw bad(409, 'They need to sign in to MentionMoth once before they can join an organization');
  }
  await db.tx(async () => {
    const org = await db.prepare('SELECT id FROM owned_organizations WHERE id=? FOR NO KEY UPDATE').get(organizationId);
    if (!org) throw bad(404, 'Organization not found');
    const current = await db.prepare('SELECT role FROM owned_organization_members WHERE organization_id=? AND auth_user_id=?').get(organizationId, userId);
    if (current?.role === 'owner' && role !== 'owner') await assertAnotherOwner(organizationId, userId);
    await db.prepare(`INSERT INTO owned_organization_members (organization_id, auth_user_id, role) VALUES (?,?,?)
      ON CONFLICT (organization_id, auth_user_id) DO UPDATE SET role=EXCLUDED.role`).run(organizationId, userId, role);
  });
  return detail(email);
}

/** Take a person out of an organization. Their projects stay with the organization. */
async function removeMembership(email, organizationId) {
  if (!UUID.test(String(organizationId || ''))) throw bad(400, 'Choose an organization');
  const userId = await userIdFor(email);
  if (!userId) throw bad(404, 'They are not in that organization');
  await db.tx(async () => {
    const org = await db.prepare('SELECT id FROM owned_organizations WHERE id=? FOR NO KEY UPDATE').get(organizationId);
    if (!org) throw bad(404, 'Organization not found');
    const current = await db.prepare('SELECT role FROM owned_organization_members WHERE organization_id=? AND auth_user_id=?').get(organizationId, userId);
    if (!current) throw bad(404, 'They are not in that organization');
    if (current.role === 'owner') await assertAnotherOwner(organizationId, userId);
    await db.prepare('DELETE FROM owned_organization_members WHERE organization_id=? AND auth_user_id=?').run(organizationId, userId);
  });
  return detail(email);
}

async function assertAnotherOwner(organizationId, userId) {
  const other = await db.prepare(`SELECT 1 FROM owned_organization_members
    WHERE organization_id=? AND role='owner' AND auth_user_id<>? LIMIT 1`).get(organizationId, userId);
  if (!other) throw bad(400, 'An organization needs at least one owner. Make someone else an owner first');
}

/** Organization names per email, for the people table. */
async function organizationsByEmail() {
  const rows = await db.prepare(`SELECT mem.email, o.name, o.slug, m.role
    FROM members mem JOIN owned_organization_members m ON m.auth_user_id=mem.clerk_user_id
    JOIN owned_organizations o ON o.id=m.organization_id ORDER BY lower(o.name)`).all();
  const out = new Map();
  for (const r of rows) out.set(r.email, [...(out.get(r.email) || []), { name: r.name, slug: r.slug, role: r.role }]);
  return out;
}

module.exports = { detail, setMembership, removeMembership, organizationsByEmail };
