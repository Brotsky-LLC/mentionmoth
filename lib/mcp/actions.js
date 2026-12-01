// MCP-only write boundary. Do not route through the browser API or any paid runner.
const { createHash } = require('node:crypto');
const db = require('../db');
const { enforceProjectCapacity } = require('../projectPlan');

function normalizeDomain(value) {
  const domain = value.trim().toLowerCase().replace(/\.$/, '');
  if (domain.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain)) {
    throw new RangeError('Enter a website hostname such as example.com, without a URL or path.');
  }
  return domain;
}

const projectUnavailable = () => new RangeError('Project is not available to this credential.');

async function authorizedWrite(tokenId, capability, projectId, work) {
  return db.tx(async () => {
    // Serialize requests from one credential and recheck authorization at mutation time.
    const token = await db.prepare(`
      SELECT can_create_projects, can_edit_projects, create_organization_id FROM mcp_read_tokens
      WHERE id=? AND revoked_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE
    `).get(tokenId);
    if (!token || !token[capability]) throw new RangeError('This credential cannot perform that action.');
    if (projectId !== undefined) {
      const project = await db.prepare('SELECT id FROM projects WHERE id=? FOR UPDATE').get(projectId);
      if (!project) throw projectUnavailable();
      const grant = await db.prepare(`
        SELECT 1 FROM mcp_read_token_projects WHERE token_id=? AND project_id=? FOR SHARE
      `).get(tokenId, projectId);
      if (!grant) throw projectUnavailable();
    }
    return work(token);
  });
}

/** @param {string} tokenId
 * @param {{name: string, domain: string, description: string, brandTerms?: string[], requestKey: string}} inputArgs
 */
function createProject(tokenId, { name, domain, description, brandTerms = [], requestKey }) {
  const targetDomain = normalizeDomain(domain);
  const input = [name, targetDomain, description, JSON.stringify(brandTerms?.length ? brandTerms : [name])];
  const inputHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  return authorizedWrite(tokenId, 'can_create_projects', undefined, async (token) => {
    if (!token.create_organization_id) throw new RangeError('This credential has no project organization. Ask an admin for an organization-scoped credential.');
    const receipt = await db.prepare(`
      SELECT input_hash, project_id FROM mcp_project_creations WHERE token_id=? AND request_key=?
    `).get(tokenId, requestKey);
    if (receipt) {
      if (receipt.input_hash !== inputHash) throw new RangeError('This request key was already used with different project details.');
      const project = await db.prepare(`
        SELECT p.id, p.name, p.target_domain FROM projects p
        JOIN mcp_read_token_projects g ON g.project_id=p.id AND g.token_id=? WHERE p.id=?
      `).get(tokenId, receipt.project_id);
      if (!project) throw projectUnavailable();
      return { project, created: false };
    }
    const { count } = await db.prepare('SELECT count(*) FROM mcp_project_creations WHERE token_id=?').get(tokenId);
    if (count >= 25) throw new RangeError('This credential has reached its project creation limit.');
    await enforceProjectCapacity(token.create_organization_id);
    const project = await db.prepare(`
      INSERT INTO projects (name, target_domain, description, brand_terms, owned_organization_id) VALUES (?,?,?,?,?)
      RETURNING id, name, target_domain
    `).get(...input, token.create_organization_id);
    await db.prepare('INSERT INTO mcp_read_token_projects (token_id, project_id) VALUES (?,?)').run(tokenId, project.id);
    await db.prepare('INSERT INTO mcp_project_creations (token_id, request_key, input_hash, project_id) VALUES (?,?,?,?)')
      .run(tokenId, requestKey, inputHash, project.id);
    return { project, created: true };
  });
}

function updateProjectDescription(tokenId, { projectId, description }) {
  return authorizedWrite(tokenId, 'can_edit_projects', projectId, () => db.prepare(`
    UPDATE projects SET description=? WHERE id=? RETURNING id, name, target_domain, description
  `).get(description, projectId));
}

function addDraftQuestion(tokenId, { projectId, text }) {
  return authorizedWrite(tokenId, 'can_edit_projects', projectId, async () => {
    const prior = await db.prepare(`
      SELECT id, text, active FROM questions WHERE project_id=? AND text=? AND ignored=0 AND parent_id IS NULL ORDER BY seq LIMIT 1
    `).get(projectId, text);
    if (prior) return { question: { ...prior, active: !!prior.active }, created: false };
    const question = await db.prepare(`
      INSERT INTO questions (project_id, text, active) VALUES (?,?,0) RETURNING id, text, active
    `).get(projectId, text);
    return { question: { ...question, active: false }, created: true };
  });
}

module.exports = { normalizeDomain, createProject, updateProjectDescription, addDraftQuestion };
