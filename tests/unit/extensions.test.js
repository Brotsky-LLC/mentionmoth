// The billing extension point (lib/extensions). These run against fixture providers, so they
// hold whether or not mm-billing is installed.
const { randomUUID } = require('node:crypto');
const { afterAll, afterEach, expect, test } = require('bun:test');
const { db } = require('./helpers');
const billing = require('../../lib/extensions/billing');
const { publicPathsOf } = require('../../lib/extensions/manifest');
const { migrateExtensions } = require('../../lib/schema');
const { enforceProjectCapacity, projectUsage } = require('../../lib/projectPlan');
const { extensionRoutes } = require('../../lib/extensions/routes');

const installed = billing.billingProvider();
afterEach(() => billing.setBillingProvider(installed));
const orgs = [];
afterAll(async () => {
  for (const id of orgs) {
    await db.prepare('DELETE FROM projects WHERE owned_organization_id=?').run(id);
    await db.prepare('DELETE FROM owned_organizations WHERE id=?').run(id);
  }
});

async function organization(plan) {
  const id = randomUUID();
  orgs.push(id);
  await db.prepare('INSERT INTO owned_organizations (id,name,slug,project_plan) VALUES (?,?,?,?)').run(id, 'Extension fixture', 'ext-' + id, plan);
  for (let i = 0; i < 3; i++) await db.prepare('INSERT INTO projects (name, brand_terms, owned_organization_id) VALUES (?,?,?)').run('P' + i, '[]', id);
  return id;
}

test('self-hosted default: unlimited projects, no features, no billing routes, no schema', async () => {
  billing.setBillingProvider(null);
  expect(billing.billingProvider().id).toBe('self-hosted');
  for (const plan of ['free', 'starter', 'team', 'agency']) expect(billing.projectLimit(plan)).toBeNull();
  expect(billing.features()).toEqual({});
  expect(billing.matchRoute('billing', ['live', 'webhook'], 'POST')).toBeNull();
  expect(billing.matchRoute('admin', ['organizations'], 'GET')).toBeNull();
  expect(billing.schemaExtensions()).toEqual([]);
  // A free organization already holding three projects can keep adding them.
  const id = await organization('free');
  await expect(db.tx(() => enforceProjectCapacity(id, 5))).resolves.toBeUndefined();
  expect(projectUsage({ project_plan: 'free', project_total: 3 })).toEqual({ plan: 'free', used: 3, limit: null });
});

test('a provider sets each plan limit, and only whole, non-negative limits count', async () => {
  billing.setBillingProvider({ id: 'fixture', entitlements: { projectLimit: (plan) => ({ free: 2, starter: 1.5, team: -1 })[plan] ?? null } });
  expect(billing.projectLimit('free')).toBe(2);
  expect(billing.projectLimit('starter')).toBeNull();
  expect(billing.projectLimit('team')).toBeNull();
  const id = await organization('free');
  await expect(db.tx(() => enforceProjectCapacity(id))).rejects.toMatchObject({
    status: 409, projectLimit: { plan: 'free', used: 3, limit: 2, organizationSlug: 'ext-' + id },
  });
});

test('providers are validated when installed', () => {
  expect(() => billing.setBillingProvider({ id: 'Not Valid' })).toThrow(/id/);
  expect(() => billing.setBillingProvider({ id: 'fixture', entitlements: {} })).toThrow(/projectLimit/);
  expect(() => billing.setBillingProvider({ id: 'fixture' })).not.toThrow();
  // Missing entitlements mean unlimited.
  expect(billing.projectLimit('free')).toBeNull();
});

test('feature switches pass through only as named booleans', () => {
  billing.setBillingProvider({ id: 'fixture', features: () => ({ billing: true, creditBalance: false, 'bad key': true, plans: 'yes' }) });
  expect(billing.features()).toEqual({ billing: true, creditBalance: false });
});

test('routes match exact paths and named segments, and report allowed methods', () => {
  const GET = async () => new Response('ok');
  billing.setBillingProvider({ id: 'fixture', routes: { 'live/organization': { GET } }, adminRoutes: { 'organizations/:id': { GET } } });
  expect(billing.matchRoute('billing', ['live', 'organization'], 'GET')).toEqual({ handler: GET, params: {} });
  expect(billing.matchRoute('billing', ['live', 'organization'], 'POST')).toEqual({ handler: null, params: {}, allowed: ['GET'] });
  expect(billing.matchRoute('billing', ['live'], 'GET')).toBeNull();
  expect(billing.matchRoute('billing', ['live', 'organization', 'x'], 'GET')).toBeNull();
  expect(billing.matchRoute('admin', ['organizations', 'org_123'], 'GET')).toEqual({ handler: GET, params: { id: 'org_123' } });
  expect(billing.matchRoute('billing', ['organizations', 'org_123'], 'GET')).toBeNull();
});

test('mounted routes hand the provider the request, params and session helpers', async () => {
  let seen;
  billing.setBillingProvider({ id: 'fixture', adminRoutes: { 'organizations/:id': {
    GET: async (req, ctx) => { seen = { url: req.url, ...ctx }; return Response.json({ id: ctx.params.id }); },
  } } });
  const admin = extensionRoutes('admin');
  const params = (path) => ({ params: Promise.resolve({ path }) });
  const ok = await admin.GET(new Request('https://fixture.example/api/admin/billing/organizations/org_1'), params(['organizations', 'org_1']));
  expect(await ok.json()).toEqual({ id: 'org_1' });
  expect(typeof seen.currentAccess).toBe('function');
  expect(typeof seen.organizationSession).toBe('function');
  const wrongMethod = await admin.PUT(new Request('https://fixture.example/x', { method: 'PUT' }), params(['organizations', 'org_1']));
  expect(wrongMethod.status).toBe(405);
  expect(wrongMethod.headers.get('allow')).toBe('GET');
  expect((await extensionRoutes('billing').GET(new Request('https://fixture.example/x'), params(['organizations', 'org_1']))).status).toBe(404);
  billing.setBillingProvider(null);
  expect((await admin.GET(new Request('https://fixture.example/x'), params(['organizations', 'org_1']))).status).toBe(404);
});

test('only exact /api/billing/ paths from a provider manifest may skip sign-in', () => {
  expect(publicPathsOf(undefined)).toEqual([]);
  expect(publicPathsOf({ publicPaths: ['/api/billing/live/webhook', '/api/projects', '/api/billing//x', '/api/billing/../admin',
    '/api/billing/', 7, '/api/billing/sandbox/webhook'] })).toEqual(['/api/billing/live/webhook', '/api/billing/sandbox/webhook']);
});

test('extension migrations run once, after core, and adopt tables a database already created as a core version', async () => {
  const name = 'fixture-' + randomUUID().slice(0, 8);
  const table = 'ext_fixture_' + randomUUID().replaceAll('-', '').slice(0, 12);
  const migrations = [
    { adoptsCoreVersion: 13, sql: `CREATE TABLE ${table}_adopted (id int)` },
    `CREATE TABLE ${table} (id int)`,
    { adoptsCoreVersion: 9999, sql: `ALTER TABLE ${table} ADD COLUMN note text` },
  ];
  const client = await db.directClient();
  try {
    // This database "already ran" core version 13, so the first migration is only recorded.
    await migrateExtensions(client, new Set([13]), [{ name, migrations }]);
    await migrateExtensions(client, new Set([13]), [{ name, migrations }]);
    const { rows } = await client.query('SELECT version FROM extension_migrations WHERE extension=$1 ORDER BY version', [name]);
    expect(rows.map((r) => r.version)).toEqual([1, 2, 3]);
    const tables = (await client.query('SELECT table_name FROM information_schema.tables WHERE table_name LIKE $1', [table + '%'])).rows.map((r) => r.table_name);
    expect(tables).toEqual([table]);
    const cols = (await client.query('SELECT column_name FROM information_schema.columns WHERE table_name=$1 ORDER BY column_name', [table])).rows;
    expect(cols.map((c) => c.column_name)).toEqual(['id', 'note']);
    // A failing migration rolls back and names the extension.
    await expect(migrateExtensions(client, new Set(), [{ name, migrations: [...migrations, 'SELECT * FROM no_such_table'] }]))
      .rejects.toThrow(`${name} migration 4 failed`);
  } finally {
    await client.query(`DROP TABLE IF EXISTS ${table}`);
    await client.end();
  }
});

test('a provider sets monthly check credits per plan, and organization usage carries them', () => {
  billing.setBillingProvider({ id: 'fixture', entitlements: { projectLimit: () => 1, monthlyCredits: (plan) => ({ free: 100, starter: 400, team: -5 })[plan] ?? null } });
  expect(billing.monthlyCredits('free')).toBe(100);
  expect(billing.monthlyCredits('team')).toBeNull();
  expect(projectUsage({ project_plan: 'free', project_total: 0 })).toEqual({ plan: 'free', used: 0, limit: 1, credits: 100 });
  expect(projectUsage({ project_plan: 'agency', project_total: 0 })).toEqual({ plan: 'agency', used: 0, limit: 1 });
  billing.setBillingProvider(null);
  expect(billing.monthlyCredits('free')).toBeNull();
});
