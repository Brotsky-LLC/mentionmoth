// One explicitly configured Clerk org per MentionMoth instance until project/tenant isolation ships.
const { createCipheriv, createDecipheriv, createHash, randomBytes } = require('node:crypto');
const db = require('./db');

const error = (status, message) => Object.assign(new Error(message), { status });
const configuredOrg = () => process.env.MM_FREE_BYOK_ORG_ID || null;
function matchingOrg(verifiedOrgId) {
  const org = configuredOrg();
  return !!org && /^org_[A-Za-z0-9]{1,100}$/.test(org) && verifiedOrgId === org;
}
async function bindConfiguredOrg() {
  const orgId = configuredOrg();
  if (!matchingOrg(orgId)) throw error(503, 'This instance has no valid free-tier organization.');
  const select = db.prepare('SELECT org_id FROM free_quota_instance WHERE singleton=1');
  let existing = await select.get();
  if (!existing) {
    await db.prepare('INSERT INTO free_quota_instance(singleton, org_id) VALUES (1,?) ON CONFLICT DO NOTHING').run(orgId);
    existing = await select.get();
  }
  if (existing?.org_id !== orgId) throw error(503, 'This database is bound to a different organization.');
  return orgId;
}
function requireOrg(ctx) {
  if (!configuredOrg()) throw error(404, 'Free-tier quota is not enabled.');
  if (!matchingOrg(ctx?.orgId)) throw error(403, 'Select the organization configured for this MentionMoth instance.');
  return ctx.orgId;
}
function adminOrg(ctx) {
  const orgId = requireOrg(ctx);
  if (!ctx.admin) throw error(403, 'Only platform admins can change free run allowances.');
  return orgId;
}
function keyAdminOrg(ctx) {
  const orgId = requireOrg(ctx);
  if (!ctx.admin && !ctx.orgAdmin) throw error(403, 'An organization admin must manage the OpenRouter key.');
  return orgId;
}

function encryptionKey() {
  const configured = process.env.MM_BYOK_ENCRYPTION_KEY || '';
  if (!/^[a-fA-F0-9]{64}$/.test(configured)) throw error(503, 'Organization key storage is not configured.');
  return Buffer.from(configured, 'hex');
}
function encrypt(orgId, plaintext) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  cipher.setAAD(Buffer.from(orgId));
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [nonce, cipher.getAuthTag(), body].map((piece) => piece.toString('base64url')).join('.');
}
function decrypt(orgId, stored) {
  try {
    const [nonce, tag, body] = stored.split('.').map((piece) => Buffer.from(piece, 'base64url'));
    const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), nonce);
    cipher.setAAD(Buffer.from(orgId));
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(body), cipher.final()]).toString('utf8');
  } catch {
    throw error(503, 'Organization key could not be opened. Ask an admin to reconnect OpenRouter.');
  }
}
async function saveKey(ctx, key) {
  const orgId = keyAdminOrg(ctx);
  await bindConfiguredOrg();
  await db.prepare(`
    INSERT INTO free_quota_orgs(org_id, encrypted_key) VALUES (?,?)
    ON CONFLICT (org_id) DO UPDATE SET encrypted_key=excluded.encrypted_key
  `).run(orgId, key ? encrypt(orgId, key) : null);
}
async function byokKey(orgId = configuredOrg()) {
  if (!orgId) return null;
  if (orgId !== await bindConfiguredOrg()) throw error(403, 'Organization key unavailable.');
  const row = await db.prepare('SELECT encrypted_key FROM free_quota_orgs WHERE org_id=?').get(orgId);
  return row?.encrypted_key ? decrypt(orgId, row.encrypted_key) : null;
}
async function assertKey(orgId = configuredOrg()) {
  if (orgId && !(await byokKey(orgId))) throw error(400, 'Add your organization’s OpenRouter key in Settings to run questions.');
}

const amount = (value) => {
  if (!Number.isInteger(value) || value < 0 || value > 1_000_000) throw error(400, 'Enter a whole run limit from 0 to 1,000,000.');
  return value;
};
async function quota(orgId) {
  const row = await db.prepare(`
    SELECT p.default_limit, o.override_limit,
      (SELECT COUNT(*) FROM free_quota_admissions WHERE org_id=?) used
    FROM free_quota_policy p LEFT JOIN free_quota_orgs o ON o.org_id=? WHERE p.singleton=1
  `).get(orgId, orgId);
  const limit = row.override_limit ?? row.default_limit;
  return { defaultLimit: row.default_limit, overrideLimit: row.override_limit, limit, used: row.used, remaining: Math.max(0, limit - row.used) };
}
async function updatePolicy(ctx, patch) {
  const orgId = adminOrg(ctx);
  await bindConfiguredOrg();
  if (!patch || Array.isArray(patch) || typeof patch !== 'object'
    || !Object.keys(patch).length || Object.keys(patch).some((name) => !['defaultLimit', 'overrideLimit'].includes(name))) {
    throw error(400, 'Specify a default limit or an organization override.');
  }
  const defaultLimit = 'defaultLimit' in patch ? amount(patch.defaultLimit) : undefined;
  const overrideLimit = 'overrideLimit' in patch ? (patch.overrideLimit === null ? null : amount(patch.overrideLimit)) : undefined;
  await db.tx(async () => {
    // Keep the lock order identical to run admission, even when editing both values.
    await db.prepare('INSERT INTO free_quota_orgs(org_id) VALUES (?) ON CONFLICT DO NOTHING').run(orgId);
    await db.prepare('SELECT org_id FROM free_quota_orgs WHERE org_id=? FOR UPDATE').get(orgId);
    if (defaultLimit !== undefined) await db.prepare('UPDATE free_quota_policy SET default_limit=? WHERE singleton=1').run(defaultLimit);
    if (overrideLimit !== undefined) await db.prepare('UPDATE free_quota_orgs SET override_limit=? WHERE org_id=?').run(overrideLimit, orgId);
  });
  return quota(orgId);
}
function requestFingerprint(projectId, opts) {
  const material = ['questionIds', 'modelIds', 'tags', 'gapsOnly', 'personas', 'samples', 'temperature', 'maxTokens', 'webSearch', 'trigger', 'force'];
  return createHash('sha256').update(JSON.stringify([projectId, material.map((key) => opts[key] ?? null)])).digest('hex');
}
function requestKey(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9:_-]{8,128}$/.test(value)) {
    throw error(400, 'An Idempotency-Key is required to start this run.');
  }
  return value;
}
function existing(row, fingerprint) {
  if (!row) return null;
  if (row.fingerprint !== fingerprint) throw error(409, 'That run request key was already used with different options.');
  if (!row.run_id) throw error(410, 'The original run was deleted. Start a new request if you still need a run.');
  return { runId: row.run_id, number: row.number, total: row.total, replayed: true };
}
async function assertAdmittedRun(runId) {
  const orgId = configuredOrg();
  if (!orgId) return;
  const row = await db.prepare('SELECT 1 FROM free_quota_admissions WHERE org_id=? AND run_id=?').get(orgId, runId);
  if (!row) throw error(409, 'This run predates the free allowance. Start a new run instead.');
}
const receipt = (orgId, key) => db.prepare(`SELECT a.fingerprint, a.run_id, a.total, r.number
  FROM free_quota_admissions a LEFT JOIN runs r ON r.id=a.run_id WHERE a.org_id=? AND a.request_key=?`).get(orgId, key);
async function replay(orgId, key, fingerprint) {
  return existing(await receipt(orgId, requestKey(key)), fingerprint);
}
async function withQuotaLock(orgId, fn) {
  if (orgId !== await bindConfiguredOrg()) throw error(403, 'Organization is not available.');
  return db.tx(async () => {
    await db.prepare('INSERT INTO free_quota_orgs(org_id) VALUES (?) ON CONFLICT DO NOTHING').run(orgId);
    const org = await db.prepare('SELECT encrypted_key FROM free_quota_orgs WHERE org_id=? FOR UPDATE').get(orgId);
    const requireCapacity = async (count) => {
      if (!org.encrypted_key || !decrypt(orgId, org.encrypted_key)) throw error(400, 'Add your organization’s OpenRouter key in Settings to run questions.');
      await db.prepare('SELECT default_limit FROM free_quota_policy WHERE singleton=1 FOR SHARE').get();
      const { remaining } = await quota(orgId);
      if (remaining < count) throw error(429, count === 1
        ? 'Your organization has used all its free runs. Ask a platform admin to raise its allowance.'
        : 'A web comparison uses two free runs. Ask a platform admin to raise the allowance or start one run instead.');
    };
    const record = (key, fingerprint, run) => db.prepare('INSERT INTO free_quota_admissions (org_id, request_key, fingerprint, run_id, total) VALUES (?,?,?,?,?)')
      .run(orgId, key, fingerprint, run.runId, run.total);
    return fn({ requireCapacity, record });
  });
}
async function admit(orgId, key, fingerprint, insertRun) {
  requestKey(key);
  return withQuotaLock(orgId, async ({ requireCapacity, record }) => {
    const previous = existing(await receipt(orgId, key), fingerprint);
    if (previous) return previous;
    await requireCapacity(1);
    const run = await insertRun();
    await record(key, fingerprint, run);
    return run;
  });
}

module.exports = { configuredOrg, matchingOrg, bindConfiguredOrg, requireOrg, adminOrg, keyAdminOrg, saveKey, byokKey, assertKey, quota, updatePolicy, requestFingerprint, requestKey, replay, admit, withQuotaLock, assertAdmittedRun };
