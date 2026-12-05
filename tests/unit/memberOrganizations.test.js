import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
const { db } = require('./helpers');
const members = require('../../lib/members');
const memberOrgs = require('../../lib/memberOrganizations');
const { dispatch } = require('../../lib/api');

const userId = () => `user_${randomUUID().replaceAll('-', '')}`;
async function org(name = 'Acme') {
  const id = randomUUID();
  await db.prepare('INSERT INTO owned_organizations (id,name,slug) VALUES (?,?,?)').run(id, name, `org-${id.slice(0, 8)}`);
  return id;
}
async function person(email, clerkUserId = userId()) {
  await members.recordSignIn({ email, name: email.split('@')[0], clerkUserId });
  return clerkUserId;
}

describe('people in organizations at /admin', () => {
  test('detail lists memberships and every organization', async () => {
    const a = await org('Alpha'), b = await org('Beta');
    const uid = await person('detail@client.test');
    await db.prepare("INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,'member')").run(a, uid);
    const d = await memberOrgs.detail('Detail@Client.test');
    expect(d.email).toBe('detail@client.test');
    expect(d.can_join_organizations).toBe(true);
    expect(d.memberships.map((m) => [m.id, m.role])).toEqual([[a, 'member']]);
    expect(d.all_organizations.map((o) => o.id)).toEqual(expect.arrayContaining([a, b]));
  });

  test('add, change role, and remove', async () => {
    const id = await org();
    await person('joiner@client.test');
    expect((await memberOrgs.setMembership('joiner@client.test', id, { role: 'admin' })).memberships).toMatchObject([{ id, role: 'admin' }]);
    expect((await memberOrgs.setMembership('joiner@client.test', id, { role: 'member' })).memberships).toMatchObject([{ id, role: 'member' }]);
    expect((await memberOrgs.organizationsByEmail()).get('joiner@client.test')).toMatchObject([{ role: 'member' }]);
    expect((await memberOrgs.removeMembership('joiner@client.test', id)).memberships).toEqual([]);
  });

  test('people who never signed in cannot join yet', async () => {
    const id = await org();
    await members.add({ email: 'later@client.test', access: 'allowed' }, 'admin@client.test');
    expect((await memberOrgs.detail('later@client.test')).can_join_organizations).toBe(false);
    await expect(memberOrgs.setMembership('later@client.test', id, { role: 'member' })).rejects.toMatchObject({ status: 409 });
    await expect(memberOrgs.setMembership('nobody@client.test', id, { role: 'member' })).rejects.toMatchObject({ status: 404 });
  });

  test('an organization keeps at least one owner', async () => {
    const id = await org();
    await person('solo-owner@client.test');
    await memberOrgs.setMembership('solo-owner@client.test', id, { role: 'owner' });
    await expect(memberOrgs.setMembership('solo-owner@client.test', id, { role: 'member' })).rejects.toMatchObject({ status: 400 });
    await expect(memberOrgs.removeMembership('solo-owner@client.test', id)).rejects.toMatchObject({ status: 400 });
    await person('second-owner@client.test');
    await memberOrgs.setMembership('second-owner@client.test', id, { role: 'owner' });
    expect((await memberOrgs.removeMembership('solo-owner@client.test', id)).memberships).toEqual([]);
  });

  test('rejects bad input', async () => {
    const id = await org();
    await person('input@client.test');
    await expect(memberOrgs.setMembership('input@client.test', 'not-a-uuid', { role: 'member' })).rejects.toMatchObject({ status: 400 });
    await expect(memberOrgs.setMembership('input@client.test', id, { role: 'superuser' })).rejects.toMatchObject({ status: 400 });
    await expect(memberOrgs.setMembership('input@client.test', randomUUID(), { role: 'member' })).rejects.toMatchObject({ status: 404 });
  });

  test('the API is for admins only', async () => {
    const id = await org();
    await person('api@client.test');
    const url = `http://test/api/admin/users/${encodeURIComponent('api@client.test')}/organizations/${id}`;
    const put = (ctx) => dispatch(new Request(url, { method: 'PUT', body: JSON.stringify({ role: 'member' }), headers: { 'content-type': 'application/json' } }), ctx);
    expect((await put({ admin: false, email: 'x@client.test' })).status).toBe(403);
    const ok = await put({ admin: true, email: 'admin@client.test' });
    expect(ok.status).toBe(200);
    expect((await ok.json()).memberships).toMatchObject([{ id, role: 'member' }]);
    const list = await (await dispatch(new Request('http://test/api/admin/users'), { admin: true, email: 'admin@client.test' })).json();
    expect(list.find((m) => m.email === 'api@client.test').organizations).toMatchObject([{ role: 'member' }]);
  });
});
