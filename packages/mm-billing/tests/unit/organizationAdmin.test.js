const { expect, test } = require('bun:test');
const { db } = require('../../../../tests/unit/helpers');
const { organizationDetails } = require('../../server/organizationAdmin');

const url = new URL('https://example.test/api/admin/billing/organizations/org_ReadFixture?offset=15');
const id = 'org_ReadFixture';
const admin = { ok: true, admin: true, email: 'platform@example.test' };

test('requires platform admin before requesting Clerk or checking any organization', async () => {
  const directory = {
    getOrganization() { throw new Error('must not read Clerk'); },
    getOrganizationMembershipList() { throw new Error('must not read members'); },
  };
  await expect(organizationDetails({ reason: 'signed-out' }, directory, id, url)).rejects.toMatchObject({ status: 401 });
  await expect(organizationDetails({ ok: true, orgAdmin: true, orgId: id, email: 'org@example.test' }, directory, id, url)).rejects.toMatchObject({ status: 403 });
  await expect(organizationDetails({ ...admin, local: true }, directory, id, url)).rejects.toMatchObject({ status: 503 });
  await expect(organizationDetails(admin, directory, 'person_42', url)).rejects.toMatchObject({ status: 400 });
  await expect(organizationDetails(admin, directory, id, new URL('https://example.test/?offset=-1'))).rejects.toMatchObject({ status: 400 });
});

test('reads one org and a member page, omits Clerk internals and Stripe IDs', async () => {
  const stamp = Date.parse('2026-11-30T10:00:00Z');
  const other = 'org_SecondReadFixture';
  const directory = {
    getOrganization(ref) {
      expect(ref).toEqual({ organizationId: id });
      return { id, name: 'Read fixture', slug: 'read-fixture', createdAt: stamp, privateMetadata: { hidden: 'platform-private-fixture' } };
    },
    getOrganizationMembershipList(ref) {
      expect(ref).toEqual({ organizationId: id, limit: 15, offset: 15 });
      return { totalCount: 31, data: [{ id: 'orgmem_Test', organization: { id }, role: 'org:admin', createdAt: stamp,
        publicUserData: { firstName: 'Casey', lastName: 'Tester', identifier: 'casey@example.test', userId: 'user_hidden' },
        permissions: ['org:secret:manage'], privateMetadata: { hidden: 'member-private-fixture' } }] };
    },
  };
  await db.prepare("INSERT INTO org_billing_modes(org_id,mode,updated_by) VALUES (?,'sandbox','fixture'),(?,'live','fixture')").run(id, other);
  try {
    await db.prepare(`INSERT INTO stripe_sandbox_accounts(org_id,customer_id,subscription_id,plan,subscription_status) VALUES
      (?,'cus_fixture','sub_fixture','team','active'),(?,'cus_other','sub_other','starter','past_due')`).run(id, other);
    const out = await organizationDetails(admin, directory, id, url);
    expect(out).toMatchObject({
      organization: { id, name: 'Read fixture', slug: 'read-fixture', createdAt: '2026-11-30T10:00:00.000Z' },
      memberCount: 31, nextOffset: 30, pageSize: 15,
      billing: { mode: 'sandbox', sandbox: { plan: 'team', status: 'active', cancelAtPeriodEnd: false } },
      economics: { netRevenue: null, providerCost: null, contribution: null },
    });
    expect(out.members).toEqual([{ id: 'orgmem_Test', role: 'org:admin', name: 'Casey Tester', identifier: 'casey@example.test', joinedAt: '2026-11-30T10:00:00.000Z' }]);
    expect(JSON.stringify(out)).not.toMatch(/private-fixture|cus_|sub_|user_hidden|secret:manage|past_due/);

    const wrongOrg = { ...directory, getOrganization: () => ({ id: other }) };
    await expect(organizationDetails(admin, wrongOrg, id, url)).rejects.toMatchObject({ status: 404 });
    const wrongMembers = { ...directory, getOrganizationMembershipList: () => ({ totalCount: 1, data: [{ organization: { id: other } }] }) };
    await expect(organizationDetails(admin, wrongMembers, id, url)).rejects.toMatchObject({ status: 503 });
  } finally {
    await db.prepare('DELETE FROM stripe_sandbox_accounts WHERE org_id IN (?,?)').run(id, other);
    await db.prepare('DELETE FROM org_billing_modes WHERE org_id IN (?,?)').run(id, other);
  }
});
