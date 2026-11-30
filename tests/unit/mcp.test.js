import { describe, expect, test } from 'bun:test';
import { db, makeProject, makeQuestion } from './helpers';
import { authenticate, createCredential, revokeCredential } from '../../lib/mcp/credentials';
import { citationLinks, dateWindow, evidence, questionList, visibility } from '../../lib/mcp/reports';
import { handleMcp } from '../../lib/mcp/server';

describe('read-only MCP credentials', () => {
  test('checks live grant rows, hashes credentials, expires and revokes without a restart', async () => {
    const p = await makeProject();
    const q = await makeProject();
    const grant = await createCredential({ label: 'Synthetic test client', projectIds: [p, q, p], days: 3 });
    const auth = 'Bearer ' + grant.token;
    expect(await authenticate(auth)).toEqual([p, q]);
    const stored = await db.prepare('SELECT token_hash FROM mcp_read_tokens WHERE id=?').get(grant.id);
    expect(stored.token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(grant.token);
    expect(await authenticate('Bearer mm_mcp_' + 'a'.repeat(43))).toBeNull();
    await db.prepare('DELETE FROM projects WHERE id=?').run(q);
    expect(await authenticate(auth)).toEqual([p]);
    expect(await revokeCredential(grant.id)).toBe(true);
    expect(await revokeCredential(grant.id)).toBe(false);
    expect(await authenticate(auth)).toBeNull();
    const expiring = await createCredential({ label: 'Expire me', projectIds: [p], days: 1 });
    await db.prepare("UPDATE mcp_read_tokens SET expires_at=now()-interval '1 second' WHERE id=?").run(expiring.id);
    expect(await authenticate('Bearer ' + expiring.token)).toBeNull();
    await expect(createCredential({ label: 'Missing', projectIds: [2_147_483_647], days: 1 })).rejects.toThrow('do not exist');
    await expect(createCredential({ label: 'Wildcard', projectIds: [], days: 1 })).rejects.toThrow('existing project IDs');
  });

  test('the route fails closed when disabled and refuses unexpected origins', async () => {
    const previous = process.env.MM_MCP_ENABLED;
    const allowed = process.env.MM_MCP_ALLOWED_ORIGIN;
    try {
      delete process.env.MM_MCP_ENABLED;
      expect((await handleMcp(new Request('https://test.example/api/mcp'))).status).toBe(404);
      process.env.MM_MCP_ENABLED = 'true';
      delete process.env.MM_MCP_ALLOWED_ORIGIN;
      expect((await handleMcp(new Request('https://test.example/api/mcp', { headers: { origin: 'https://wrong.example' } }))).status).toBe(403);
    } finally {
      if (previous === undefined) delete process.env.MM_MCP_ENABLED;
      else process.env.MM_MCP_ENABLED = previous;
      if (allowed === undefined) delete process.env.MM_MCP_ALLOWED_ORIGIN;
      else process.env.MM_MCP_ALLOWED_ORIGIN = allowed;
    }
  });
});

describe('read-only MCP reporting', () => {
  test('validates bounded UTC windows', () => {
    expect(dateWindow({}, Date.parse('2026-11-30T12:00:00Z'))).toEqual({ from: '2026-10-31T12:00:00.000Z', to: '2026-11-30T12:00:00.000Z' });
    for (const from of ['2026-02-30', '2026-09-01', '2026-12-01', '2026-11-04T12:00:00Z']) {
      expect(() => dateWindow({ from, to: '2026-12-01' })).toThrow();
    }
  });

  test('sanitizes stored citations without dereferencing them', () => {
    expect(citationLinks(JSON.stringify([
      { url: 'javascript:alert(1)' }, { url: 'https://name:secret@example.com/x' },
      { url: 'https://example.com/guides?token=hidden#section' }, { url: 'https://example.com/guides' },
      { url: 'not a URL' }, null,
    ]))).toEqual(['https://example.com/guides']);
    expect(citationLinks('{}')).toEqual([]);
  });

  test('filters, paginates, and excludes ignored or inconsistent project links', async () => {
    const p = await makeProject();
    const other = await makeProject();
    const question = await makeQuestion(p, 'Which tools work?', { tags: 'test' });
    const inactive = await makeQuestion(p, 'Not active', { active: 0 });
    const ignored = await makeQuestion(p, 'Ignored question', { ignored: 1 });
    const secret = await makeQuestion(other, 'Other project');
    const run = (await db.prepare("INSERT INTO runs(project_id, status, web_search) VALUES (?, 'done', 1)").run(p)).lastInsertRowid;
    const crossRun = (await db.prepare("INSERT INTO runs(project_id, status, web_search) VALUES (?, 'done', 0)").run(other)).lastInsertRowid;
    const insert = db.prepare(`
      INSERT INTO responses(run_id, project_id, question_id, model_id, resolved_model, status, brand_mentioned, brand_cited, judged, recommended, content, citations, created_at)
      VALUES (?, ?, ?, 'test/model', 'test/model-fixed', ?, 1, 1, 1, 1, 'private raw content', '[{"url":"https://example.com/source?private=1"}]', ?)
    `);
    const first = (await insert.run(run, p, question, 'ok', '2026-11-28T03:30Z')).lastInsertRowid;
    const second = (await insert.run(run, p, question, 'ok', '2026-11-29T03:30Z')).lastInsertRowid;
    await insert.run(run, p, question, 'ok', '2026-12-01T00:00Z');
    await insert.run(run, p, ignored, 'ok', '2026-11-29T03:30Z');
    await insert.run(run, p, question, 'error', '2026-11-29T03:30Z');
    await insert.run(run, p, secret, 'ok', '2026-11-29T03:30Z');
    await insert.run(crossRun, p, question, 'ok', '2026-11-29T03:30Z');

    expect((await questionList(p, { limit: 10 })).items.map((q) => q.id)).toEqual([question]);
    const questions = await questionList(p, { limit: 1, activeOnly: false });
    expect(questions.nextCursor).toBe(question);
    expect((await questionList(p, { limit: 10, activeOnly: false, afterId: question })).items.map((q) => q.id)).toEqual([inactive]);

    const dates = dateWindow({ from: '2026-11-28', to: '2026-12-01' });
    const report = await visibility(p, dates, { questionId: question, modelId: 'test/model' });
    expect(report.totals_by_web_mode).toEqual({ enabled: { samples: 2, mentions: 2, brand_citations: 2, judged_samples: 2, recommendations: 2 } });
    expect(report.latest_observed_at).toBe('2026-11-29T03:30:00Z');
    expect(report.daily.map((row) => row.day_utc)).toEqual(['2026-11-28', '2026-11-29']);
    const recent = await evidence(p, dates, { limit: 1, questionId: question, modelId: 'test/model' });
    expect(recent.nextCursor).toBe(second);
    expect(recent.items[0]).toMatchObject({ id: second, citation_urls: ['https://example.com/source'], resolved_model: 'test/model-fixed' });
    expect(JSON.stringify(recent)).not.toContain('private raw content');
    const older = await evidence(p, dates, { limit: 1, beforeId: recent.nextCursor });
    expect(older.items[0].id).toBe(first);
    expect(older.nextCursor).toBeNull();
  });
});
