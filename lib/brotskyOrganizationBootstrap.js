const { randomUUID } = require('node:crypto');
const db = require('./db');
const { adminList, verifiedEmails } = require('./access');

const name = 'Brotsky, LLC';
const slug = 'brotsky-llc';
const bootstrapKey = 'brotsky-legacy-v1';
const ownerEmail = 'brandon@brotskydesigns.com';
const settingKeys = ['judge_enabled', 'judge_model', 'assistant_model', 'auto_summary', 'linear_team', 'linear_api_key', 'slack_webhook_url', 'webhook_url'];
const userPattern = /^user_[A-Za-z0-9_]{1,120}$/;

async function verifyBrotskyOwner(loadUser) {
  if (!adminList().includes(ownerEmail)) throw new Error('The Brotsky account is not a configured platform owner.');
  const legacy = await db.prepare('SELECT clerk_user_id FROM members WHERE email=? AND last_seen_at IS NOT NULL').get(ownerEmail);
  if (!userPattern.test(legacy?.clerk_user_id ?? '')) throw new Error('The Brotsky owner must sign in with the intended verified email first.');
  const user = await loadUser(legacy.clerk_user_id);
  if (user?.id !== legacy.clerk_user_id || !verifiedEmails(user).some((email) => email.toLowerCase() === ownerEmail)) {
    throw new Error('Clerk could not verify the Brotsky owner email for the recorded account.');
  }
  return user.id;
}

async function bootstrapBrotskyOrganization({ loadUser, dryRun = true }) {
  const owner = await verifyBrotskyOwner(loadUser);
  return db.tx(async () => {
    await db.prepare("SELECT pg_advisory_xact_lock(hashtext(?))").get(bootstrapKey);
    const receipt = await db.prepare('SELECT * FROM owned_organization_bootstrap_receipts WHERE key=?').get(bootstrapKey);
    if (receipt) {
      const membership = await db.prepare(`SELECT role FROM owned_organization_members WHERE organization_id=? AND auth_user_id=?`).get(receipt.organization_id, owner);
      if (membership?.role !== 'owner') throw new Error('The completed migration no longer has the original verified account as owner. No changes made.');
      return { status: 'already-applied', projectCount: receipt.project_count, settingCount: receipt.setting_count };
    }
    const existing = await db.prepare('SELECT id,name,slug FROM owned_organizations WHERE slug=? OR lower(name)=lower(?) FOR UPDATE').all(slug, name);
    if (existing.length > 1 || (existing[0] && existing[0].name.toLowerCase() !== name.toLowerCase())) {
      throw new Error('More than one organization matches, or the Brotsky slug belongs to another organization. No changes made.');
    }
    const org = existing[0];
    if (org) {
      const owners = await db.prepare("SELECT auth_user_id FROM owned_organization_members WHERE organization_id=? AND role='owner' FOR UPDATE").all(org.id);
      if (owners.some((item) => item.auth_user_id !== owner)) throw new Error('An existing Brotsky organization has a different owner. No changes made.');
    }
    if (!dryRun) await db.exec('LOCK TABLE projects IN SHARE ROW EXCLUSIVE MODE');
    const { count: projectCount } = await db.prepare('SELECT count(*)::int AS count FROM projects WHERE owned_organization_id IS NULL').get();
    const { count: existingSettings } = await db.prepare('SELECT count(*)::int AS count FROM settings WHERE key=ANY(?::text[])').get(settingKeys);
    const settingCount = existingSettings + 1; // the tracked-model selection snapshot
    if (dryRun) return { status: 'preview', projectCount, settingCount };
    const id = org?.id ?? randomUUID();
    if (!org) await db.prepare('INSERT INTO owned_organizations(id,name,slug) VALUES (?,?,?)').run(id, name, slug);
    await db.prepare(`INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,'owner')
      ON CONFLICT (organization_id,auth_user_id) DO UPDATE SET role='owner'`).run(id, owner);

    // Existing projects retain ids, history and all project-level settings. Never reassign any project
    // which already belongs to another organization.
    await db.prepare('UPDATE projects SET owned_organization_id=? WHERE owned_organization_id IS NULL').run(id);
    // Copy org preferences and org integration settings into private storage. Never copy
    // the platform model key, canonical URL, auth, billing, or system settings.
    // Keep global settings intact while existing workers still read them.
    await db.prepare(`INSERT INTO owned_organization_settings(organization_id,key,value)
      SELECT ?::uuid,key,value FROM settings WHERE key=ANY(?::text[]) ON CONFLICT DO NOTHING`).run(id, settingKeys);
    await db.prepare(`INSERT INTO owned_organization_settings(organization_id,key,value)
      SELECT ?::uuid, 'tracked_models', COALESCE(json_agg(json_build_object('id',id,'enabled',enabled,'web_mode',web_mode)
      ORDER BY id)::text, '[]') FROM tracked_models ON CONFLICT DO NOTHING`).run(id);
    await db.prepare(`INSERT INTO owned_organization_bootstrap_receipts(key,organization_id,project_count,setting_count)
      VALUES (?,?,?,?)`).run(bootstrapKey, id, projectCount, settingCount);
    return { status: 'applied', projectCount, settingCount };
  });
}

module.exports = { bootstrapBrotskyOrganization, ownerEmail };
