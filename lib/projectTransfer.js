// A transfer changes the project tenant, not its ID or historical usage.
const db = require('./db');
const { enforceProjectCapacity } = require('./projectPlan');

const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const validSlug = (s) => typeof s === 'string' && s.length >= 2 && s.length <= 63 && slugPattern.test(s);
const validUser = (s) => typeof s === 'string' && /^user_[A-Za-z0-9_]{1,120}$/.test(s);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

async function transferProject(actorId, projectId, input) {
  if (!validUser(actorId)) fail(401, 'Sign in as an organization owner to transfer a project.');
  if (!/^prj_[A-Za-z0-9]{8}$/.test(projectId)) fail(404, 'Project not found.');
  const { sourceSlug, destinationSlug, confirmed } = input ?? {};
  if (!validSlug(sourceSlug) || !validSlug(destinationSlug) || sourceSlug === destinationSlug || confirmed !== true) {
    fail(400, 'Choose a different organization and confirm the transfer.');
  }
  return db.tx(async () => {
    // Lock the same project row used to admit runs and serialize competing transfers.
    const project = await db.prepare(
      'SELECT owned_organization_id, schedule FROM projects WHERE id=? FOR UPDATE',
    ).get(projectId);
    if (!project?.owned_organization_id) fail(404, 'Project not found.');
    // Check membership after the lock. A join using the pre-lock tenant could
    // otherwise miss a competing move instead of identifying a stale request.
    const source = await db.prepare(`
      SELECT o.slug FROM owned_organization_members m JOIN owned_organizations o ON o.id=m.organization_id
      WHERE m.organization_id=? AND m.auth_user_id=? FOR SHARE OF m
    `).get(project.owned_organization_id, actorId);
    if (!source) fail(404, 'Project not found.');
    if (source.slug !== sourceSlug) fail(409, 'The project changed organizations. Reload before trying again.');
    const owners = await db.prepare(`
      SELECT o.id, o.slug FROM owned_organization_members m JOIN owned_organizations o ON m.organization_id=o.id
      WHERE m.auth_user_id=? AND m.role='owner' AND o.slug=ANY(?::text[]) AND o.blocked_at IS NULL AND o.archived_at IS NULL
      ORDER BY o.id FOR SHARE OF m
    `).all(actorId, [sourceSlug, destinationSlug]);
    const destination = owners.find(o => o.slug === destinationSlug);
    if (!destination || !owners.some(o => o.id === project.owned_organization_id)) {
      fail(403, 'You must own both organizations to transfer this project.');
    }
    if (await db.prepare("SELECT 1 FROM runs WHERE project_id=? AND status='running' LIMIT 1").get(projectId)) {
      fail(409, 'Wait for all active runs to finish before transferring this project.');
    }
    await enforceProjectCapacity(destination.id);
    // Keep schedule options for the new owner to review, but do not run automatically.
    const schedule = { ...db.json(project.schedule, {}), freq: 'off' };
    await db.prepare(`UPDATE projects SET owned_organization_id=?, position=NULL, schedule=?,
      openrouter_api_key=NULL, linear_api_key=NULL, linear_team=NULL WHERE id=?`)
      .run(destination.id, JSON.stringify(schedule), projectId);
    await db.prepare('UPDATE report_shares SET revoked_at=now() WHERE project_id=? AND revoked_at IS NULL').run(projectId);
    await db.prepare('DELETE FROM answer_shares WHERE answer_id IN (SELECT id FROM responses WHERE project_id=?)').run(projectId);
    await db.prepare('DELETE FROM mcp_read_token_projects WHERE project_id=?').run(projectId);
    await db.prepare(`INSERT INTO owned_project_transfers
      (project_id, source_organization_id, destination_organization_id, actor_auth_user_id) VALUES (?,?,?,?)`)
      .run(projectId, project.owned_organization_id, destination.id, actorId);
    return { projectId, organizationSlug: destination.slug };
  });
}

async function handleProjectTransfer(req, actorId, projectId) {
  if (!validUser(actorId)) fail(401, 'Sign in as an organization owner to transfer a project.');
  if (req.headers.get('origin') !== new URL(req.url).origin || req.headers.get('sec-fetch-site') === 'cross-site') {
    fail(403, 'Transfer projects from the MentionMoth app.');
  }
  if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') fail(415, 'Send a JSON request.');
  const reader = req.body?.getReader();
  if (!reader) fail(400, 'Transfer request is incomplete.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let raw = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2048) {
        await reader.cancel().catch(() => {});
        fail(413, 'Transfer request is too large.');
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } catch (error) {
    if (error.status === 413) throw error;
    fail(400, 'Transfer request is invalid.');
  } finally { reader.releaseLock(); }
  const body = db.json(raw, null);
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 3) {
    fail(400, 'Choose a different organization and confirm the transfer.');
  }
  return transferProject(actorId, projectId, body);
}

module.exports = { transferProject, handleProjectTransfer };
