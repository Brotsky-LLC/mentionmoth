const { createHash, randomBytes } = require('node:crypto');
const db = require('../db');

const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
const validId = (id) => Number.isInteger(id) && id >= 1 && id <= 2_147_483_647;

async function authenticate(authorization) {
  const token = /^Bearer (mm_mcp_[A-Za-z0-9_-]{43})$/i.exec(authorization || '')?.[1];
  if (!token) return null;
  const grants = await db.prepare(`
    SELECT g.project_id
    FROM mcp_read_tokens t
    JOIN mcp_read_token_projects g ON g.token_id=t.id
    WHERE t.token_hash=? AND t.revoked_at IS NULL AND t.expires_at>now()
    ORDER BY g.project_id
  `).all(tokenHash(token));
  return grants.length ? grants.map((grant) => grant.project_id) : null;
}

async function createCredential({ label, projectIds, days }) {
  if (typeof label !== 'string' || !label.trim() || label.length > 100
    || !Array.isArray(projectIds) || !projectIds.length || projectIds.length > 25 || !projectIds.every(validId)
    || !Number.isInteger(days) || days < 1 || days > 90) {
    throw new Error('Specify a label, 1–25 existing project IDs, and a lifetime of 1–90 days.');
  }
  const ids = [...new Set(projectIds)];
  const token = 'mm_mcp_' + randomBytes(32).toString('base64url');
  return db.tx(async () => {
    const projects = await db.prepare('SELECT id FROM projects WHERE id=ANY(?::integer[]) ORDER BY id').all(ids);
    if (projects.length !== ids.length) throw new Error('One or more project IDs do not exist.');
    const row = await db.prepare(`
      INSERT INTO mcp_read_tokens (label, token_hash, expires_at)
      VALUES (?, ?, now() + (?::integer * interval '1 day'))
      RETURNING id, expires_at
    `).get(label.trim(), tokenHash(token), days);
    await db.prepare(`
      INSERT INTO mcp_read_token_projects (token_id, project_id)
      SELECT ?, unnest(?::integer[])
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
