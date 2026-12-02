import { randomUUID } from 'node:crypto';
import { expect, test } from 'bun:test';
import { db, useTestBillingProvider } from './helpers';
import { dispatch } from '../../lib/api';
import { assignOrphanedProjects } from '../../lib/projectOwnership';
import { setOwnedOrganizationProjectPlan } from '../../lib/ownedOrganizations';
import { createProject } from '../../lib/mcp/actions';
import { createCredential } from '../../lib/mcp/credentials';

useTestBillingProvider();
const actor = 'user_QuotaTestOwner';
const admin = { ok: true, admin: true, email: 'admin@example.test' };
const member = { ...admin, admin: false };
const call = (path, body, method = 'POST') => dispatch(new Request('https://fixture.example/api' + path, {
  method, ...(method === 'GET' ? {} : { headers: { origin: 'https://fixture.example', 'content-type': 'application/json' }, body: JSON.stringify(body) }),
}), { projectUserId: async () => actor });
const make = (org, name = 'Project quota fixture') => call('/projects', { name, organizationId: org.id, plan: 'agency' });

async function org(plan = 'free') {
  const id = randomUUID(), slug = 'quota-' + id;
  await db.prepare('INSERT INTO owned_organizations (id,name,slug,project_plan) VALUES (?,?,?,?)').run(id, 'Quota fixture', slug, plan);
  await db.prepare("INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,'owner')").run(id, actor);
  return { id, slug };
}

async function quota(response, organization, plan, used, limit) {
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ projectLimit: { organizationSlug: organization.slug, plan, used, limit } });
}

test('trusted per-org plans enforce every tier even when a client supplies a different plan', async () => {
  for (const [plan, count] of [['free', 1], ['starter', 3], ['team', 10], ['agency', 12]]) {
    const organization = await org(plan);
    for (let i = 0; i < count; i++) expect((await make(organization)).status).toBe(200);
    if (plan === 'agency') expect((await make(organization)).status).toBe(200);
    else await quota(await make(organization), organization, plan, count, count);
  }
});

test('duplicate, import, archived projects, transfer, and orphan assignment respect the same slots', async () => {
  const a = await org(), b = await org();
  const p = await (await make(a)).json();
  expect((await call(`/projects/${p.id}/archive`, {})).status).toBe(200);
  await quota(await call(`/projects/${p.id}/duplicate`, {}), a, 'free', 1, 1);
  await quota(await call('/projects/import', { project: { name: 'Import' }, organizationId: a.id }), a, 'free', 1, 1);
  await quota(await call('/projects/import', { project: { name: 'Import' }, sourceProjectId: p.id, organizationId: b.id }), a, 'free', 1, 1);
  expect((await call(`/projects/${p.id}/unarchive`, {})).status).toBe(200);
  const target = await (await make(b)).json();
  await quota(await call(`/projects/${p.id}/transfer`, { sourceSlug: a.slug, destinationSlug: b.slug, confirmed: true }), b, 'free', 1, 1);
  expect(await db.prepare('SELECT owned_organization_id FROM projects WHERE id=?').get(p.id)).toEqual({ owned_organization_id: a.id });
  const orphan = (await db.prepare('INSERT INTO projects (name) VALUES (?)').run('Unassigned fixture')).lastInsertRowid;
  await expect(assignOrphanedProjects(admin, actor, b.id, [orphan])).rejects.toMatchObject({ status: 409 });
  expect(await db.prepare('SELECT owned_organization_id FROM projects WHERE id=?').get(orphan)).toEqual({ owned_organization_id: null });
  expect((await call(`/projects/${target.id}`, {}, 'DELETE')).status).toBe(200);
  expect((await call(`/projects/${p.id}/transfer`, { sourceSlug: a.slug, destinationSlug: b.slug, confirmed: true })).status).toBe(200);
  expect((await make(a)).status).toBe(200);
});

test('separate transactions cannot overfill the last slot, including MCP against a browser creation', async () => {
  const organization = await org(), results = await Promise.all([make(organization, 'One'), make(organization, 'Two')]);
  expect(results.map(result => result.status).sort()).toEqual([200, 409]);
  const destination = await org();
  const credential = await createCredential({ label: 'Quota fixture', projectIds: [], canCreateProjects: true, createOrganizationId: destination.id, days: 1 });
  const input = { name: 'MCP fixture', domain: 'fixture.example', description: 'MCP quota', requestKey: 'fixture-a' };
  const outcomes = await Promise.allSettled([make(destination), createProject(credential.id, input)]);
  const browser = outcomes[0].value, mcp = outcomes[1];
  if (browser.status === 200) expect(mcp.reason.status).toBe(409);
  else {
    expect(browser.status).toBe(409);
    expect(mcp.value.created).toBe(true);
    expect((await createProject(credential.id, input)).created).toBe(false);
  }
  expect(await db.prepare('SELECT count(*) n FROM projects WHERE owned_organization_id=?').get(destination.id)).toEqual({ n: 1 });
});

test('only platform admins can grant plans; a downgrade keeps existing projects, blocks additions, and records an audit', async () => {
  const organization = await org('starter');
  for (let i = 0; i < 3; i++) expect((await make(organization)).status).toBe(200);
  const change = { organizationId: organization.id, plan: 'free' };
  await expect(setOwnedOrganizationProjectPlan(member, actor, change)).rejects.toMatchObject({ status: 403 });
  await expect(setOwnedOrganizationProjectPlan(admin, actor, { ...change, plan: 'invalid' })).rejects.toMatchObject({ status: 400 });
  expect(await setOwnedOrganizationProjectPlan(admin, actor, change)).toMatchObject({ project_plan: 'free' });
  await quota(await make(organization), organization, 'free', 3, 1);
  expect(await db.prepare('SELECT count(*) n FROM projects WHERE owned_organization_id=?').get(organization.id)).toEqual({ n: 3 });
  expect(await db.prepare('SELECT actor_auth_user_id,prior_plan,new_plan FROM owned_organization_project_plan_changes WHERE organization_id=?').all(organization.id))
    .toEqual([{ actor_auth_user_id: actor, prior_plan: 'starter', new_plan: 'free' }]);
});

test('a transfer and new project racing for the same destination cannot take the last slot twice', async () => {
  const origin = await org(), destination = await org();
  const p = await (await make(origin)).json();
  const [transfer, create] = await Promise.all([
    call(`/projects/${p.id}/transfer`, { sourceSlug: origin.slug, destinationSlug: destination.slug, confirmed: true }),
    make(destination),
  ]);
  expect([transfer.status, create.status].sort()).toEqual([200, 409]);
  expect(await db.prepare('SELECT count(*) n FROM projects WHERE owned_organization_id=?').get(destination.id)).toEqual({ n: 1 });
  expect(await db.prepare('SELECT owned_organization_id FROM projects WHERE id=?').get(p.id))
    .toEqual({ owned_organization_id: transfer.status === 200 ? destination.id : origin.id });
});
