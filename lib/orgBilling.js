const db = require('./db');

const MODES = new Set(['disabled', 'sandbox', 'live']);
const PAGE_SIZE = 25;
const orgId = (value) => typeof value === 'string' && /^org_[A-Za-z0-9]{1,100}$/.test(value);
class BillingAdminError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const error = (status, message) => new BillingAdminError(status, message);

function configStatus(mode, env = process.env) {
  const prefix = `STRIPE_${mode.toUpperCase()}_`;
  const key = env[prefix + 'SECRET_KEY'] || '';
  const secret = env[prefix + 'WEBHOOK_SECRET'] || '';
  const priceNames = mode === 'sandbox' ? ['STARTER_MONTHLY', 'TEAM_MONTHLY'] : ['STARTER_MONTHLY', 'TEAM_MONTHLY', 'CREDITS_100'];
  const prices = priceNames.map((name) => env[prefix + 'PRICE_' + name] || '');
  const testOrLive = mode === 'sandbox' ? 'test' : 'live';
  return {
    apiKey: new RegExp(`^(?:rk|sk)_${testOrLive}_[A-Za-z0-9_]+$`).test(key),
    webhookSecret: /^whsec_[A-Za-z0-9_]+$/.test(secret),
    prices: prices.every((price) => /^price_[A-Za-z0-9]+$/.test(price)) && new Set(prices).size === prices.length,
  };
}

function assertAdmin(access) {
  if (!access?.ok) throw error(access?.reason === 'signed-out' ? 401 : 403, 'Sign in with a platform admin account.');
  if (access.local) throw error(503, 'Connect Clerk to manage organization billing modes.');
  if (!access.admin || !access.email) throw error(403, 'Platform admins only.');
}

// The official Clerk backend directory determines which organizations exist. No caller-provided names or IDs are trusted.
async function listOrganizations(access, directory, url, env = process.env) {
  assertAdmin(access);
  const search = (url.searchParams.get('q') || '').trim();
  const offset = Number(url.searchParams.get('offset') ?? 0);
  if (search.length > 120 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) {
    throw error(400, 'Invalid organization search or page.');
  }
  let page;
  try {
    page = await directory.getOrganizationList({ offset, limit: PAGE_SIZE, orderBy: '+name', ...(search && { query: search }) });
  } catch {
    throw error(503, 'Could not load the Clerk organization directory.');
  }
  const ids = page.data.map(({ id }) => id);
  const modes = new Map((ids.length ? await db.prepare(
    'SELECT org_id, mode FROM org_billing_modes WHERE org_id=ANY(?::text[])',
  ).all(ids) : []).map((row) => [row.org_id, row.mode]));
  return {
    organizations: page.data.map(({ id, name, slug }) => ({ id, name, slug, mode: modes.get(id) ?? 'disabled' })),
    nextOffset: offset + PAGE_SIZE < page.totalCount ? offset + PAGE_SIZE : null,
    configuration: { sandbox: configStatus('sandbox', env), live: configStatus('live', env) },
  };
}

async function setOrganizationMode(access, directory, body) {
  assertAdmin(access);
  if (!body || Object.keys(body).length !== 2 || !orgId(body.orgId) || !MODES.has(body.mode)) {
    throw error(400, 'Choose an organization and a valid billing mode.');
  }
  let org;
  try {
    org = await directory.getOrganization({ organizationId: body.orgId });
  } catch (e) {
    if (e?.status !== 404) throw error(503, 'Could not verify that organization with Clerk.');
  }
  if (org?.id !== body.orgId) throw error(404, 'Organization not found.');
  await db.prepare(`INSERT INTO org_billing_modes (org_id, mode, updated_by) VALUES (?,?,?)
    ON CONFLICT (org_id) DO UPDATE SET mode=excluded.mode, updated_by=excluded.updated_by, updated_at=now()
    WHERE org_billing_modes.mode <> excluded.mode`).run(org.id, body.mode, access.email);
  return { id: org.id, mode: body.mode };
}

module.exports = { BillingAdminError, assertAdmin, configStatus, listOrganizations, setOrganizationMode };
