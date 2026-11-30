const { expect, test } = require('bun:test');
const { db, makeProject, makeQuestion } = require('./helpers');
const { dispatch } = require('../../lib/api');
const shares = require('../../lib/answerShares');

const admin = { admin: true, email: 'owner@example.test' };
const member = { admin: false, email: 'reader@example.test' };
const confirm = { visibility: 'anyone', confirmed: true };

async function seed() {
  const project = await makeProject({ name: 'Private project', facts: 'Private facts', system_prompt: 'Secret instructions' });
  const question = await makeQuestion(project, 'What helps a team release safely?');
  const run = (await db.prepare("INSERT INTO runs (project_id,status,summary) VALUES (?,'done','Private run summary')").run(project)).lastInsertRowid;
  const insert = (sample, content, status = 'ok') => db.prepare(`INSERT INTO responses (run_id, project_id, question_id, model_id,
    resolved_model, sample_idx, status, content, persona, generation_id, citations)
    VALUES (?, ?, ?, 'test/model-alias', 'test/model-version', ?, ?, ?, 'Private persona', 'Private generation ID', ?)`)
    .run(run, project, question, sample, status, content, JSON.stringify([{ url: 'https://example.test/private-citation' }]));
  const answer = (await insert(0, '**Share only this answer.**')).lastInsertRowid;
  const sibling = (await insert(1, 'Do not share sibling answer.')).lastInsertRowid;
  const pending = (await insert(2, null, 'pending')).lastInsertRowid;
  return { project, answer, sibling, pending };
}

test('publication is private by default, requires confirmation, and only returns the selected immutable snapshot', async () => {
  const { project, answer, sibling, pending } = await seed();
  expect(await shares.status(project, answer, admin)).toEqual({ visibility: 'private', canManage: true, canPublish: true });
  await expect(shares.publish(project, answer, { visibility: 'anyone' }, admin)).rejects.toMatchObject({ status: 400 });
  await expect(shares.publish(project, pending, confirm, admin)).rejects.toMatchObject({ status: 409 });
  await expect(shares.publish(project, answer, confirm, member)).rejects.toMatchObject({ status: 403 });

  const result = await shares.publish(project, answer, confirm, admin);
  expect(result.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
  expect(await shares.status(project, answer, member)).toEqual({ visibility: 'anyone', canManage: false, canPublish: false });
  expect(await shares.status(project, sibling, admin)).toMatchObject({ visibility: 'private' });
  expect(await shares.readPublic(result.token)).toEqual({
    question: 'What helps a team release safely?', model: 'test/model-version', content: '**Share only this answer.**',
  });
  await db.prepare("UPDATE responses SET content='Changed underlying answer' WHERE id=?").run(answer);
  expect((await shares.publish(project, answer, confirm, admin)).token).toBe(result.token);
  expect((await shares.readPublic(result.token)).content).toBe('**Share only this answer.**');
});

test('answer/project mismatches, unauthorized writes, and stale tokens cannot alter sharing', async () => {
  const { project, answer } = await seed();
  const other = await makeProject();
  const call = (method, pid, body, ctx = admin) => dispatch(
    new Request(`http://local/api/projects/${pid}/answers/${answer}/share`, { method, ...(body && { body: JSON.stringify(body) }), headers: { 'content-type': 'application/json' } }), ctx);
  expect((await call('GET', other)).status).toBe(404);
  expect((await call('POST', other, confirm)).status).toBe(404);
  expect((await call('POST', project, confirm, member)).status).toBe(403);
  const first = await (await call('POST', project, confirm)).json();
  expect((await call('DELETE', other, { token: first.token })).status).toBe(404);
  expect((await call('DELETE', project, { token: first.token }, member)).status).toBe(403);
  expect((await call('DELETE', project, { token: first.token })).status).toBe(200);
  expect(await shares.readPublic(first.token)).toBeNull();
  const next = await (await call('POST', project, confirm)).json();
  expect(next.token).not.toBe(first.token);
  expect((await call('DELETE', project, { token: first.token })).status).toBe(409);
  expect(await shares.readPublic(next.token)).toBeTruthy();
  expect(await shares.readPublic('A'.repeat(32))).toBeNull();
  expect(await shares.readPublic('not-a-token')).toBeNull();
  await db.prepare('DELETE FROM responses WHERE id=?').run(answer);
  expect(await shares.readPublic(next.token)).toBeNull();
});

test('deleting the parent project invalidates its published snapshots', async () => {
  const { project, answer } = await seed();
  const { token } = await shares.publish(project, answer, confirm, admin);
  await db.prepare('DELETE FROM projects WHERE id=?').run(project);
  expect(await shares.readPublic(token)).toBeNull();
});

test('when an organization is configured, publish requires the verified organization and an admin role', async () => {
  const { project, answer } = await seed();
  const previous = process.env.MM_FREE_BYOK_ORG_ID;
  process.env.MM_FREE_BYOK_ORG_ID = 'org_ansfixture';
  try {
    await expect(shares.publish(project, answer, confirm, { ...admin, orgId: 'org_other' })).rejects.toMatchObject({ status: 403 });
    await expect(shares.publish(project, answer, confirm, { ...member, orgId: 'org_ansfixture' })).rejects.toMatchObject({ status: 403 });
    const orgAdmin = { ...member, orgId: 'org_ansfixture', orgAdmin: true };
    const shared = await shares.publish(project, answer, confirm, orgAdmin);
    expect(await shares.readPublic(shared.token)).toBeTruthy();
    await expect(shares.revoke(project, answer, shared.token, { ...orgAdmin, orgId: 'org_other' })).rejects.toMatchObject({ status: 403 });
    expect(await shares.revoke(project, answer, shared.token, orgAdmin)).toMatchObject({ visibility: 'private' });
  } finally {
    if (previous === undefined) delete process.env.MM_FREE_BYOK_ORG_ID;
    else process.env.MM_FREE_BYOK_ORG_ID = previous;
  }
});
