const db = require('./db');

const userPattern = /^user_[A-Za-z0-9_]{1,120}$/;
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;

async function listUserOrganizations(userId) {
  if (!userPattern.test(typeof userId === 'string' ? userId : '')) return [];
  // project_count is the active (unarchived) project count, so the directory can show where work lives.
  return (await db.prepare(`SELECT o.name, o.slug, m.role,
      (SELECT count(*)::int FROM projects p WHERE p.owned_organization_id=o.id AND p.archived_at IS NULL) AS project_count
    FROM owned_organization_members m JOIN owned_organizations o ON o.id=m.organization_id
    WHERE m.auth_user_id=? ORDER BY lower(o.name), o.slug`).all(userId)).map(({ project_count, ...org }) => ({ ...org, projectCount: Number(project_count) || 0 }));
}

async function listOrganizationProjects(userId, slug) {
  if (!userPattern.test(typeof userId === 'string' ? userId : '')
    || typeof slug !== 'string' || slug.length > 63 || !slugPattern.test(slug)) return [];
  // Do not join the global project index unless a membership matches the selected org.
  return db.prepare(`SELECT p.id,p.name,p.target_domain,p.archived_at
    FROM owned_organizations o JOIN owned_organization_members m ON m.organization_id=o.id
    JOIN projects p ON p.owned_organization_id=o.id
    WHERE m.auth_user_id=? AND o.slug=? ORDER BY (p.archived_at IS NOT NULL),lower(p.name),p.id`).all(userId, slug);
}

module.exports = { listUserOrganizations, listOrganizationProjects };
