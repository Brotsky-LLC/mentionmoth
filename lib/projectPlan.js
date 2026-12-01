// Project entitlements belong to app-owned organizations. Admins set them by hand, and an
// active live subscription (or Brotsky's app-owned test subscription) raises them
// (lib/stripeLiveSubscriptions.js). The legacy Clerk sandbox never does.
class ProjectCapacityError extends RangeError {
  constructor(message, projectLimit) {
    super(message);
    this.status = 409;
    this.projectLimit = projectLimit;
  }
}
const db = require('./db');
const projectLimits = Object.freeze({ free: 1, starter: 3, team: 10, agency: null });
const isProjectPlan = (plan) => typeof plan === 'string' && Object.hasOwn(projectLimits, plan);
function projectUsage({ project_plan, project_total }) {
  if (!isProjectPlan(project_plan)) throw Object.assign(new Error('The organization project plan is unavailable.'), { status: 503 });
  return { plan: project_plan, used: Number(project_total), limit: projectLimits[project_plan] };
}

// Call inside the same transaction as the mutation. Every capacity-increasing
// path and manual plan change serializes on this organization row. NO KEY UPDATE
// is compatible with the existing FK and membership KEY SHARE locks.
async function enforceProjectCapacity(organizationId, additions = 1) {
  if (!organizationId || !additions) return;
  const org = await db.prepare('SELECT slug,project_plan FROM owned_organizations WHERE id=? FOR NO KEY UPDATE').get(organizationId);
  if (!org) throw Object.assign(new Error('Organization not found.'), { status: 404 });
  if (org.project_plan === 'agency') return;
  const { project_total } = await db.prepare('SELECT count(*) project_total FROM projects WHERE owned_organization_id=?').get(organizationId);
  const usage = projectUsage({ ...org, project_total });
  if (usage.used + additions <= usage.limit) return;
  const label = usage.plan[0].toUpperCase() + usage.plan.slice(1);
  throw new ProjectCapacityError(`The ${label} plan allows ${usage.limit} ${usage.limit === 1 ? 'project' : 'projects'}. Remove a project or upgrade the organization’s plan.`,
    { ...usage, organizationSlug: org.slug });
}

module.exports = { ProjectCapacityError, isProjectPlan, projectUsage, enforceProjectCapacity };
