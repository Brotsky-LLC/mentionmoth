import { beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import db from '../../lib/db';
import schema from '../../lib/onboardingInvitationSchema';
import { acceptOnboardingInvitation as accept, createOnboardingInvitation as create,
  listOnboardingInvitations as list, listOrganizationMembers as roster, normalizeInviteEmail, resendOnboardingInvitation as resend, revokeOnboardingInvitation as revoke } from '../../lib/onboardingInvitations';

beforeAll(async () => {
  const existing = await db.prepare("SELECT to_regclass('owned_organization_invitations') AS name").get();
  if (!existing.name) await db.exec(schema);
});

function actor(email = 'recipient@example.test') {
  return { userId: `user_${randomUUID().replaceAll('-', '')}`, verifiedEmails: [email] };
}
async function fixture() {
  const manager = actor(), admin = actor(), member = actor();
  const id = randomUUID(), slug = `org-${id}`;
  await db.prepare('INSERT INTO owned_organizations(id,name,slug) VALUES (?,?,?)').run(id, 'Test team', slug);
  for (const [who, role] of [[manager, 'owner'], [admin, 'admin'], [member, 'member']]) {
    await db.prepare('INSERT INTO owned_organization_members(organization_id,auth_user_id,role) VALUES (?,?,?)').run(id, who.userId, role);
  }
  return { id, slug, manager, admin, member };
}

describe('onboarding invitations', () => {
  test('every member sees the whole organization, with sign-in names and emails, owners first', async () => {
    const a = await fixture(), b = await fixture();
    const stamp = randomUUID().slice(0, 8);
    await db.prepare('INSERT INTO members (email, name, clerk_user_id, last_seen_at) VALUES (?,?,?, now() - interval \'1 day\')')
      .run(`old-${stamp}@example.test`, 'Old Name', a.member.userId);
    await db.prepare('INSERT INTO members (email, name, clerk_user_id, last_seen_at) VALUES (?,?,?, now())')
      .run(`new-${stamp}@example.test`, 'Member Person', a.member.userId);
    for (const who of [a.manager, a.admin, a.member]) {
      const result = await roster(db, who, a.slug);
      expect(result.total).toBe(3);
      expect(result.members.map(m => [m.id, m.role])).toEqual([[a.manager.userId, 'owner'], [a.admin.userId, 'admin'], [a.member.userId, 'member']]);
      expect(result.members.filter(m => m.self).map(m => m.id)).toEqual([who.userId]);
    }
    const member = (await roster(db, a.manager, a.slug)).members[2];
    expect(member).toMatchObject({ name: 'Member Person', email: `new-${stamp}@example.test` });
    expect(member.joinedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect((await roster(db, a.manager, a.slug)).members[0]).toMatchObject({ name: null, email: null });
    await expect(roster(db, b.manager, a.slug)).rejects.toMatchObject({ status: 404 });
    await expect(roster(db, a.manager, 'Not A Slug')).rejects.toMatchObject({ status: 400 });
  });

  test('normalize one address and reject malformed domains and whitespace', () => {
    expect(normalizeInviteEmail('  Person+Docs@EXAMPLE.TEST  ')).toBe('person+docs@example.test');
    for (const value of ['a..b@x.test', 'a@-x.test', 'a@x-.test', 'a @x.test', 'a\nb@x.test', 'a@localhost', 'a@x.test, b@x.test', undefined])
      expect(normalizeInviteEmail(value)).toBeNull();
  });

  test('manager sees only their org, never a stored secret; members cannot manage or revoke', async () => {
    const a = await fixture(), b = await fixture();
    const created = await create(db, a.admin, a.slug, 'New.Person@Example.Test');
    expect(created.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.organizationName).toBe('Test team');
    expect(created.invitation).toMatchObject({ email: 'new.person@example.test', status: 'pending' });
    expect(Date.parse(created.invitation.expiresAt) - Date.now()).toBeGreaterThan(6.99 * 86_400_000);
    const row = await db.prepare('SELECT secret_hash FROM owned_organization_invitations WHERE id=?').get(created.invitation.id);
    expect(row.secret_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(row.secret_hash).not.toBe(created.secret);
    expect(await list(db, b.manager, b.slug)).toMatchObject({ invitations: [] });
    const scoped = await list(db, a.manager, a.slug);
    expect(scoped.invitations).toEqual([created.invitation]);
    expect(JSON.stringify(scoped)).not.toContain(row.secret_hash);
    expect(JSON.stringify(scoped)).not.toContain(created.secret);
    await expect(list(db, b.manager, a.slug)).rejects.toMatchObject({ status: 404 });
    await expect(list(db, a.manager, a.slug, -1)).rejects.toMatchObject({ status: 400 });
    await expect(create(db, a.member, a.slug, 'other@example.test')).rejects.toMatchObject({ status: 403 });
    await expect(revoke(db, a.member, a.slug, created.invitation.id)).rejects.toMatchObject({ status: 403 });
    await expect(revoke(db, b.manager, b.slug, created.invitation.id)).rejects.toMatchObject({ status: 409 });
    await expect(list(db, a.member, a.slug)).resolves.toEqual({ invitations: [], canManage: false, nextOffset: null });
  });

  test('concurrent duplicate creation and redemption are safe; only verified recipient gets a member role', async () => {
    const { id, slug, manager } = await fixture();
    const results = await Promise.allSettled([
      create(db, manager, slug, 'Recipient@example.test'),
      create(db, manager, slug, 'recipient@example.test'),
    ]);
    expect(results.filter(x => x.status === 'fulfilled')).toHaveLength(1);
    const won = results.find(x => x.status === 'fulfilled').value;
    expect(results.find(x => x.status === 'rejected').reason.status).toBe(409);
    const recipient = actor();
    await expect(accept(db, { userId: recipient.userId, verifiedEmails: ['different@example.test'] }, won.secret)).rejects.toMatchObject({ status: 403 });
    const claims = await Promise.all([accept(db, recipient, won.secret), accept(db, recipient, won.secret)]);
    expect(claims.map(x => x.alreadyAccepted).sort()).toEqual([false, true]);
    expect(claims.every(x => x.organizationSlug === slug)).toBe(true);
    expect(await db.prepare('SELECT role FROM owned_organization_members WHERE organization_id=? AND auth_user_id=?').all(id, recipient.userId)).toEqual([{ role: 'member' }]);
    await expect(accept(db, actor(), won.secret)).rejects.toMatchObject({ status: 409 });
    expect((await list(db, manager, slug)).invitations[0].status).toBe('accepted');
  });

  test('expired and revoked links fail closed; fresh links do not overwrite historical statuses', async () => {
    const { slug, manager } = await fixture();
    const first = await create(db, manager, slug, 'recipient@example.test');
    await db.prepare("UPDATE owned_organization_invitations SET expires_at=now()-interval '1 second' WHERE id=?").run(first.invitation.id);
    await expect(accept(db, actor(), first.secret)).rejects.toMatchObject({ status: 410, message: expect.stringContaining('expired') });
    const second = await create(db, manager, slug, 'recipient@example.test');
    await revoke(db, manager, slug, second.invitation.id);
    await expect(accept(db, actor(), second.secret)).rejects.toMatchObject({ status: 410, message: expect.stringContaining('revoked') });
    expect((await list(db, manager, slug)).invitations.map(x => x.status).sort()).toEqual(['expired', 'revoked']);
  });

  test('rate limiting is bounded across concurrent writes', async () => {
    const { slug, manager } = await fixture();
    const results = await Promise.allSettled(Array.from({ length: 14 }, (_, i) => create(db, manager, slug, `team${i}@example.test`)));
    expect(results.filter(x => x.status === 'fulfilled')).toHaveLength(12);
    expect(results.filter(x => x.status === 'rejected').map(x => x.reason.status)).toEqual([429, 429]);
  });

  test('resend rotates the link, restarts expiry, and is limited per invitation', async () => {
    const { slug, manager, member } = await fixture();
    const first = await create(db, manager, slug, 'resend@example.test');
    await expect(resend(db, member, slug, first.invitation.id)).rejects.toMatchObject({ status: 403 });
    await expect(resend(db, manager, slug, first.invitation.id)).rejects.toMatchObject({ status: 429, message: expect.stringContaining('10 minutes') });
    const age = (id) => db.prepare("UPDATE owned_organization_invitations SET created_at=created_at-interval '11 minutes', resent_at=resent_at-interval '11 minutes', expires_at=expires_at-interval '1 day' WHERE id=?").run(id);
    await age(first.invitation.id);
    const again = await resend(db, manager, slug, first.invitation.id);
    expect(again).toMatchObject({ organizationName: 'Test team', sendNumber: 1, invitation: { id: first.invitation.id, email: 'resend@example.test', status: 'pending' } });
    expect(again.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(again.secret).not.toBe(first.secret);
    expect(Date.parse(again.invitation.expiresAt) - Date.now()).toBeGreaterThan(6.99 * 86_400_000);
    await expect(accept(db, actor('resend@example.test'), first.secret)).rejects.toMatchObject({ status: 404 });
    for (let n = 2; n <= 5; n++) { await age(first.invitation.id); expect((await resend(db, manager, slug, first.invitation.id)).sendNumber).toBe(n); }
    await age(first.invitation.id);
    await expect(resend(db, manager, slug, first.invitation.id)).rejects.toMatchObject({ status: 429, message: expect.stringContaining('5 times') });
    await revoke(db, manager, slug, first.invitation.id);
    await expect(resend(db, manager, slug, first.invitation.id)).rejects.toMatchObject({ status: 409 });
    await expect(resend(db, manager, slug, 'nope')).rejects.toMatchObject({ status: 400 });
  });

  test('resends count toward the hourly organization limit', async () => {
    const { slug, manager } = await fixture();
    const created = [];
    for (let i = 0; i < 12; i++) created.push(await create(db, manager, slug, `hourly${i}@example.test`));
    await db.prepare("UPDATE owned_organization_invitations SET created_at=created_at-interval '2 hours' WHERE id IN (?,?)")
      .run(created[0].invitation.id, created[1].invitation.id);
    await resend(db, manager, slug, created[0].invitation.id); // 10 recent creations + 1 resend
    await create(db, manager, slug, 'thirteenth@example.test'); // the 12th this hour
    await expect(resend(db, manager, slug, created[1].invitation.id)).rejects.toMatchObject({ status: 429, message: expect.stringContaining('hourly') });
  });
});
