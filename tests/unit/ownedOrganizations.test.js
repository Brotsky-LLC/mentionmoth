const { expect, test } = require('bun:test');
const { db } = require('./helpers');
const { createOwnedOrganization, listOwnedOrganizations } = require('../../lib/ownedOrganizations');

const platform = { ok: true, admin: true, email: 'admin@example.test' };
const input = { name: ' Owned fixture ', slug: 'Owned-Fixture' };

test('only verified platform admins can create or list app organizations; identity comes from the session', async () => {
  const orgOnly = { ok: true, orgAdmin: true, email: 'org-admin@example.test' };
  await expect(listOwnedOrganizations(orgOnly, 0)).rejects.toMatchObject({ status: 403 });
  await expect(createOwnedOrganization(orgOnly, 'user_Fixture', input)).rejects.toMatchObject({ status: 403 });
  await expect(createOwnedOrganization({ ...platform, local: true }, 'user_Fixture', input)).rejects.toMatchObject({ status: 503 });
  await expect(createOwnedOrganization(platform, null, input)).rejects.toMatchObject({ status: 401 });
  await expect(createOwnedOrganization(platform, 'user_Fixture', { ...input, owner: 'user_Other' })).rejects.toMatchObject({ status: 400 });
  await expect(createOwnedOrganization(platform, 'user_Fixture', { ...input, slug: 'bad--slug' })).rejects.toMatchObject({ status: 400 });
});

test('organizes an app-owned identity and atomically gives the verified creator its owner role', async () => {
  try {
    const results = await Promise.allSettled([
      createOwnedOrganization(platform, 'user_First', input),
      createOwnedOrganization(platform, 'user_Second', input),
    ]);
    const winner = results.findIndex((result) => result.status === 'fulfilled');
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results[1 - winner].reason).toMatchObject({ status: 409 });
    const org = results[winner].value;
    expect(org).toMatchObject({ name: 'Owned fixture', slug: 'owned-fixture', member_count: 1 });
    expect(org.id).toMatch(/^[a-f0-9-]{36}$/);
    expect(await db.prepare('SELECT auth_user_id, role FROM owned_organization_members WHERE organization_id=?').all(org.id))
      .toEqual([{ auth_user_id: winner === 0 ? 'user_First' : 'user_Second', role: 'owner' }]);
    expect((await listOwnedOrganizations(platform, 0)).organizations).toContainEqual(expect.objectContaining(org));
    expect(await db.prepare('SELECT COUNT(*) AS n FROM projects WHERE name=?').get(org.name)).toEqual({ n: 0 });
    expect(await db.prepare('SELECT COUNT(*) AS n FROM org_billing_modes WHERE org_id=?').get(org.id)).toEqual({ n: 0 });
  } finally {
    await db.prepare('DELETE FROM owned_organizations WHERE slug=?').run('owned-fixture');
  }
});
