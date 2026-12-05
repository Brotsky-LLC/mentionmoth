import { afterAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
const { db, makeProject } = require('./helpers');
const policy = require('../../lib/accessPolicy');
const { decide } = require('../../lib/access');
const members = require('../../lib/members');
const ProjectAccess = require('../../lib/projectAccess');

afterAll(async () => { await db.setSetting('access_policy', null); await policy.load({ fresh: true }); });

test('default access: approved list, invite only, or anyone; allowed and blocked rows still win', async () => {
  await policy.save({ mode: 'list', entries: '@acme.test, Friend@Example.test' });
  await members.rowsFor([]);
  expect(decide(['sam@acme.test'], []).ok).toBe(true);
  expect(decide(['friend@example.test'], []).ok).toBe(true);
  expect(decide(['stranger@else.test'], []).ok).toBe(false);
  expect(decide(['sam@acme.test'], [{ access: 'blocked' }]).ok).toBe(false);

  await policy.save({ mode: 'invite_only', entries: [] });
  expect(decide(['sam@acme.test'], []).ok).toBe(false);
  expect(decide(['sam@acme.test'], [{ access: 'allowed' }]).ok).toBe(true);

  await policy.save({ mode: 'anyone', entries: [] });
  expect(decide(['stranger@else.test'], []).ok).toBe(true);
  expect(decide([], []).ok).toBe(false); // no verified email, no access
  expect(decide(['stranger@else.test'], [{ access: 'blocked' }]).ok).toBe(false);
});

test('saving validates entries', async () => {
  await expect(policy.save({ mode: 'list', entries: ['not an email'] })).rejects.toMatchObject({ status: 400 });
  await expect(policy.save({ mode: 'list', entries: [] })).rejects.toMatchObject({ status: 400 });
  await expect(policy.save({ mode: 'everyone' })).rejects.toMatchObject({ status: 400 });
});

test('blocked or archived organizations give their members no project access', async () => {
  const org = randomUUID(), user = `user_${randomUUID().replaceAll('-', '')}`;
  await db.prepare('INSERT INTO owned_organizations (id,name,slug) VALUES (?,?,?)').run(org, 'Gate', `gate-${org.slice(0, 8)}`);
  await db.prepare("INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,'owner')").run(org, user);
  const project = await makeProject();
  await db.prepare('UPDATE projects SET owned_organization_id=? WHERE id=?').run(org, project);
  const ctx = { projectUserId: async () => user, localProjectAccess: false };
  expect(await ProjectAccess.requireProjectResource(ctx, 'projects', project)).toMatchObject({ id: project });
  for (const column of ['blocked_at', 'archived_at']) {
    await db.prepare(`UPDATE owned_organizations SET ${column}=now() WHERE id=?`).run(org);
    await expect(ProjectAccess.requireProjectResource(ctx, 'projects', project)).rejects.toMatchObject({ status: 404 });
    const scope = await ProjectAccess.collectionScope(ctx, 'p');
    expect(await db.prepare(`SELECT count(*)::int AS n FROM projects p WHERE p.id=? AND ${scope.filter}`).get(project, ...scope.args)).toEqual({ n: 0 });
    await db.prepare(`UPDATE owned_organizations SET ${column}=NULL WHERE id=?`).run(org);
  }
  expect(await ProjectAccess.requireProjectResource(ctx, 'projects', project)).toMatchObject({ id: project });
});
