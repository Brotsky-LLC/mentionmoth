const { randomUUID } = require('node:crypto');
const db = require('./db');
const { isProjectPlan } = require('./projectPlan');
const { assertAdmin, AdminError } = require('./adminAccess');

const pageSize = 25;
const fail = (status, message) => new AdminError(status, message);
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const userPattern = /^user_[A-Za-z0-9_]{1,120}$/;

const STATUS_FILTERS = {
  active: 'o.blocked_at IS NULL AND o.archived_at IS NULL',
  blocked: 'o.blocked_at IS NOT NULL AND o.archived_at IS NULL',
  archived: 'o.archived_at IS NOT NULL',
  all: 'TRUE',
};

async function listOwnedOrganizations(access, offset, status = 'active') {
  assertAdmin(access);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) throw fail(400, 'Invalid organization page.');
  if (!Object.hasOwn(STATUS_FILTERS, status)) throw fail(400, 'Invalid organization status.');
  const rows = await db.prepare(`
    SELECT o.id, o.name, o.slug, o.created_at, o.project_plan, o.blocked_at, o.blocked_reason, o.archived_at,
      COUNT(m.auth_user_id)::int AS member_count,
      (SELECT count(*)::int FROM projects p WHERE p.owned_organization_id=o.id AND p.archived_at IS NULL) AS project_count
    FROM owned_organizations o LEFT JOIN owned_organization_members m ON m.organization_id=o.id
    WHERE ${STATUS_FILTERS[status]}
    GROUP BY o.id ORDER BY o.name, o.id LIMIT ? OFFSET ?
  `).all(pageSize + 1, offset);
  const counts = await db.prepare(`SELECT
      count(*) FILTER (WHERE blocked_at IS NULL AND archived_at IS NULL)::int AS active,
      count(*) FILTER (WHERE blocked_at IS NOT NULL AND archived_at IS NULL)::int AS blocked,
      count(*) FILTER (WHERE archived_at IS NOT NULL)::int AS archived
    FROM owned_organizations`).get();
  return { organizations: rows.slice(0, pageSize), pageSize, nextOffset: rows.length > pageSize ? offset + pageSize : null, counts };
}

async function createOwnedOrganization(access, verifiedSessionUserId, input) {
  assertAdmin(access);
  if (typeof verifiedSessionUserId !== 'string' || !userPattern.test(verifiedSessionUserId)) throw fail(401, 'Sign in again before creating an organization.');
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).length !== 2 || typeof input.name !== 'string' || typeof input.slug !== 'string') {
    throw fail(400, 'Provide only an organization name and slug.');
  }
  const name = input.name.trim(), slug = input.slug.trim().toLowerCase();
  if (!name || name.length > 100 || slug.length < 2 || slug.length > 63 || !slugPattern.test(slug)) {
    throw fail(400, 'Enter a name and a slug using letters, numbers, or single hyphens.');
  }
  try {
    const id = randomUUID();
    return await db.tx(async () => {
      await db.prepare('INSERT INTO owned_organizations (id,name,slug) VALUES (?,?,?)').run(id, name, slug);
      await db.prepare("INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,'owner')")
        .run(id, verifiedSessionUserId);
      return { id, name, slug, member_count: 1 };
    });
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'owned_organizations_slug_key') throw fail(409, 'That organization slug is already in use.');
    throw err;
  }
}

// Manual entitlements bridge the app-owned project plans until live billing is
// connected. This deliberately does not create subscriptions or charge anyone.
async function setOwnedOrganizationProjectPlan(access, actorId, input) {
  assertAdmin(access);
  if (!userPattern.test(typeof actorId === 'string' ? actorId : '')) throw fail(401, 'Sign in again to update the plan.');
  if (!input || Object.keys(input).length !== 2 ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.organizationId || '') || !isProjectPlan(input.plan)) {
    throw fail(400, 'Choose a valid organization and project plan.');
  }
  return db.tx(async () => {
    const org = await db.prepare('SELECT project_plan FROM owned_organizations WHERE id=? FOR NO KEY UPDATE').get(input.organizationId);
    if (!org) throw fail(404, 'Organization not found.');
    if (org.project_plan !== input.plan) {
      await db.prepare('UPDATE owned_organizations SET project_plan=? WHERE id=?').run(input.plan, input.organizationId);
      await db.prepare(`INSERT INTO owned_organization_project_plan_changes
        (organization_id,actor_auth_user_id,prior_plan,new_plan) VALUES (?,?,?,?)`).run(input.organizationId, actorId, org.project_plan, input.plan);
    }
    return { id: input.organizationId, project_plan: input.plan };
  });
}

// Block (suspend) or archive (retire) an organization, or undo either. Both take away members' access
// to the organization's projects and stop its scheduled runs (lib/projectAccess.js, lib/automation.js).
// Blocked organizations stay in their members' lists, marked; archived ones disappear. Nothing is deleted.
const STATUS_ACTIONS = ['block', 'unblock', 'archive', 'unarchive'];
async function setOwnedOrganizationStatus(access, actorEmail, input) {
  assertAdmin(access);
  if (!input || typeof input !== 'object' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.organizationId || '')
      || !STATUS_ACTIONS.includes(input.action)) throw fail(400, 'Choose an organization and what to do.');
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
  const actor = String(actorEmail || 'admin').slice(0, 255);
  return db.tx(async () => {
    const org = await db.prepare('SELECT id FROM owned_organizations WHERE id=? FOR NO KEY UPDATE').get(input.organizationId);
    if (!org) throw fail(404, 'Organization not found.');
    const sql = {
      block: 'UPDATE owned_organizations SET blocked_at=COALESCE(blocked_at, now()), blocked_reason=?, blocked_by=? WHERE id=?',
      unblock: 'UPDATE owned_organizations SET blocked_at=NULL, blocked_reason=NULL, blocked_by=NULL WHERE id=?',
      archive: 'UPDATE owned_organizations SET archived_at=COALESCE(archived_at, now()), archived_by=? WHERE id=?',
      unarchive: 'UPDATE owned_organizations SET archived_at=NULL, archived_by=NULL WHERE id=?',
    }[input.action];
    const args = { block: [reason || null, actor, org.id], unblock: [org.id], archive: [actor, org.id], unarchive: [org.id] }[input.action];
    await db.prepare(sql).run(...args);
    return db.prepare('SELECT id, name, slug, blocked_at, blocked_reason, archived_at FROM owned_organizations WHERE id=?').get(org.id);
  });
}

module.exports = { listOwnedOrganizations, createOwnedOrganization, setOwnedOrganizationProjectPlan, setOwnedOrganizationStatus };
