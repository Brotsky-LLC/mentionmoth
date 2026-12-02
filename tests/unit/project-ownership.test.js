import { randomUUID } from 'node:crypto';
import { expect, test } from 'bun:test';
import { db, useTestBillingProvider } from './helpers';
useTestBillingProvider();
import { dispatch } from '../../lib/api';
import { assignOrphanedProjects, listOrphanedProjects } from '../../lib/projectOwnership';
import { finalizeProjectOwnership } from '../../lib/finalizeProjectOwnership';

const actor = 'user_projectOwnershipTest';
const admin = { ok: true, admin: true, email: 'owner@example.test' };
const member = { ...admin, admin: false };

async function org(plan = 'free') {
  const id = randomUUID();
  await db.prepare('INSERT INTO owned_organizations (id,name,slug,project_plan) VALUES (?,?,?,?)').run(id, 'Test organization', id, plan);
  return id;
}
async function project(orgId = null, archived = false) {
  return (await db.prepare(`
    INSERT INTO projects (name, owned_organization_id, archived_at) VALUES ('Test legacy project',?,?)
  `).run(orgId, archived ? '2026-11-25T00:00Z' : null)).lastInsertRowid;
}
const ownerOf = async (id) => (await db.prepare('SELECT owned_organization_id FROM projects WHERE id=?').get(id)).owned_organization_id;

test('admin bulk assignment is archived-inclusive, audited, atomic and never overwrites existing ownership', async () => {
  await db.tx(async () => {
    const first = await org(), second = await org('starter');
    const orphan = await project(), archived = await project(null, true), owned = await project(first);
    const question = (await db.prepare("INSERT INTO questions (project_id,text) VALUES (?,'History fixture')").run(orphan)).lastInsertRowid;
    const { seq } = await db.prepare('SELECT seq FROM projects WHERE id=?').get(orphan);
    await expect(listOrphanedProjects(member, seq - 1)).rejects.toMatchObject({ status: 403 });
    const listed = await listOrphanedProjects(admin, seq - 1);
    expect(listed.projects.map((row) => row.id)).toEqual([orphan, archived]);
    await expect(assignOrphanedProjects(member, actor, second, [orphan])).rejects.toMatchObject({ status: 403 });
    await expect(assignOrphanedProjects(admin, actor, second, [orphan, owned])).rejects.toMatchObject({ status: 409 });
    await expect(assignOrphanedProjects(admin, actor, second, [orphan, orphan])).rejects.toMatchObject({ status: 400 });
    await expect(assignOrphanedProjects(admin, actor, randomUUID(), [orphan])).rejects.toMatchObject({ status: 404 });
    expect(await ownerOf(orphan)).toBeNull();
    expect(await assignOrphanedProjects(admin, actor, second, [orphan, archived])).toMatchObject({ assigned: 2, organization: { id: second } });
    expect(await ownerOf(orphan)).toBe(second);
    expect(await ownerOf(archived)).toBe(second);
    expect(await ownerOf(owned)).toBe(first);
    expect(await db.prepare('SELECT project_id FROM questions WHERE id=?').get(question)).toEqual({ project_id: orphan });
    expect(await db.prepare('SELECT organization_id, actor_auth_user_id FROM owned_project_assignments WHERE project_id=?').get(orphan))
      .toEqual({ organization_id: second, actor_auth_user_id: actor });
    expect((await listOrphanedProjects(admin, seq - 1)).projects).toEqual([]);
  });
});

test('competing administrators cannot overwrite the winning organization', async () => {
  const first = await org(), second = await org(), orphan = await project();
  const both = await Promise.allSettled([first, second].map(id => assignOrphanedProjects(admin, actor, id, [orphan])));
  expect(both.filter(x => x.status === 'fulfilled')).toHaveLength(1);
  expect(both.find(x => x.status === 'rejected').reason.status).toBe(409);
  expect(await ownerOf(orphan)).toBe(both.find(x => x.status === 'fulfilled').value.organization.id);
});

test('web create, duplicate and import require authorized organization ownership', async () => {
  const own = await org('starter'), other = await org();
  await db.prepare("INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,'member')").run(own, actor);
  const there = await project(other);
  const orphan = await project();
  const ctx = { admin: false, projectUserId: async () => actor, localProjectAccess: false };
  const call = (path, body) => dispatch(new Request('https://fixture.example/api/' + path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }), ctx);
  expect(await (await call('project-organizations')).json()).toEqual([{ id: own, name: 'Test organization', slug: own, role: 'member', usage: { plan: 'starter', used: 0, limit: 3 } }]);
  expect((await call('projects', { name: 'Missing organization' })).status).toBe(400);
  expect((await call('projects', { name: 'Wrong organization', organizationId: other })).status).toBe(403);
  expect((await call(`projects/${there}/duplicate`, {})).status).toBe(404);
  expect((await call(`projects/${orphan}/duplicate`, {})).status).toBe(404);
  const created = await (await call('projects', { name: 'Project ownership route fixture', organizationId: own })).json();
  expect(await ownerOf(created.id)).toBe(own);
  const copy = await (await call(`projects/${created.id}/duplicate`, { organizationId: other })).json();
  expect(await ownerOf(copy.id)).toBe(own);
  expect((await call('projects/import', { project: { name: 'Foreign' }, sourceProjectId: there })).status).toBe(404);
  const imported = await (await call('projects/import', { project: { name: 'Imported', owned_organization_id: other }, sourceProjectId: created.id })).json();
  expect(await ownerOf(imported.id)).toBe(own);
});

test('database finalization is opt-in, refuses legacy orphans, and prevents future null ownership', async () => {
  const client = await db.directClient();
  try {
    await client.query('CREATE TEMP TABLE projects (owned_organization_id uuid)');
    await client.query('INSERT INTO projects VALUES (NULL)');
    expect(await finalizeProjectOwnership(client)).toEqual({ pending: 1, enforced: false });
    await expect(finalizeProjectOwnership(client, { apply: true })).rejects.toThrow('1 unassigned');
    expect(await finalizeProjectOwnership(client)).toEqual({ pending: 1, enforced: false });
    await client.query('UPDATE projects SET owned_organization_id=$1', [randomUUID()]);
    expect(await finalizeProjectOwnership(client, { apply: true })).toEqual({ pending: 0, enforced: true });
    await expect(client.query('INSERT INTO projects VALUES (NULL)')).rejects.toMatchObject({ code: '23502' });
    expect(await finalizeProjectOwnership(client, { apply: true })).toEqual({ pending: 0, enforced: true });
  } finally {
    await client.end();
  }
});
