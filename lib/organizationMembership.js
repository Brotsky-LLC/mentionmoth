const db = require('./db');

const userPattern = /^user_[A-Za-z0-9_]{1,120}$/;
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;

async function listUserOrganizations(userId) {
  if (!userPattern.test(typeof userId === 'string' ? userId : '')) return [];
  return db.prepare(`SELECT o.name, o.slug, m.role
    FROM owned_organization_members m JOIN owned_organizations o ON o.id=m.organization_id
    WHERE m.auth_user_id=? ORDER BY lower(o.name), o.slug`).all(userId);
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
