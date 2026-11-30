import { describe, expect, test } from 'bun:test';
const { db } = require('./helpers');
const { decide } = require('../../lib/access');
const members = require('../../lib/members');
const { dispatch } = require('../../lib/api');

const opts = { allow: ['@brotskydesigns.com'], admins: ['brandon@brotskydesigns.com'] };

describe('access decisions', () => {
  test('owners always get in as admins, even with a blocked row', () => {
    expect(decide(['brandon@brotskydesigns.com'], [{ access: 'blocked' }], opts)).toEqual({ ok: true, admin: true, owner: true });
  });
  test('domain rule, explicit allow, block, and admin flag', () => {
    expect(decide(['sam@brotskydesigns.com'], [], opts)).toMatchObject({ ok: true, admin: false });
    expect(decide(['sam@brotskydesigns.com'], [{ access: 'blocked', admin: 1 }], opts)).toMatchObject({ ok: false, admin: false });
    expect(decide(['pat@client.com'], [], opts)).toMatchObject({ ok: false });
    expect(decide(['pat@client.com'], [{ access: 'allowed' }], opts)).toMatchObject({ ok: true, admin: false });
    expect(decide(['pat@client.com'], [{ access: 'allowed', admin: 1 }], opts)).toMatchObject({ ok: true, admin: true });
    expect(decide(['pat@client.com'], [{ access: null, admin: 1 }], opts)).toMatchObject({ ok: false, admin: false }); // admin only counts if they get in
  });
});

describe('members at /admin', () => {
  test('sign-ins are recorded (refused people too) without granting anything', async () => {
    await members.recordSignIn({ email: 'Visitor@Client.com', name: 'Vi Sitor', clerkUserId: 'user_1' });
    const v = (await members.list()).find((m) => m.email === 'visitor@client.com');
    expect(v).toMatchObject({ name: 'Vi Sitor', access: null, admin: false, can_sign_in: false, signed_in: true });
  });
  test('owners are listed even before they sign in, and are locked', async () => {
    const owner = (await members.list()).find((m) => m.owner);
    expect(owner).toMatchObject({ email: 'brandon@brotskydesigns.com', admin: true, can_sign_in: true });
    await expect(members.update('brandon@brotskydesigns.com', { admin: false }, 'x@y.com')).rejects.toThrow(/owner/);
    await expect(members.remove('brandon@brotskydesigns.com', 'x@y.com')).rejects.toThrow(/owner/);
  });
  test('add, grant, make admin, rename, block, remove', async () => {
    const actor = 'brandon@brotskydesigns.com';
    const added = await members.add({ email: ' New@Client.com ', name: 'New Person' }, actor);
    expect(added).toMatchObject({ email: 'new@client.com', access: 'allowed', can_sign_in: true, admin: false, added_by: actor });
    await expect(members.add({ email: 'new@client.com' }, actor)).rejects.toThrow(/already/);
    await expect(members.add({ email: 'not-an-email' }, actor)).rejects.toThrow(/valid email/);
    expect(await members.update('new@client.com', { admin: true, name: 'Renamed' }, actor)).toMatchObject({ admin: true, name: 'Renamed' });
    expect(await members.update('new@client.com', { access: 'blocked' }, actor)).toMatchObject({ can_sign_in: false, admin: true }); // flag kept, but it has no effect while blocked (see decide())
    expect(await members.update('new@client.com', { access: null }, actor)).toMatchObject({ access: null, can_sign_in: false });
    expect(await members.remove('new@client.com', actor)).toEqual({ ok: true });
    expect((await members.list()).some((m) => m.email === 'new@client.com')).toBe(false);
  });
  test("nobody can remove their own admin rights or access, or delete themselves", async () => {
    await members.add({ email: 'self@client.com', admin: true }, 'brandon@brotskydesigns.com');
    await expect(members.update('self@client.com', { admin: false }, 'self@client.com')).rejects.toThrow(/your own/);
    await expect(members.update('self@client.com', { access: 'blocked' }, 'self@client.com')).rejects.toThrow(/your own/);
    await expect(members.remove('self@client.com', 'self@client.com')).rejects.toThrow(/yourself/);
    expect(await members.update('self@client.com', { name: 'Me' }, 'self@client.com')).toMatchObject({ name: 'Me', admin: true });
  });
  test('the admin API is for admins only', async () => {
    const get = (ctx) => dispatch(new Request('http://x/api/admin/users'), ctx);
    expect((await get({ admin: false, email: 'pat@client.com' })).status).toBe(403);
    const ok = await get({ admin: true, email: 'brandon@brotskydesigns.com' });
    expect(ok.status).toBe(200);
    expect(Array.isArray(await ok.json())).toBe(true);
    const seal = await dispatch(new Request('http://x/api/realtime/seal', { method: 'POST', body: JSON.stringify({ topic: 'members' }) }), { admin: false });
    expect(seal.status).toBe(403);
  });
});
