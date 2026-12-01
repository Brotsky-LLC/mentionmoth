import { randomUUID } from 'node:crypto';
import { expect, test } from 'bun:test';
import { db } from './helpers';
import { dispatch } from '../../lib/api';
import { transferProject } from '../../lib/projectTransfer';
import { create, resolve } from '../../lib/shares';
import { publish, readPublic } from '../../lib/answerShares';
import { authenticate, createCredential } from '../../lib/mcp/credentials';
import { evaluateAlerts } from '../../lib/automation';

const owner = 'user_TransferOwner';
const sourceMember = 'user_TransferSourceMember';
const destinationMember = 'user_TransferDestinationMember';

async function org(name, members) {
  const id = randomUUID();
  const slug = name.toLowerCase() + '-' + id;
  await db.prepare('INSERT INTO owned_organizations(id,name,slug) VALUES (?,?,?)').run(id, name, slug);
  for (const [user, role] of members) {
    await db.prepare('INSERT INTO owned_organization_members(organization_id,auth_user_id,role) VALUES (?,?,?)').run(id, user, role);
  }
  return { id, slug };
}

async function fixture() {
  const source = await org('Source', [[owner, 'owner'], [sourceMember, 'admin']]);
  const destination = await org('Destination', [[owner, 'owner'], [destinationMember, 'member'], [sourceMember, 'member']]);
  // The actual source-only identity is distinct from an admin trying to move
  // a project even when they also belong to the destination.
  const sourceOnly = 'user_TransferSourceOnly';
  await db.prepare("INSERT INTO owned_organization_members(organization_id,auth_user_id,role) VALUES (?,?,'member')").run(source.id, sourceOnly);
  const { id } = await db.prepare(`INSERT INTO projects(name,owned_organization_id,schedule,openrouter_api_key,linear_api_key,linear_team,position,alerts)
    VALUES ('Transfer fixture',?,?, 'fixture-router-key','fixture-linear-key','source-team',4,'{"run_complete":true}') RETURNING id`)
    .get(source.id, JSON.stringify({ freq: 'daily', hour: 9 }));
  const questionId = (await db.prepare("INSERT INTO questions(project_id,text) VALUES (?,'Transferred question')").run(id)).lastInsertRowid;
  const runId = (await db.prepare("INSERT INTO runs(project_id,status,number,cost,completed,total) VALUES (?,'done',1,2.5,1,1)").run(id)).lastInsertRowid;
  const answerId = (await db.prepare("INSERT INTO responses(run_id,project_id,question_id,model_id,status,content) VALUES (?,?,?,'fixture/model','ok','Transferred answer')").run(runId, id, questionId)).lastInsertRowid;
  const actionId = (await db.prepare("INSERT INTO actions(project_id,title,question_id) VALUES (?,'Transferred action',?)").run(id, questionId)).lastInsertRowid;
  const noteId = (await db.prepare("INSERT INTO action_notes(action_id,body) VALUES (?,'Transferred note')").run(actionId)).lastInsertRowid;
  await db.prepare("INSERT INTO ai_provider_attempts(project_id,feature,model,web_search_requested,created_at,cost_usd,succeeded) VALUES (?,'run','fixture/model',false,now(),2.5,true)").run(id);
  await db.prepare('INSERT INTO owned_project_assignments (project_id,organization_id,actor_auth_user_id) VALUES (?,?,?)').run(id, source.id, owner);
  await db.notify(id, 'info', 'Transfer-only alert');
  return { id, source, destination, sourceOnly, questionId, runId, answerId, actionId, noteId,
    body: { sourceSlug: source.slug, destinationSlug: destination.slug, confirmed: true } };
}

const request = (path, { method = 'GET', body, origin = 'https://fixture.example' } = {}) => new Request('https://fixture.example/api' + path, {
  method, headers: { origin, 'content-type': 'application/json' }, ...(body && { body: JSON.stringify(body) }),
});
const call = (actor, path, opts) => dispatch(request(path, opts), { admin: false, projectUserId: async () => actor });

test('only dual owners can confirm a same-origin transfer; direct, child and collection access follow ownership', async () => {
  await db.tx(async () => {
    const f = await fixture();
    const endpoint = `/projects/${f.id}/transfer`;
    const submit = (actor, extra = {}) => call(actor, endpoint, { method: 'POST', body: f.body, ...extra });
    const answer = `/responses/${f.answerId}`;
    expect((await call(f.sourceOnly, answer)).status).toBe(200);
    expect((await call(destinationMember, answer)).status).toBe(404);
    expect((await (await call(destinationMember, `/home?ids=${f.id}`)).json()).projects).toEqual([]);
    expect((await (await call(f.sourceOnly, `/home?ids=${f.id}`)).json()).projects.map(p => p.id)).toEqual([f.id]);
    expect((await submit(null)).status).toBe(401);
    expect((await submit(destinationMember)).status).toBe(404);
    expect((await submit(sourceMember)).status).toBe(403);
    expect((await submit(owner, { body: { ...f.body, confirmed: false } })).status).toBe(400);
    expect((await submit(owner, { origin: 'https://other.example' })).status).toBe(403);
    const nonowned = await org('Outside', [[owner, 'member']]);
    expect((await submit(owner, { body: { ...f.body, destinationSlug: nonowned.slug } })).status).toBe(403);
    const result = await submit(owner);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ projectId: f.id, organizationSlug: f.destination.slug });
    expect((await submit(owner)).status).toBe(409);
    expect((await call(f.sourceOnly, `/projects/${f.id}/summary`)).status).toBe(404);
    expect((await call(f.sourceOnly, answer)).status).toBe(404);
    expect((await call(f.sourceOnly, `/runs/${f.runId}`)).status).toBe(404);
    expect((await call(f.sourceOnly, `/questions/${f.questionId}`)).status).toBe(404);
    expect((await call(f.sourceOnly, `/actions/${f.actionId}`)).status).toBe(404);
    expect((await call(f.sourceOnly, `/action-notes/${f.noteId}`, { method: 'DELETE' })).status).toBe(404);
    expect((await call(f.sourceOnly, '/questions/bulk', { method: 'POST', body: { action: 'delete', ids: [f.questionId] } })).status).toBe(404);
    expect(await (await call(f.sourceOnly, '/projects')).json()).toEqual([]);
    expect(await (await call(f.sourceOnly, '/home')).json()).toEqual({ projects: [], unread: 0 });
    expect((await (await call(f.sourceOnly, `/home?ids=${f.id}`)).json()).projects).toEqual([]);
    expect((await (await call(destinationMember, `/home?ids=${f.id}`)).json()).projects.map(p => p.id)).toEqual([f.id]);
    expect(await (await call(f.sourceOnly, '/notifications')).json()).not.toContainEqual(expect.objectContaining({ project_id: f.id }));
    expect((await call(destinationMember, answer)).status).toBe(200);
    expect((await call(destinationMember, `/actions/${f.actionId}`)).status).toBe(200);
  });
});

test('transfer preserves analysis and accounting history, revokes external access, pauses schedules and records roles', async () => {
  const f = await fixture();
  const share = await create(f.id, {}, 'origin@example.test');
  const snapshot = await publish(f.id, f.answerId, { visibility: 'anyone', confirmed: true }, { admin: true });
  const credential = await createCredential({ label: 'Dedicated transfer fixture', projectIds: [f.id], days: 1 });
  const history = await db.prepare('SELECT * FROM ai_provider_attempts WHERE project_id=?').all(f.id);
  expect(await authenticate('Bearer ' + credential.token)).not.toBeNull();
  const inProgress = (await db.prepare("INSERT INTO runs(project_id,status,number) VALUES (?,'running',2)").run(f.id)).lastInsertRowid;
  await expect(transferProject(owner, f.id, f.body)).rejects.toMatchObject({ status: 409 });
  expect(await resolve(share.token)).not.toBeNull();
  expect(await db.prepare('SELECT owned_organization_id FROM projects WHERE id=?').get(f.id)).toEqual({ owned_organization_id: f.source.id });
  await db.prepare("UPDATE runs SET status='done' WHERE id=?").run(inProgress);
  await transferProject(owner, f.id, f.body);
  expect(await resolve(share.token)).toBeNull();
  expect(await readPublic(snapshot.token)).toBeNull();
  expect(await authenticate('Bearer ' + credential.token)).toBeNull();
  expect(await db.prepare('SELECT project_id FROM questions WHERE id=?').get(f.questionId)).toEqual({ project_id: f.id });
  expect(await db.prepare('SELECT project_id,cost FROM runs WHERE id=?').get(f.runId)).toEqual({ project_id: f.id, cost: 2.5 });
  expect(await db.prepare('SELECT * FROM ai_provider_attempts WHERE project_id=?').all(f.id)).toEqual(history);
  expect(await db.prepare('SELECT organization_id,actor_auth_user_id FROM owned_project_assignments WHERE project_id=?').get(f.id))
    .toEqual({ organization_id: f.source.id, actor_auth_user_id: owner });
  expect(await db.prepare('SELECT source_organization_id,destination_organization_id,actor_auth_user_id FROM owned_project_transfers WHERE project_id=?').get(f.id))
    .toEqual({ source_organization_id: f.source.id, destination_organization_id: f.destination.id, actor_auth_user_id: owner });
  const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(f.id);
  expect(db.json(p.schedule, {})).toEqual({ freq: 'off', hour: 9 });
  expect(p).toMatchObject({ owned_organization_id: f.destination.id, position: null, openrouter_api_key: null, linear_api_key: null, linear_team: null });
  const previousFetch = globalThis.fetch;
  const webhookCalls = [];
  try {
    await db.tx(async () => {
      await db.setSetting('webhook_url', 'https://isolated-fixture.invalid/hook');
      globalThis.fetch = async (...args) => { webhookCalls.push(args); return new Response('ok'); };
      expect((await evaluateAlerts(f.runId)).length).toBeGreaterThan(0);
      // Do not leave shared installation settings changed for other tests.
      await db.setSetting('webhook_url', null);
    });
  } finally { globalThis.fetch = previousFetch; }
  expect(webhookCalls).toHaveLength(0);
});

test('competing transfers cannot both commit against the old tenant', async () => {
  const f = await fixture();
  const third = await org('Third', [[owner, 'owner']]);
  const results = await Promise.allSettled([
    transferProject(owner, f.id, f.body),
    transferProject(owner, f.id, { ...f.body, destinationSlug: third.slug }),
  ]);
  expect(results.filter(x => x.status === 'fulfilled')).toHaveLength(1);
  expect(results.find(x => x.status === 'rejected').reason.status).toBe(409);
  expect((await db.prepare('SELECT COUNT(*) n FROM owned_project_transfers WHERE project_id=?').get(f.id)).n).toBe(1);
});

test('hosted live query keeps checking membership if a project transfers after it was issued', async () => {
  const { TOPICS, scopedTopic } = await import('../../lib/realtime');
  const f = await fixture();
  const read = (topic, userId, id) => {
    const params = id ? [id] : [];
    return db.query(scopedTopic(topic, TOPICS[topic], params, userId), params).then(r => r.rows);
  };
  expect(await read('project-runs', f.sourceOnly, f.id)).toHaveLength(1);
  expect(await read('project-runs', destinationMember, f.id)).toEqual([]);
  expect(await read('response', f.sourceOnly, f.answerId)).toHaveLength(1);
  await transferProject(owner, f.id, f.body);
  expect(await read('project-runs', f.sourceOnly, f.id)).toEqual([]);
  expect(await read('projects', f.sourceOnly)).not.toContainEqual(expect.objectContaining({ id: f.id }));
  expect(await read('run', f.sourceOnly, f.runId)).toEqual([]);
  expect(await read('notifications', f.sourceOnly)).toEqual([]);
  expect(await read('response', f.sourceOnly, f.answerId)).toEqual([]);
  expect(await read('project-runs', destinationMember, f.id)).toHaveLength(1);
  expect(await read('response', destinationMember, f.answerId)).toHaveLength(1);
});
