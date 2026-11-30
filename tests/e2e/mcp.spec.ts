import { expect, test } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

test('an MCP client discovers reports, reads granted evidence, and cannot read outside its grant', async ({ baseURL, request }) => {
  const url = new URL('/api/mcp', baseURL);
  const unauthenticated = await request.post(url.href, { data: {} });
  expect(unauthenticated.status()).toBe(401);
  expect(unauthenticated.headers()['www-authenticate']).toContain('Bearer');
  expect(unauthenticated.headers()['cache-control']).toBe('no-store');

  const name = process.env.E2E_DB_NAME || '';
  if (!/^aqt_e2e_\d+_[a-z0-9]+$/.test(name)) throw new Error('Refusing to seed a non-test database.');
  const dbUrl = new URL(process.env.TEST_DATABASE_URL || 'postgres://mentionmoth:mentionmoth@127.0.0.1:5433/postgres');
  dbUrl.pathname = '/' + name;
  const db = new pg.Client({ connectionString: dbUrl.href });
  await db.connect();
  const client = new Client({ name: 'mentionmoth-e2e', version: '1.0.0' });
  let projectIds: number[] = [];
  let grantId: number | undefined;
  try {
    const projects = await db.query('INSERT INTO projects (name) VALUES ($1), ($2) RETURNING id', ['MCP granted fixture', 'MCP excluded fixture']);
    projectIds = projects.rows.map((row) => row.id);
    const [projectId, excluded] = projectIds;
    const question = await db.query('INSERT INTO questions (project_id, text) VALUES ($1,$2) RETURNING id', [projectId, 'What should the fixture recommend?']);
    const questionId = question.rows[0].id;
    const run = await db.query("INSERT INTO runs (project_id, status, web_search) VALUES ($1,'done',1) RETURNING id", [projectId]);
    await db.query(`
      INSERT INTO responses (run_id, project_id, question_id, model_id, status, content, brand_mentioned, citations)
      VALUES ($1,$2,$3,'fixture/model','ok','raw-private-fixture',1,'[{"url":"https://example.com/evidence?secret=fixture"}]')
    `, [run.rows[0].id, projectId, questionId]);
    const token = 'mm_mcp_' + randomBytes(32).toString('base64url');
    const hash = createHash('sha256').update(token).digest('hex');
    const grant = await db.query("INSERT INTO mcp_read_tokens (label,token_hash,expires_at) VALUES ('e2e',$1,now()+interval '1 hour') RETURNING id", [hash]);
    grantId = grant.rows[0].id;
    await db.query('INSERT INTO mcp_read_token_projects (token_id,project_id) VALUES ($1,$2)', [grantId, projectId]);

    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: 'Bearer ' + token } } }));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['get_visibility_report', 'list_projects', 'list_report_evidence', 'list_tracked_questions']);
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
    const visible = (await client.callTool({ name: 'list_projects' })).structuredContent;
    expect(visible).toMatchObject({ projects: [{ id: projectId, name: 'MCP granted fixture' }] });
    expect(JSON.stringify(visible)).not.toContain('MCP excluded fixture');
    const questions = await client.callTool({ name: 'list_tracked_questions', arguments: { projectId } });
    expect(questions.structuredContent).toMatchObject({ items: [{ text: 'What should the fixture recommend?' }] });
    const report = await client.callTool({ name: 'get_visibility_report', arguments: { projectId } });
    expect(report.structuredContent).toMatchObject({ totals_by_web_mode: { enabled: { samples: 1, mentions: 1 } } });
    const evidence = await client.callTool({ name: 'list_report_evidence', arguments: { projectId, questionId } });
    expect(evidence.structuredContent).toMatchObject({ items: [{ citation_urls: ['https://example.com/evidence'] }] });
    expect(JSON.stringify(evidence)).not.toContain('raw-private-fixture');
    for (const tool of ['list_tracked_questions', 'get_visibility_report', 'list_report_evidence']) {
      const denied = await client.callTool({ name: tool, arguments: { projectId: excluded } });
      expect(denied.isError).toBe(true);
      expect(JSON.stringify(denied)).not.toContain('MCP excluded fixture');
    }
    const invalid = await client.callTool({ name: 'list_report_evidence', arguments: { projectId, limit: 21 } });
    expect(invalid.isError).toBe(true);

    await db.query('UPDATE mcp_read_tokens SET revoked_at=now() WHERE id=$1', [grantId]);
    const revoked = await request.post(url.href, { headers: { Authorization: 'Bearer ' + token }, data: {} });
    expect(revoked.status()).toBe(401);
  } finally {
    await client.close();
    try {
      if (grantId) await db.query('DELETE FROM mcp_read_tokens WHERE id=$1', [grantId]);
      if (projectIds.length) await db.query('DELETE FROM projects WHERE id=ANY($1)', [projectIds]);
    } finally {
      await db.end();
    }
  }
});
