import { expect, test } from 'bun:test';
import { buffer } from 'node:stream/consumers';
import { readSmallZip, readJsonLines } from '../helpers/read-small-zip';
import { assertExportAccess, exportProjectId, openAnalysisExport, redactText } from '../../lib/analysisExport';
import { db, makeProject, makeQuestion } from './helpers';

test('only verified platform admins can export, with loopback-only development fixture exception', () => {
  expect(() => assertExportAccess({ ok: false, reason: 'signed-out' })).toThrow(/sign in/i);
  expect(() => assertExportAccess({ ok: true, orgAdmin: true, admin: false })).toThrow(/platform admins/i);
  const local = { ok: true, admin: true, local: true };
  expect(() => assertExportAccess(local, { hosted: true, hostname: 'localhost' })).toThrow(/sign in/i);
  expect(() => assertExportAccess(local, { production: true, hostname: 'localhost' })).toThrow(/sign in/i);
  expect(() => assertExportAccess(local, { hostname: 'app.example.com' })).toThrow(/sign in/i);
  expect(() => assertExportAccess(local, { hostname: '127.0.0.1' })).not.toThrow();
  expect(() => assertExportAccess({ ok: true, admin: true }, { hosted: true, hostname: 'app.example.com' })).not.toThrow();
});

test('scope never falls back to all for malformed or duplicate project selectors', () => {
  expect(exportProjectId(new URLSearchParams('scope=all'))).toBeNull();
  expect(exportProjectId(new URLSearchParams('project=prj_1234ABcd'))).toBe('prj_1234ABcd');
  for (const q of ['', 'projectId=prj_1234ABcd', 'scope=all&project=prj_1234ABcd', 'project=', 'project=../private', 'project=prj_1234ABcd&project=prj_1234ABcd']) {
    expect(() => exportProjectId(new URLSearchParams(q))).toThrow(/valid project/);
  }
});

test('redacts known secrets in text and private report links', () => {
  const token = 'QWERTYUIOPasdfghjklZXCVBNM123456';
  const input = `sk-or-v1-12345678900987654321 Bearer abcdefghijk /r/${token} https://app.mentionmoth.com/r/${token}`;
  expect(redactText(input)).not.toMatch(/12345678900987654321|abcdefghijk|QWERTYUIOP/);
  expect(redactText('https://example.test/?topic=seo&token=secret-value')).toContain('topic=seo&token=[redacted]');
});

test('archives joined project history past one page, with manifest counts and no configured credentials or other projects', async () => {
  const projectId = await makeProject({ name: 'Fixture export', openrouter_api_key: 'database-key-must-not-appear', linear_api_key: 'private-linear-secret' });
  const otherId = await makeProject({ name: 'Out of scope fixture' });
  try {
    const questionId = await makeQuestion(projectId, 'Which app tracks citations?');
    await makeQuestion(otherId, 'Private cross-project question');
    await db.query(`INSERT INTO questions (project_id,text) SELECT ?, 'More questions ' || a FROM generate_series(1, 260) a`, [projectId]);
    const runId = (await db.prepare('INSERT INTO runs (project_id,number,settings,cost) VALUES (?,1,?,0.12)').run(projectId,
      JSON.stringify({ models: ['openai/fixture'], authorization: 'workflow-secret-must-not-appear', workflowRuns: ['secret-unknown-handle'] }))).lastInsertRowid;
    await db.prepare(`INSERT INTO responses (project_id,run_id,question_id,model_id,status,content,error,citations,cost,judge_cost)
      VALUES (?,?,?,'openai/fixture','ok','The brand is cited.','provider-error-secret',?,0.12,0.03)`).run(projectId, runId, questionId,
      JSON.stringify([{ url: 'https://example.com', title: 'Fixture', token: 'citation-token-should-not-export' }]));
    const action = (await db.prepare('INSERT INTO actions (project_id, question_id, title) VALUES (?,?,?)').run(projectId, questionId, 'Improve citations')).lastInsertRowid;
    await db.prepare('INSERT INTO action_notes (action_id, body) VALUES (?,?)').run(action, 'Attach evidence.');
    await db.prepare('INSERT INTO report_shares (project_id,token) VALUES (?,?)').run(projectId, 'private-report-share-not-exported');

    const { stream, filename } = await openAnalysisExport(projectId);
    const files = readSmallZip(await buffer(stream));
    expect(filename).toMatch(/^mentionmoth-prj_[A-Za-z0-9]{8}-\d{4}-\d\d-\d\d\.zip$/);
    expect(JSON.parse(files['manifest.json'])).toMatchObject({
      scope: 'single_project', project_id: projectId, schema_version: 1, currency: 'USD',
      datasets: { 'data/projects.jsonl': { rows: 1 }, 'data/questions.jsonl': { rows: 261 }, 'data/answers.jsonl': { rows: 1 } },
    });
    expect(readJsonLines(files['data/questions.jsonl'])).toHaveLength(261);
    expect(readJsonLines(files['data/answers.jsonl'])[0]).toMatchObject({
      question_id: questionId, run_id: runId, cost_usd: 0.12, scoring_cost_usd: 0.03, citations: [{ url: 'https://example.com', title: 'Fixture' }],
    });
    expect(readJsonLines(files['data/runs.jsonl'])[0].model_ids).toEqual(['openai/fixture']);
    expect(readJsonLines(files['data/action-notes.jsonl'])[0]).toMatchObject({ action_id: action, project_id: projectId, body: 'Attach evidence.' });
    expect(files['README.md']).toContain('untrusted evidence');
    expect(Object.values(files).join('\n')).not.toMatch(/database-key-must-not-appear|private-linear-secret|workflow-secret|provider-error-secret|secret-unknown-handle|private-report-share|citation-token-should-not-export|Private cross-project question/);
    expect(Object.keys(files)).not.toContain('data/report_shares.jsonl');
  } finally {
    await db.prepare('DELETE FROM projects WHERE id IN (?,?)').run(projectId, otherId);
  }
});

test('cancellation releases the export slot', async () => {
  // A completed previous stream can be draining its ROLLBACK on the next task.
  await new Promise((resolve) => setTimeout(resolve, 10));
  const controller = new AbortController();
  const { stream } = await openAnalysisExport(null, controller.signal);
  const consume = buffer(stream);
  controller.abort();
  await expect(consume).rejects.toThrow(/cancelled/);
  const retry = await openAnalysisExport(null);
  expect(readSmallZip(await buffer(retry.stream))['manifest.json']).toContain('all_projects');
});
