// Project entitlements belong to app-owned organizations. Each organization stores a plan id;
// the installed billing provider decides what that plan allows (lib/extensions/billing.js).
// Without a provider (self-hosted) every plan is unlimited. Admins can still set plans by hand.
class ProjectCapacityError extends RangeError {
  constructor(message, projectLimit) {
    super(message);
    this.status = 409;
    this.projectLimit = projectLimit;
  }
}
const db = require('./db');
const { projectLimit, monthlyCredits } = require('./extensions/billing');
// Plan ids the organizations table accepts. Their limits come from the billing provider.
const projectPlans = Object.freeze(['free', 'starter', 'team', 'agency']);
const isProjectPlan = (plan) => typeof plan === 'string' && projectPlans.includes(plan);
function projectUsage({ project_plan, project_total }) {
  if (!isProjectPlan(project_plan)) throw Object.assign(new Error('The organization project plan is unavailable.'), { status: 503 });
  const usage = { plan: project_plan, used: Number(project_total), limit: projectLimit(project_plan) };
  // Included monthly check credits, only when the billing provider grants some.
  const credits = monthlyCredits(project_plan);
  return credits === null ? usage : { ...usage, credits };
}

// Call inside the same transaction as the mutation. Every capacity-increasing
// path and manual plan change serializes on this organization row. NO KEY UPDATE
// is compatible with the existing FK and membership KEY SHARE locks.
async function enforceProjectCapacity(organizationId, additions = 1) {
  if (!organizationId || !additions) return;
  const org = await db.prepare('SELECT slug,project_plan FROM owned_organizations WHERE id=? FOR NO KEY UPDATE').get(organizationId);
  if (!org) throw Object.assign(new Error('Organization not found.'), { status: 404 });
  if (isProjectPlan(org.project_plan) && projectLimit(org.project_plan) === null) return;
  const { project_total } = await db.prepare('SELECT count(*) project_total FROM projects WHERE owned_organization_id=?').get(organizationId);
  const usage = projectUsage({ ...org, project_total });
  if (usage.used + additions <= usage.limit) return;
  const label = usage.plan[0].toUpperCase() + usage.plan.slice(1);
  throw new ProjectCapacityError(`The ${label} plan allows ${usage.limit} ${usage.limit === 1 ? 'project' : 'projects'}. Remove a project or upgrade the organization’s plan.`,
    { ...usage, organizationSlug: org.slug });
}

module.exports = { ProjectCapacityError, projectPlans, isProjectPlan, projectUsage, enforceProjectCapacity };
