import { describe, expect, test } from 'bun:test';
const { db, makeProject } = require('./helpers');
const { dispatch } = require('../../lib/api');
const automation = require('../../lib/automation');

const call = async (method, path, body) => {
  const res = await dispatch(new Request(`http://x${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }), { admin: true, email: 'a@b.c' });
  return { status: res.status, body: await res.json() };
};

describe('project order and archive', () => {
  test('PUT /api/projects/order sets the sidebar order; archived projects come last', async () => {
    const a = await makeProject({ name: 'Order A' }), b = await makeProject({ name: 'Order B' }), c = await makeProject({ name: 'Order C' });
    expect((await call('PUT', '/api/projects/order', { ids: [c, a, b] })).status).toBe(200);
    let list = (await call('GET', '/api/projects')).body.map((p) => p.id).filter((id) => [a, b, c].includes(id));
    expect(list).toEqual([c, a, b]);
    expect((await call('POST', `/api/projects/${c}/archive`, {})).body.archived_at).toBeTruthy();
    list = (await call('GET', '/api/projects')).body.filter((p) => [a, b, c].includes(p.id));
    expect(list.map((p) => p.id)).toEqual([a, b, c]);
    expect(list.at(-1).archived_at).toBeTruthy();
    // restoring puts it back at the end of the active projects
    expect((await call('POST', `/api/projects/${c}/unarchive`, {})).body.archived_at).toBeNull();
    list = (await call('GET', '/api/projects')).body.map((p) => p.id).filter((id) => [a, b, c].includes(id));
    expect(list).toEqual([a, b, c]);
  });

  test('GET /api/home?ids= limits the dashboard to the listed projects and reports setup counts', async () => {
    const a = await makeProject({ name: 'Home A' }), b = await makeProject({ name: 'Home B' });
    const { status, body } = await call('GET', `/api/home?ids=${b},not%20an%20id,${b}`);
    expect(status).toBe(200);
    expect(body.projects.map((p) => p.id)).toEqual([b]);
    expect(body.projects[0]).toMatchObject({ name: 'Home B', active_questions: expect.any(Number), models: expect.any(Number), last_run: null });
    expect((await call('GET', '/api/home?ids=')).body.projects).toEqual([]);
    expect((await call('GET', '/api/home')).body.projects.map((p) => p.id)).toEqual(expect.arrayContaining([a, b]));
  });

  test('an empty order is refused', async () => {
    expect((await call('PUT', '/api/projects/order', { ids: [] })).status).toBe(400);
  });

  test('archived projects get no scheduled runs', async () => {
    const pid = await makeProject({ name: 'Archived Schedule', schedule: JSON.stringify({ freq: 'daily', hour: 0 }) });
    await db.prepare('UPDATE projects SET archived_at=now(), last_scheduled_at=NULL WHERE id=?').run(pid);
    const started = [];
    await automation.schedulerTick(async (id) => { started.push(id); return { runId: 1 }; });
    expect(started).not.toContain(pid);
  });
});
