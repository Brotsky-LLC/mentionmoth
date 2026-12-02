const { test, expect } = require('bun:test');
const { randomUUID } = require('node:crypto');
const { bootstrapBrotskyOrganization, ownerEmail } = require('../../lib/brotskyOrganizationBootstrap');
const { listUserOrganizations, listOrganizationProjects } = require('../../lib/organizationMembership');
const { db, makeProject, useTestBillingProvider } = require('./helpers');
useTestBillingProvider();

test('Brotsky bootstrap verifies identity, previews, copies settings, scopes projects and is idempotent', async () => {
  const other = randomUUID();
  const owner = 'user_brotsky_fixture';
  const otherOwner = 'user_other_fixture';
  const outsider = 'user_outside_fixture';
  const legacy = await makeProject({ name: 'Legacy Alpha', target_domain: 'example.test' });
  const protectedProject = await makeProject({ name: 'Other project' });
  const origModel = await db.getSetting('judge_model');
  const origSlack = await db.getSetting('slack_webhook_url');
  const origPlatform = await db.getSetting('openrouter_api_key');
  let newLegacy;
  let org;
  const loadUser = async (id) => ({ id, emailAddresses: [{ emailAddress: ownerEmail, verification: { status: 'verified' } }] });
  try {
    await db.prepare('INSERT INTO members(email,clerk_user_id,last_seen_at) VALUES (?,?,now())').run(ownerEmail, owner);
    await db.prepare("INSERT INTO owned_organizations(id,name,slug) VALUES (?,'Other LLC','other-llc')").run(other);
    await db.prepare("INSERT INTO owned_organization_members VALUES (?,?,'owner',now()),(?,?,'member',now())").run(other, otherOwner, other, owner);
    await db.prepare('UPDATE projects SET owned_organization_id=? WHERE id=?').run(other, protectedProject);
    await db.setSetting('judge_model', 'fixture/model');
    await db.setSetting('slack_webhook_url', 'https://example.test/private-org-webhook');
    await db.setSetting('openrouter_api_key', 'never-copy-platform-secret');

    await expect(bootstrapBrotskyOrganization({ loadUser: async () => ({ id: owner, emailAddresses: [{ emailAddress: ownerEmail, verification: { status: 'unverified' } }] }), dryRun: false })).rejects.toThrow('could not verify');
    const preview = await bootstrapBrotskyOrganization({ loadUser });
    expect(preview.status).toBe('preview');
    expect(await db.prepare('SELECT id FROM owned_organizations WHERE slug=?').get('brotsky-llc')).toBeUndefined();

    const applied = await bootstrapBrotskyOrganization({ loadUser, dryRun: false });
    expect(applied).toEqual({ ...preview, status: 'applied' });
    org = (await db.prepare('SELECT id FROM owned_organizations WHERE slug=?').get('brotsky-llc')).id;
    expect(await listUserOrganizations(owner)).toEqual([
      { name: 'Brotsky, LLC', slug: 'brotsky-llc', role: 'owner', projectCount: expect.any(Number), usage: { plan: 'free', used: expect.any(Number), limit: 1 } },
      { name: 'Other LLC', slug: 'other-llc', role: 'member', projectCount: 1, usage: { plan: 'free', used: 1, limit: 1 } },
    ]);
    expect(await listOrganizationProjects(owner, 'brotsky-llc')).toContainEqual({ id: legacy, name: 'Legacy Alpha', target_domain: 'example.test', archived_at: null });
    expect(await listOrganizationProjects(otherOwner, 'brotsky-llc')).toEqual([]);
    expect(await listOrganizationProjects(outsider, 'other-llc')).toEqual([]);
    expect(await listOrganizationProjects(owner, 'other-llc')).toEqual([{ id: protectedProject, name: 'Other project', target_domain: '', archived_at: null }]);
    await db.prepare('UPDATE projects SET archived_at=now() WHERE id=?').run(protectedProject);
    expect((await listOrganizationProjects(owner, 'other-llc'))[0].archived_at).toBeTruthy();
    expect(await listOrganizationProjects(otherOwner, 'brotsky-llc')).toEqual([]);
    const keys = new Map((await db.prepare('SELECT key,value FROM owned_organization_settings WHERE organization_id=?').all(org)).map((r) => [r.key, r.value]));
    expect(keys.get('judge_model')).toBe('fixture/model');
    expect(keys.get('slack_webhook_url')).toBe('https://example.test/private-org-webhook');
    expect(keys.has('openrouter_api_key')).toBe(false);
    expect(await db.getSetting('judge_model')).toBe('fixture/model');

    newLegacy = await makeProject();
    expect(await bootstrapBrotskyOrganization({ loadUser, dryRun: false })).toEqual({ ...applied, status: 'already-applied' });
    expect((await db.prepare('SELECT owned_organization_id FROM projects WHERE id=?').get(newLegacy)).owned_organization_id).toBeNull();
  } finally {
    await db.prepare('DELETE FROM owned_organization_bootstrap_receipts WHERE key=?').run('brotsky-legacy-v1');
    if (org) {
      await db.prepare('UPDATE projects SET owned_organization_id=NULL WHERE owned_organization_id=?').run(org);
      await db.prepare('DELETE FROM owned_organizations WHERE id=?').run(org);
    }
    await db.prepare('DELETE FROM projects WHERE id=ANY(?::text[])').run([legacy, protectedProject, ...(newLegacy ? [newLegacy] : [])]);
    await db.prepare('DELETE FROM owned_organizations WHERE id=?').run(other);
    await db.prepare('DELETE FROM members WHERE email=? AND clerk_user_id=?').run(ownerEmail, owner);
    for (const [key,value] of [['judge_model',origModel],['slack_webhook_url',origSlack],['openrouter_api_key',origPlatform]]) await db.setSetting(key,value ?? null);
  }
});
