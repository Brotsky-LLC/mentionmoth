const db = require('../lib/db');
const { createCredential, revokeCredential } = require('../lib/mcp/credentials');

const usage = `Usage:
  npm run mcp:credential -- projects
  npm run mcp:credential -- create <client-label> <project-id[,project-id]> [days=30]
  npm run mcp:credential -- create-writer <client-label> <project-id[,project-id]|none> <create|edit|create,edit> [days=30] [creation-org-uuid]
  npm run mcp:credential -- list
  npm run mcp:credential -- revoke <credential-id>`;

async function main(args) {
  const [command, label, projectIds, modeOrDays, days = '30', createOrganizationId = null, ...extra] = args;
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL explicitly to the intended instance. No default database is used by this CLI.');
  if (command === 'create' && label && projectIds && args.length <= 4) {
    const grant = await createCredential({ label, projectIds: projectIds.split(',').map((s) => s.trim()), days: Number(modeOrDays ?? '30') });
    console.log(JSON.stringify(grant)); // Only visible on creation; never stored in plaintext.
  } else if (command === 'create-writer' && label && projectIds && !extra.length
    && ['create', 'edit', 'create,edit'].includes(modeOrDays)) {
    const scopes = modeOrDays.split(',');
    const grant = await createCredential({
      label, projectIds: projectIds === 'none' ? [] : projectIds.split(',').map((s) => s.trim()), days: Number(days),
      canCreateProjects: scopes.includes('create'), canEditProjects: scopes.includes('edit'), createOrganizationId,
    });
    console.log(JSON.stringify(grant));
  } else if (command === 'revoke' && label && !projectIds) {
    const revoked = await revokeCredential(String(label).trim());
    console.log(revoked ? 'Credential revoked.' : 'No active credential found.');
    if (!revoked) process.exitCode = 1;
  } else if (command === 'list' && !label) {
    console.table(await db.prepare(`
      SELECT t.id, t.label, t.expires_at, t.revoked_at, t.can_create_projects, t.can_edit_projects, t.create_organization_id, array_remove(array_agg(g.project_id ORDER BY g.project_id), NULL) project_ids
      FROM mcp_read_tokens t LEFT JOIN mcp_read_token_projects g ON g.token_id=t.id GROUP BY t.id ORDER BY t.id
    `).all());
  } else if (command === 'projects' && !label) {
    console.table(await db.prepare('SELECT id, name FROM projects ORDER BY id').all());
  } else {
    throw new Error(usage);
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => db.close());
