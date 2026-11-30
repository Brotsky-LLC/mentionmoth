const { randomUUID } = require('node:crypto');
const db = require('./db');
const { assertAdmin, BillingAdminError } = require('./orgBilling');

const pageSize = 25;
const fail = (status, message) => new BillingAdminError(status, message);
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const userPattern = /^user_[A-Za-z0-9_]{1,120}$/;

async function listOwnedOrganizations(access, offset) {
  assertAdmin(access);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) throw fail(400, 'Invalid organization page.');
  const rows = await db.prepare(`
    SELECT o.id, o.name, o.slug, o.created_at, COUNT(m.auth_user_id)::int AS member_count
    FROM owned_organizations o LEFT JOIN owned_organization_members m ON m.organization_id=o.id
    GROUP BY o.id ORDER BY o.name, o.id LIMIT ? OFFSET ?
  `).all(pageSize + 1, offset);
  return { organizations: rows.slice(0, pageSize), pageSize, nextOffset: rows.length > pageSize ? offset + pageSize : null };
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

module.exports = { listOwnedOrganizations, createOwnedOrganization };
