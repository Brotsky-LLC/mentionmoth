// Shareable report links (lib/shares.js): unguessable, revocable, expiring, and the public payload leaks nothing private
// beyond the report and its evidence pages (the AI answers themselves).
const { describe, test, expect } = require('bun:test');
const { db, makeProject, makeQuestion } = require('./helpers');
const shares = require('../../lib/shares');
const { dispatch } = require('../../lib/api');

const call = async (method, path, body) => {
  const res = await dispatch(new Request('http://x/api' + path, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'content-type': 'application/json' } }), { admin: false, email: 'pat@example.com' });
  return { status: res.status, body: await res.json() };
};

async function seeded() {
  await db.prepare(`INSERT INTO tracked_models (id, name) VALUES ('test/share-a','Share A') ON CONFLICT DO NOTHING`).run();
  const pid = await makeProject({
    name: 'Acme', target_domain: 'acme.dev', system_prompt: 'SECRET-SYSTEM-PROMPT', facts: 'SECRET-FACTS',
    openrouter_api_key: 'sk-or-SECRET-KEY-123456', linear_api_key: 'lin_SECRET_KEY_9876',
  });
  const q = await makeQuestion(pid, 'Best widget maker?');
  const run = (await db.prepare(`INSERT INTO runs (project_id, web_search, status, summary) VALUES (?,1,'done','Acme is **rising**.')`).run(pid)).lastInsertRowid;
  await db.prepare(`INSERT INTO responses (run_id, project_id, question_id, model_id, status, content, brand_mentioned, citations)
    VALUES (?,?,?, 'test/share-a', 'ok', 'SECRET-RAW-ANSWER-TEXT', 1, ?)`).run(run, pid, q, JSON.stringify([{ url: 'https://reviews.example/widgets' }]));
  return pid;
}

describe('report share links', () => {
  test('create, open, revoke', async () => {
    const pid = await seeded();
    const s = await shares.create(pid, { label: '  Board  ' }, 'pat@example.com');
    expect(s.token).toMatch(shares.TOKEN);
    expect(s).toMatchObject({ project_id: pid, label: 'Board', created_by: 'pat@example.com', active: true, views: 0, expires_at: null });
    const other = await shares.create(pid, {});
    expect(other.token).not.toBe(s.token);

    const r = await shares.publicReport(s.token);
    expect(r.project).toEqual({ name: 'Acme', target_domain: 'acme.dev' });
    expect(r.questions).toBe(1);
    expect(r.models).toContain('Share A');
    expect(r.kpis.visibility).toBe(1);
    expect(r.summary).toBe('Acme is **rising**.');
    const raw = JSON.stringify(r);
    for (const secret of ['SECRET-SYSTEM-PROMPT', 'SECRET-FACTS', 'SECRET-KEY', 'SECRET_KEY', 'sk-or-', 'lin_']) expect(raw).not.toContain(secret);
    // Evidence pages: the shared report carries each answer, its verdict and its sources.
    const [evidence] = r.appendix.questions[0].cells.find(Boolean).answers;
    expect(evidence).toMatchObject({ content: 'SECRET-RAW-ANSWER-TEXT', brand_mentioned: true, recommended: null, citations: [{ url: 'https://reviews.example/widgets', title: '' }] });
    expect(Object.keys(evidence).sort()).toEqual(['brand_cited', 'brand_mentioned', 'brand_position', 'citations', 'competitors', 'content', 'created_at',
      'id', 'inaccurate', 'recommended', 'resolved_model', 'run_number', 'sample_idx', 'web_search']);

    const card = await shares.shareCard(s.token);
    expect(card).toEqual({
      project: { name: 'Acme', target_domain: 'acme.dev' }, questions: 1,
      kpis: { visibility: 1, recommended_rate: null, cited_rate: 0 },
      per_model: [{ name: 'Share A', visibility: 1 }],
      updated_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
    });
    for (const secret of ['SECRET', 'sk-or-', 'lin_', 'Best widget maker?']) expect(JSON.stringify(card)).not.toContain(secret);

    const [listed] = (await shares.list(pid)).filter((x) => x.id === s.id);
    expect(listed.views).toBe(1); // the share card does not count as a view
    expect(listed.last_viewed_at).toBeTruthy();

    expect((await shares.revoke(pid, s.id)).active).toBe(false);
    expect(await shares.publicReport(s.token)).toBeNull();
    expect(await shares.shareCard(s.token)).toBeNull();
    expect((await shares.revoke(pid, s.id)).revoked_at).toBeTruthy(); // revoking twice is fine
    expect(await shares.publicReport(other.token)).not.toBeNull(); // other links keep working
  });

  test('expired, malformed, unknown and cross-project links', async () => {
    const pid = await seeded();
    const otherProject = await makeProject();
    const s = await shares.create(pid, { days: 7 });
    expect(Date.parse(s.expires_at) - Date.now()).toBeGreaterThan(6.9 * 86400000);
    await db.prepare(`UPDATE report_shares SET expires_at=now()-interval '1 second' WHERE id=?`).run(s.id);
    expect(await shares.publicReport(s.token)).toBeNull();
    expect((await shares.list(pid)).find((x) => x.id === s.id).active).toBe(false);

    for (const t of ['', 'short', 'x'.repeat(33), "' OR 1=1 --".padEnd(32, 'a'), null, undefined]) expect(await shares.publicReport(t)).toBeNull();
    expect(await shares.publicReport('A'.repeat(32))).toBeNull();

    const live = await shares.create(pid, {});
    await expect(shares.revoke(otherProject, live.id)).rejects.toThrow('No such link');
    expect(await shares.publicReport(live.token)).not.toBeNull();
    await expect(shares.create(pid, { days: 0 })).rejects.toThrow('Expiry');
    await expect(shares.create(pid, { days: 400 })).rejects.toThrow('Expiry');
    await expect(shares.create(pid, { label: 'x'.repeat(101) })).rejects.toThrow('label');
    await expect(shares.create(2_147_483_647, {})).rejects.toThrow('Project not found');

    await db.prepare('DELETE FROM projects WHERE id=?').run(pid);
    expect(await shares.publicReport(live.token)).toBeNull(); // links go with their project
  });

  test('evidence appendix matches the default-persona snapshot and keeps every sample in scope', async () => {
    const pid = await seeded();
    const [q] = await db.prepare('SELECT id FROM questions WHERE project_id=?').all(pid);
    const hidden = await makeQuestion(pid, 'Ignored question', { ignored: 1 });
    const stale = await makeQuestion(pid, 'Inactive question', { active: 0 });
    const run = (await db.prepare("INSERT INTO runs (project_id, status) VALUES (?,'done')").run(pid)).lastInsertRowid;
    const insert = (qid, sample, persona, content) => db.prepare(`INSERT INTO responses
      (run_id, project_id, question_id, model_id, sample_idx, persona, status, content)
      VALUES (?, ?, ?, 'test/share-a', ?, ?, 'ok', ?)`).run(run, pid, qid, sample, persona, content);
    const long = 'BEGIN ' + 'verbatim answer '.repeat(2000) + 'END';
    await insert(q.id, 0, '', long);
    await insert(q.id, 1, '', 'Second sample');
    await insert(q.id, 0, 'Different persona', 'Excluded persona');
    await insert(hidden, 0, '', 'Excluded ignored answer');
    await insert(stale, 0, '', 'Excluded inactive answer');
    const report = await call('GET', `/projects/${pid}/report`);
    expect(report.status).toBe(200);
    const { appendix } = report.body;
    expect(appendix.questions.map((x) => x.text)).toEqual(['Best widget maker?']);
    const cell = appendix.questions[0].cells[appendix.models.findIndex((m) => m.id === 'test/share-a')];
    expect(cell.samples).toBe(2);
    expect(cell.answers.map((a) => a.content)).toEqual([long, 'Second sample']);
    const link = await shares.create(pid);
    expect((await shares.publicReport(link.token)).appendix).toEqual(appendix); // share links show the same evidence
  });

  test('evidence answers carry the verdict, competitors and only web citations', () => {
    const a = shares.evidenceAnswer({
      id: 'ans_1', content: 'Try Acme or Globex.', resolved_model: 'openai/gpt-x', sample_idx: 1, created_at: '2026-11-30 10:00:00',
      run_number: '4', web_search: 1, brand_mentioned: 1, brand_position: 2, judged: 1, recommended: 0, brand_cited: 1, inaccurate: 1,
      competitors: JSON.stringify(['Globex', 7]),
      citations: JSON.stringify([{ url: 'https://acme.dev/a', title: 'Acme' }, 'https://g.example/x', { url: 'javascript:alert(1)' }, { title: 'no url' }]),
    });
    expect(a).toEqual({
      id: 'ans_1', content: 'Try Acme or Globex.', resolved_model: 'openai/gpt-x', sample_idx: 1, created_at: '2026-11-30T10:00:00Z',
      run_number: 4, web_search: 1, brand_mentioned: true, brand_position: 2, recommended: false, brand_cited: true, inaccurate: true,
      competitors: ['Globex'], citations: [{ url: 'https://acme.dev/a', title: 'Acme' }, { url: 'https://g.example/x', title: '' }],
    });
    const blank = shares.evidenceAnswer({ id: 'ans_2', content: '', judged: 0, recommended: 1, competitors: 'not json', citations: '{"url":"x"}' });
    expect(blank).toMatchObject({ brand_mentioned: false, brand_position: null, recommended: null, competitors: [], citations: [] });
  });

  test('API routes', async () => {
    const pid = await seeded();
    const created = await call('POST', `/projects/${pid}/shares`, { label: 'Client', days: 30 });
    expect(created.status).toBe(200);
    expect(created.body.created_by).toBe('pat@example.com');
    const list = await call('GET', `/projects/${pid}/shares`);
    expect(list.body.map((x) => x.id)).toContain(created.body.id);
    const report = await call('GET', `/projects/${pid}/report`);
    expect(report.body.project.name).toBe('Acme');
    expect((await call('DELETE', `/projects/${pid}/shares/${created.body.id}`)).body.active).toBe(false);
    expect((await call('DELETE', `/projects/${pid}/shares/nope`)).status).toBe(404);
    expect((await call('GET', `/projects/2147483647/shares`)).status).toBe(404);
  });
});
