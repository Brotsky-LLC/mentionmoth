const { createHash, randomBytes } = require('node:crypto');
const db = require('../db');
const { validOrgId } = require('../projectOwnership');

const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
const validId = (id) => typeof id === 'string' && /^[a-z]+_[A-Za-z0-9]{8}$/.test(id); // prefixed ids (migration 10)

async function authenticate(authorization) {
  const token = /^Bearer (mm_mcp_[A-Za-z0-9_-]{43})$/i.exec(authorization || '')?.[1];
  if (!token) return null;
  const principal = await db.prepare(`
    SELECT t.id, (t.can_create_projects=1 AND t.create_organization_id IS NOT NULL) AS can_create_projects, t.can_edit_projects,
      ARRAY(SELECT g.project_id FROM mcp_read_token_projects g JOIN projects p ON p.id=g.project_id WHERE g.token_id=t.id ORDER BY p.seq) project_ids
    FROM mcp_read_tokens t
    WHERE t.token_hash=? AND t.revoked_at IS NULL AND t.expires_at>now()
  `).get(tokenHash(token));
  if (!principal || (!principal.project_ids.length && !principal.can_create_projects)) return null;
  return {
    tokenId: principal.id, projectIds: principal.project_ids,
    canCreateProjects: !!principal.can_create_projects, canEditProjects: !!principal.can_edit_projects,
  };
}

async function createCredential({ label, projectIds, days, canCreateProjects = false, canEditProjects = false, createOrganizationId = null }) {
  if (typeof label !== 'string' || !label.trim() || label.length > 100
    || typeof canCreateProjects !== 'boolean' || typeof canEditProjects !== 'boolean'
    || !Array.isArray(projectIds) || (!projectIds.length && !canCreateProjects) || projectIds.length > 25 || !projectIds.every(validId)
    || (canCreateProjects ? !validOrgId(createOrganizationId) : createOrganizationId !== null)
    || !Number.isInteger(days) || days < 1 || days > 90) {
    throw new Error('Specify a label, up to 25 existing project IDs (at least one unless project creation is granted), a valid destination organization for create grants, and a lifetime of 1–90 days.');
  }
  const ids = [...new Set(projectIds)];
  const token = 'mm_mcp_' + randomBytes(32).toString('base64url');
  return db.tx(async () => {
    const projects = await db.prepare('SELECT id FROM projects WHERE id=ANY(?::text[]) ORDER BY seq').all(ids);
    if (projects.length !== ids.length) throw new Error('One or more project IDs do not exist.');
    if (createOrganizationId && !await db.prepare('SELECT id FROM owned_organizations WHERE id=? FOR KEY SHARE').get(createOrganizationId)) {
      throw new Error('The destination organization does not exist.');
    }
    const row = await db.prepare(`
      INSERT INTO mcp_read_tokens (label, token_hash, expires_at, can_create_projects, can_edit_projects, create_organization_id)
      VALUES (?, ?, now() + (?::integer * interval '1 day'), ?, ?, ?)
      RETURNING id, expires_at
    `).get(label.trim(), tokenHash(token), days, Number(canCreateProjects), Number(canEditProjects), createOrganizationId);
    await db.prepare(`
      INSERT INTO mcp_read_token_projects (token_id, project_id)
      SELECT ?, unnest(?::text[])
    `).run(row.id, ids);
    return { id: row.id, expiresAt: row.expires_at.replace(' ', 'T') + 'Z', token };
  });
}

async function revokeCredential(id) {
  if (!validId(id)) throw new Error('Specify a valid credential ID.');
  const result = await db.prepare('UPDATE mcp_read_tokens SET revoked_at=now() WHERE id=? AND revoked_at IS NULL').run(id);
  return result.changes > 0;
}

module.exports = { authenticate, createCredential, revokeCredential };
