import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
const { db } = require('./helpers');
const { setOrganizationMemberRole, transferOrganizationOwnership } = require('../../lib/organizationRoles');
const { listOrganizationMembers } = require('../../lib/onboardingInvitations');

const actor = () => ({ userId: `user_${randomUUID().replaceAll('-', '')}`, verifiedEmails: ['x@example.test'] });
async function fixture() {
  const id = randomUUID(), slug = `roles-${id.slice(0, 8)}`;
  const owner = actor(), admin = actor(), member = actor(), outsider = actor();
  await db.prepare('INSERT INTO owned_organizations (id,name,slug) VALUES (?,?,?)').run(id, 'Roles Org', slug);
  for (const [who, role] of [[owner, 'owner'], [admin, 'admin'], [member, 'member']]) {
    await db.prepare('INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,?)').run(id, who.userId, role);
  }
  const roleOf = async (who) => (await db.prepare('SELECT role FROM owned_organization_members WHERE organization_id=? AND auth_user_id=?').get(id, who.userId))?.role;
  return { id, slug, owner, admin, member, outsider, roleOf };
}

describe('organization roles', () => {
  test('the roster tells the viewer their role', async () => {
    const f = await fixture();
    expect((await listOrganizationMembers(db, f.owner, f.slug)).viewerRole).toBe('owner');
    expect((await listOrganizationMembers(db, f.member, f.slug)).viewerRole).toBe('member');
  });

  test('owners switch others between admin and member, and every change is recorded', async () => {
    const f = await fixture();
    expect(await setOrganizationMemberRole(db, f.owner, f.slug, f.member.userId, 'admin')).toEqual({ id: f.member.userId, role: 'admin' });
    expect(await f.roleOf(f.member)).toBe('admin');
    await setOrganizationMemberRole(db, f.owner, f.slug, f.admin.userId, 'member');
    expect(await f.roleOf(f.admin)).toBe('member');
    const log = await db.prepare('SELECT subject_auth_user_id, prior_role, new_role, reason FROM owned_organization_role_changes WHERE organization_id=? ORDER BY id').all(f.id);
    expect(log).toEqual([
      { subject_auth_user_id: f.member.userId, prior_role: 'member', new_role: 'admin', reason: 'role_change' },
      { subject_auth_user_id: f.admin.userId, prior_role: 'admin', new_role: 'member', reason: 'role_change' },
    ]);
  });

  test('only owners change roles; nobody changes their own; owner is reached only by transfer', async () => {
    const f = await fixture();
    await expect(setOrganizationMemberRole(db, f.admin, f.slug, f.member.userId, 'admin')).rejects.toMatchObject({ status: 403 });
    await expect(setOrganizationMemberRole(db, f.member, f.slug, f.admin.userId, 'member')).rejects.toMatchObject({ status: 403 });
    await expect(setOrganizationMemberRole(db, f.outsider, f.slug, f.member.userId, 'admin')).rejects.toMatchObject({ status: 404 });
    await expect(setOrganizationMemberRole(db, f.owner, f.slug, f.owner.userId, 'member')).rejects.toMatchObject({ status: 400 });
    await expect(setOrganizationMemberRole(db, f.owner, f.slug, f.member.userId, 'owner')).rejects.toMatchObject({ status: 400 });
    await expect(setOrganizationMemberRole(db, f.owner, f.slug, f.outsider.userId, 'admin')).rejects.toMatchObject({ status: 404 });
    expect([await f.roleOf(f.owner), await f.roleOf(f.admin), await f.roleOf(f.member)]).toEqual(['owner', 'admin', 'member']);
  });

  test('transfer makes the member the owner and the previous owner an admin', async () => {
    const f = await fixture();
    await expect(transferOrganizationOwnership(db, f.admin, f.slug, f.member.userId)).rejects.toMatchObject({ status: 403 });
    await expect(transferOrganizationOwnership(db, f.owner, f.slug, f.owner.userId)).rejects.toMatchObject({ status: 400 });
    expect(await transferOrganizationOwnership(db, f.owner, f.slug, f.member.userId)).toEqual({ owner: f.member.userId, yourRole: 'admin' });
    expect([await f.roleOf(f.owner), await f.roleOf(f.member)]).toEqual(['admin', 'owner']);
    // The old owner can't act as owner any more; the new one can.
    await expect(setOrganizationMemberRole(db, f.owner, f.slug, f.admin.userId, 'member')).rejects.toMatchObject({ status: 403 });
    await setOrganizationMemberRole(db, f.member, f.slug, f.owner.userId, 'member');
    const transfers = await db.prepare("SELECT count(*)::int AS n FROM owned_organization_role_changes WHERE organization_id=? AND reason='ownership_transfer'").get(f.id);
    expect(transfers.n).toBe(2);
    const owners = await db.prepare("SELECT count(*)::int AS n FROM owned_organization_members WHERE organization_id=? AND role='owner'").get(f.id);
    expect(owners.n).toBe(1);
  });
});
