const db = require('./db');
const { enforceProjectCapacity, projectUsage } = require('./projectPlan');
const { assertAdmin, AdminError } = require('./adminAccess');
const { randomUUID } = require('node:crypto');

const validOrgId = (value) => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const validProjectId = (value) => typeof value === 'string' && /^prj_[A-Za-z0-9]{8}$/.test(value);
const validUserId = (value) => typeof value === 'string' && /^user_[A-Za-z0-9_]{1,120}$/.test(value);
const pageSize = 25;
const fail = (status, message) => { throw new AdminError(status, message); };

async function listOrphanedProjects(access, after = 0) {
  assertAdmin(access);
  if (!Number.isSafeInteger(after) || after < 0 || after > 2_147_483_647) fail(400, 'Invalid project page.');
  const rows = await db.prepare(`
    SELECT id, seq, name, target_domain, archived_at FROM projects
    WHERE owned_organization_id IS NULL AND seq>? ORDER BY seq LIMIT ?
  `).all(after, pageSize + 1);
  return {
    projects: rows.slice(0, pageSize).map(({ seq, ...project }) => project),
    nextAfter: rows.length > pageSize ? rows[pageSize - 1].seq : null,
  };
}

async function assignOrphanedProjects(access, actorId, organizationId, projectIds) {
  assertAdmin(access);
  if (!validUserId(actorId)) fail(401, 'Sign in again before assigning projects.');
  if (!validOrgId(organizationId) || !Array.isArray(projectIds) || projectIds.length === 0 || projectIds.length > pageSize
      || !projectIds.every(validProjectId) || new Set(projectIds).size !== projectIds.length) {
    fail(400, 'Choose a valid organization and between 1 and 25 unassigned projects.');
  }
  return db.tx(async () => {
    const organization = await db.prepare('SELECT id, name FROM owned_organizations WHERE id=? FOR KEY SHARE').get(organizationId);
    if (!organization) fail(404, 'Organization not found.');
    const projects = await db.prepare(`
      SELECT id, owned_organization_id FROM projects WHERE id=ANY(?::text[]) ORDER BY id FOR UPDATE
    `).all(projectIds);
    if (projects.length !== projectIds.length || projects.some((project) => project.owned_organization_id !== null)) {
      fail(409, 'At least one selected project is no longer unassigned. Nothing was moved. Refresh the list and try again.');
    }
    await enforceProjectCapacity(organization.id, projects.length);
    const { changes } = await db.prepare(`
      UPDATE projects SET owned_organization_id=? WHERE id=ANY(?::text[]) AND owned_organization_id IS NULL
    `).run(organization.id, projectIds);
    if (changes !== projectIds.length) fail(409, 'The project list changed. Nothing was moved.');
    await db.prepare(`
      INSERT INTO owned_project_assignments (project_id, organization_id, actor_auth_user_id)
      SELECT unnest(?::text[]), ?, ?
    `).run(projectIds, organization.id, actorId);
    return { assigned: changes, organization };
  });
}

async function listProjectOrganizations(ctx) {
  if (ctx.localProjectAccess) {
    // A private localhost development instance has no hosted identity.
    // The org is created only if written to, not when listing.
    const row = await db.prepare("SELECT id FROM owned_organizations WHERE slug='local-workspace'").get();
    return [{ id: row?.id ?? 'local-workspace', name: 'Local workspace' }];
  }
  const userId = await ctx.projectUserId?.();
  if (!validUserId(userId)) fail(401, 'Sign in to create a project.');
  const rows = await db.prepare(`
    SELECT o.id, o.name, o.slug, m.role, o.project_plan,
      (SELECT count(*) FROM projects p WHERE p.owned_organization_id=o.id) project_total
    FROM owned_organization_members m JOIN owned_organizations o ON o.id=m.organization_id
    WHERE m.auth_user_id=? AND o.blocked_at IS NULL AND o.archived_at IS NULL ORDER BY lower(o.name), o.id
  `).all(userId);
  return rows.map(({ id, name, slug, role, ...usage }) => ({ id, name, slug, role, usage: projectUsage(usage) }));
}

async function projectOrganization(ctx, choice) {
  if (ctx.localProjectAccess) {
    if (choice && choice !== 'local-workspace' && !validOrgId(choice)) fail(400, 'Choose an organization.');
    await db.prepare(`
      INSERT INTO owned_organizations (id, name, slug) VALUES (?, 'Local workspace', 'local-workspace')
      ON CONFLICT (slug) DO NOTHING
    `).run(randomUUID());
    const row = await db.prepare("SELECT id FROM owned_organizations WHERE slug='local-workspace' FOR KEY SHARE").get();
    if (choice && choice !== 'local-workspace' && choice !== row.id) fail(403, 'You do not have access to that organization.');
    return row.id;
  }
  if (!validOrgId(choice)) fail(400, 'Choose the project’s organization.');
  const userId = await ctx.projectUserId?.();
  if (!validUserId(userId)) fail(401, 'Sign in to create a project.');
  const membership = await db.prepare(`
    SELECT m.organization_id FROM owned_organization_members m
    JOIN owned_organizations o ON o.id=m.organization_id AND o.blocked_at IS NULL AND o.archived_at IS NULL
    WHERE m.organization_id=? AND m.auth_user_id=? FOR SHARE OF m
  `).get(choice, userId);
  if (!membership) fail(403, 'You do not have access to that organization.');
  return membership.organization_id;
}

module.exports = { listOrphanedProjects, assignOrphanedProjects, listProjectOrganizations, projectOrganization, validOrgId };
