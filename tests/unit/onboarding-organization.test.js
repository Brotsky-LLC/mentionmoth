const { expect, test } = require('bun:test');
const { db } = require('./helpers');
const {
  createOnboardingOrganization, handleOnboardingOrganization,
} = require('../../lib/onboardingOrganization');
const {
  suggestOrganizationSlug, validateOrganizationInput,
} = require('../../lib/onboardingOrganizationInput');

const base = 'https://app.mentionmoth.test';
const post = (body, headers = {}) => new Request(base + '/api/onboarding/organizations', {
  method: 'POST', body,
  headers: { origin: base, 'content-type': 'application/json', ...headers },
});

test('the browser and server share safe slug and name validation', () => {
  expect(suggestOrganizationSlug('  Móth & Co.  ')).toBe('moth-co');
  expect(suggestOrganizationSlug('X')).toBe('x-org');
  expect(suggestOrganizationSlug('Brotsky, LLC')).toBe('brotsky-llc-org');
  expect(validateOrganizationInput({ name: ' Móth & Co. ', slug: ' Moth-Co ' }))
    .toEqual({ ok: true, name: 'Móth & Co.', slug: 'moth-co' });
  expect(validateOrganizationInput({ name: 'x', slug: 'a__b' })).toMatchObject({ ok: false, field: 'slug' });
  expect(validateOrganizationInput({ name: 'x\x00y', slug: 'valid' })).toMatchObject({ ok: false, field: 'name' });
  expect(validateOrganizationInput({ name: 'Team', slug: 'local-workspace' })).toMatchObject({ ok: false, field: 'slug' });
  expect(validateOrganizationInput({ name: 'Team', slug: 'work', ownerId: 'injected' })).toMatchObject({ ok: false, field: null });
});

test('organization creation enforces same-origin bounded JSON and a verified approved session', async () => {
  const approved = () => ({ status: 200, userId: 'user_OnboardingGuard' });
  expect((await handleOnboardingOrganization(post('{}', { origin: 'https://elsewhere.test' }), () => { throw 0; })).status).toBe(403);
  expect((await handleOnboardingOrganization(post('{}', { 'content-type': 'text/plain' }), () => { throw 0; })).status).toBe(415);
  expect((await handleOnboardingOrganization(post('{}'), () => ({ status: 401 }))).status).toBe(401);
  expect((await handleOnboardingOrganization(post('{}'), () => ({ status: 403, local: true }))).status).toBe(403);
  expect((await handleOnboardingOrganization(post('{}'), () => ({ status: 200, userId: 'wrong-session-id' }))).status).toBe(403);
  expect((await handleOnboardingOrganization(post('{'), approved)).status).toBe(400);
  expect((await handleOnboardingOrganization(post(' '.repeat(4097)), approved)).status).toBe(413);
});

test('concurrent self-service creation serializes the rate limit and applies verified owners atomically', async () => {
  const session = { status: 200, userId: 'user_OnboardingConcurrent' };
  const attempts = await Promise.allSettled([0, 1, 2, 3].map(i => createOnboardingOrganization(
    session, { name: 'New team ' + i, slug: 'onboard-concurrent-' + i },
  )));
  expect(attempts.filter(a => a.status === 'fulfilled')).toHaveLength(3);
  expect(attempts.find(a => a.status === 'rejected').reason.status).toBe(429);
  const organizations = await db.prepare(`
    SELECT o.slug,m.auth_user_id,m.role FROM owned_organizations o JOIN owned_organization_members m ON o.id=m.organization_id
    WHERE o.slug LIKE 'onboard-concurrent-%' ORDER BY o.slug
  `).all();
  expect(organizations).toHaveLength(3);
  expect(organizations.every(row => row.auth_user_id === session.userId && row.role === 'owner')).toBe(true);
  const result = await handleOnboardingOrganization(post(JSON.stringify({ name: 'Same slug', slug: organizations[0].slug })),
    () => ({ status: 200, userId: 'user_OnboardingConflict' }));
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({ field: 'slug' });
  expect(result.headers.get('cache-control')).toBe('no-store');
});
