// Citations report drill-down: every domain/page carries the exact cited URLs and the answers that cited them.
const { test, expect } = require('bun:test');
const { db, makeProject, makeQuestion } = require('./helpers');
const reports = require('../../lib/reports');

test('citations() returns per-URL items linked to answers', async () => {
  await db.prepare(`INSERT INTO tracked_models (id, name) VALUES ('test/model-a','Model A'), ('test/model-b','Model B') ON CONFLICT DO NOTHING`).run();
  const pid = await makeProject({ target_domain: 'acme.dev' });
  const q1 = await makeQuestion(pid, 'Best merge tool?');
  const q2 = await makeQuestion(pid, 'What is Acme?', { ignored: 1 });
  const run = Number((await db.prepare('INSERT INTO runs (project_id, web_search, status) VALUES (?,1,?)').run(pid, 'done')).lastInsertRowid);
  const resp = async (q, model, mentioned, cites) => Number((await db.prepare(`INSERT INTO responses (run_id, project_id, question_id, model_id, status, content, brand_mentioned, citations)
    VALUES (?,?,?,?, 'ok', 'answer', ?, ?)`).run(run, pid, q, model, mentioned ? 1 : 0, JSON.stringify(cites))).lastInsertRowid);
  const ra = await resp(q1, 'test/model-a', false, [{ url: 'https://docs.github.com/en/merge-queue', title: 'Merge queue' }, { url: 'https://acme.dev/blog' }]);
  const rb = await resp(q1, 'test/model-b', true, [{ url: 'https://docs.github.com/en/rulesets' }]);
  await resp(q2, 'test/model-a', true, [{ url: 'https://docs.github.com/en/ignored' }]); // ignored question

  const r = await reports.citations(pid);
  const gh = r.domains.find((d) => d.domain === 'docs.github.com');
  expect(gh.citations).toBe(2);
  expect(gh.items.map((i) => i.url).sort()).toEqual(['https://docs.github.com/en/merge-queue', 'https://docs.github.com/en/rulesets']);
  const item = gh.items.find((i) => i.response_id === ra);
  expect(item).toMatchObject({ question_id: q1, question: 'Best merge tool?', model_id: 'test/model-a', model: 'Model A', you: false, title: 'Merge queue' });
  expect(gh.items.find((i) => i.response_id === rb).you).toBe(true);

  const page = r.top_pages.find((p) => p.url === 'https://docs.github.com/en/merge-queue');
  expect(page.items).toHaveLength(1);
  expect(page.items[0].response_id).toBe(ra);
  expect(r.own_pages.map((p) => p.url)).toEqual(['https://acme.dev/blog']);
  expect(JSON.stringify(r)).not.toContain('/en/ignored');
});
