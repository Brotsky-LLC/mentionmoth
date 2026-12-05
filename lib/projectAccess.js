const db = require('./db');

const unavailable = () => Object.assign(new Error('Project or resource not found.'), { status: 404 });
const resources = {
  projects: { join: '', id: 'p.id' },
  runs: { join: 'JOIN runs r ON r.project_id=p.id', id: 'r.id' },
  responses: { join: 'JOIN responses r ON r.project_id=p.id', id: 'r.id' },
  questions: { join: 'JOIN questions q ON q.project_id=p.id', id: 'q.id' },
  actions: { join: 'JOIN actions a ON a.project_id=p.id', id: 'a.id' },
  'action-notes': { join: 'JOIN actions a ON a.project_id=p.id JOIN action_notes n ON n.action_id=a.id', id: 'n.id' },
};

const isProjectResource = (name) => Object.hasOwn(resources, name);
/** Browser tenant scoping; explicit local development and in-process calls retain their existing behavior. */
const scoped = (ctx) => typeof ctx.projectUserId === 'function' && !ctx.localProjectAccess;
async function actor(ctx) {
  const user = await ctx.projectUserId?.();
  if (typeof user !== 'string' || !/^user_[A-Za-z0-9_]{1,120}$/.test(user)) throw unavailable();
  return user;
}

async function requireProjectResource(ctx, resource, id, { lock = false } = {}) {
  if (!scoped(ctx)) return null;
  if (!isProjectResource(resource)) throw unavailable();
  const { join, id: column } = resources[resource];
  // Blocked or archived organizations (set at /admin) give their members no access.
  const project = await db.prepare(`SELECT p.id, p.owned_organization_id FROM projects p ${join}
    JOIN owned_organization_members m ON m.organization_id=p.owned_organization_id
    JOIN owned_organizations active_org ON active_org.id=p.owned_organization_id AND active_org.blocked_at IS NULL AND active_org.archived_at IS NULL
    WHERE ${column}=? AND m.auth_user_id=? ${lock ? 'FOR NO KEY UPDATE OF p FOR SHARE OF m' : ''}`)
    .get(id, await actor(ctx));
  if (!project) throw unavailable();
  return project;
}

// The alias is chosen by the server, never by a request.
function memberFilter(alias, parameter = '?') {
  return `EXISTS (SELECT 1 FROM owned_organization_members membership
    JOIN owned_organizations membership_org ON membership_org.id=membership.organization_id
      AND membership_org.blocked_at IS NULL AND membership_org.archived_at IS NULL
    WHERE membership.organization_id=${alias}.owned_organization_id AND membership.auth_user_id=${parameter})`;
}
async function collectionScope(ctx, alias) {
  return scoped(ctx) ? { filter: memberFilter(alias), args: [await actor(ctx)] } : { filter: 'TRUE', args: [] };
}
async function notificationScope(ctx, alias) {
  const project = await collectionScope(ctx, 'p');
  return scoped(ctx) ? {
    filter: `(${alias}.project_id IS NULL OR EXISTS (SELECT 1 FROM projects p WHERE p.id=${alias}.project_id AND ${project.filter}))`,
    args: project.args,
  } : project;
}

module.exports = { actor, collectionScope, isProjectResource, memberFilter, notificationScope, requireProjectResource, scoped, unavailable };
