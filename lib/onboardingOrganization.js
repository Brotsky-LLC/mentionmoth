const { randomUUID } = require('node:crypto');
const db = require('./db');
const { validateOrganizationInput } = require('./onboardingOrganizationInput');

const maxBodyBytes = 4096;
const userPattern = /^user_[A-Za-z0-9_]{1,120}$/;

class OnboardingOrganizationError extends Error {
  constructor(status, message, field = null) {
    super(message);
    this.status = status;
    this.field = field;
  }
}
const fail = (status, message, field = null) => new OnboardingOrganizationError(status, message, field);

async function createOnboardingOrganization(session, input) {
  if (session?.status === 401) throw fail(401, 'Sign in to create an organization.');
  if (session?.status !== 200 || !userPattern.test(session.userId ?? '')) {
    throw fail(403, 'An approved, verified MentionMoth account is required to create an organization.');
  }
  const userId = session.userId;
  const checked = validateOrganizationInput(input);
  if (!checked.ok) throw fail(400, checked.message, checked.field);
  const { name, slug } = checked;
  try {
    return await db.tx(async () => {
      // Serialize creation by identity. Both the new org and its owner must commit together.
      await db.prepare('SELECT pg_advisory_xact_lock(81267203,hashtext(?))').get(userId);
      const totals = await db.prepare(`
        SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE o.created_at >= now() - interval '24 hours')::int AS recent
        FROM owned_organization_members m JOIN owned_organizations o ON o.id=m.organization_id
        WHERE m.auth_user_id=? AND m.role='owner'
      `).get(userId);
      if (totals.total >= 20) throw fail(422, 'You already own 20 organizations. Ask MentionMoth support if you need more.');
      if (totals.recent >= 3) throw fail(429, 'You can create up to three organizations in 24 hours. Try again later.');
      const id = randomUUID();
      await db.prepare('INSERT INTO owned_organizations (id,name,slug) VALUES (?,?,?)').run(id, name, slug);
      await db.prepare("INSERT INTO owned_organization_members (organization_id,auth_user_id,role) VALUES (?,?,'owner')").run(id, userId);
      return { id, name, slug };
    });
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'owned_organizations_slug_key') {
      throw fail(409, 'That URL slug is already taken. Try another.', 'slug');
    }
    throw error;
  }
}

async function readJson(req) {
  if (Number(req.headers.get('content-length')) > maxBodyBytes) throw fail(413, 'The organization details are too long.');
  const reader = req.body?.getReader();
  if (!reader) throw fail(400, 'Enter the organization details.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let bytesRead = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytesRead += part.value.byteLength;
      if (bytesRead > maxBodyBytes) {
        void reader.cancel().catch(() => {});
        throw fail(413, 'The organization details are too long.');
      }
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof OnboardingOrganizationError) throw error;
    throw fail(400, 'Send valid organization details.');
  } finally {
    reader.releaseLock();
  }
}

async function handleOnboardingOrganization(req, getSession) {
  const json = (body, status) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  try {
    if (req.headers.get('origin') !== new URL(req.url).origin) throw fail(403, 'Create the organization from the MentionMoth app.');
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw fail(415, 'Send organization details as JSON.');
    }
    const session = await getSession();
    if (session?.status === 401) throw fail(401, 'Sign in to create an organization.');
    if (session?.status !== 200 || !userPattern.test(session.userId ?? '')) {
      throw fail(403, 'An approved, verified MentionMoth account is required to create an organization.');
    }
    return json(await createOnboardingOrganization(session, await readJson(req)), 201);
  } catch (error) {
    if (error instanceof OnboardingOrganizationError) return json({ error: error.message, field: error.field }, error.status);
    return json({ error: 'Could not create the organization. Your draft is still available.' }, 500);
  }
}

module.exports = { handleOnboardingOrganization, createOnboardingOrganization };
