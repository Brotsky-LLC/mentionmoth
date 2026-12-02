import { describe, expect, test } from 'bun:test';
import { db } from '../../../../tests/unit/helpers';
import { configStatus, listOrganizations, setOrganizationMode } from '../../server/orgBilling';

const admin = { ok: true, admin: true, email: 'platform-admin@example.test' };
const first = { id: 'org_BillingFixtureA', name: 'First Org', slug: 'first' };
const second = { id: 'org_BillingFixtureB', name: 'Second Org', slug: 'second' };
const page = new URL('https://app.example.test/api/admin/billing/organizations?offset=25&q=Org');
const directory = {
  getOrganizationList(options) {
    expect(options).toEqual({ offset: 25, limit: 25, orderBy: '+name', query: 'Org' });
    return { data: [first, second], totalCount: 51 };
  },
  getOrganization({ organizationId }) {
    if (organizationId === first.id) return first;
    if (organizationId === second.id) return second;
    throw Object.assign(new Error('Unknown organization'), { status: 404 });
  },
};

describe('organization Stripe settings', () => {
  test('blocks signed-out, local bypass, and organization-only admins before reading Clerk or writing preferences', async () => {
    for (const [access, status] of [
      [{ ok: false, reason: 'signed-out' }, 401],
      [{ ok: true, admin: true, local: true }, 503],
      [{ ok: true, admin: false, orgAdmin: true, email: 'org-admin@example.test' }, 403],
    ]) {
      await expect(listOrganizations(access, null, page)).rejects.toMatchObject({ status });
      await expect(setOrganizationMode(access, null, { orgId: first.id, mode: 'live' })).rejects.toMatchObject({ status });
    }
  });

  test('persists an independent mode per Clerk organization, with Off as the default', async () => {
    try {
      const before = await listOrganizations(admin, directory, page, {});
      expect(before.organizations.map((org) => org.mode)).toEqual(['disabled', 'disabled']);
      expect(before.nextOffset).toBe(50);
      await setOrganizationMode(admin, directory, { orgId: first.id, mode: 'sandbox' });
      await setOrganizationMode(admin, directory, { orgId: second.id, mode: 'live' });
      expect((await listOrganizations(admin, directory, page, {})).organizations).toEqual([
        { ...first, mode: 'sandbox' }, { ...second, mode: 'live' },
      ]);
      await setOrganizationMode(admin, directory, { orgId: second.id, mode: 'disabled' });
      expect(await db.prepare('SELECT mode, updated_by FROM org_billing_modes WHERE org_id=?').get(second.id))
        .toEqual({ mode: 'disabled', updated_by: admin.email });
      await expect(setOrganizationMode(admin, directory, { orgId: 'org_NoSuchFixture', mode: 'live' })).rejects.toMatchObject({ status: 404 });
      await expect(setOrganizationMode(admin, directory, { orgId: first.id, mode: 'prod' })).rejects.toMatchObject({ status: 400 });
      await expect(listOrganizations(admin, null, new URL('https://example.test/?offset=-1'))).rejects.toMatchObject({ status: 400 });
    } finally {
      await db.prepare('DELETE FROM org_billing_modes WHERE org_id IN (?,?)').run(first.id, second.id);
    }
  });

  test('recognizes only correctly scoped mode settings and does not return credentials', async () => {
    const env = {
      STRIPE_SANDBOX_SECRET_KEY: 'rk_test_SyntheticKey',
      STRIPE_SANDBOX_WEBHOOK_SECRET: 'whsec_FixtureOnly',
      STRIPE_LIVE_SECRET_KEY: 'sk_test_NotLive',
      STRIPE_WEBHOOK_SECRET: 'whsec_UnscopedIgnored',
    };
    expect(configStatus('sandbox', env)).toEqual({ apiKey: true, webhookSecret: true, prices: true });
    expect(configStatus('live', env)).toEqual({ apiKey: false, webhookSecret: false, prices: true });
    expect(configStatus('live', {
      STRIPE_LIVE_SECRET_KEY: 'sk_live_Fixture', STRIPE_LIVE_WEBHOOK_SECRET: 'whsec_Fixture',
      STRIPE_LIVE_PRICE_STARTER_MONTHLY: 'price_ObsoleteStarter', STRIPE_LIVE_PRICE_TEAM_MONTHLY: 'price_ObsoleteTeam',
      STRIPE_LIVE_PRICE_CREDITS_100: 'price_ObsoletePack',
    })).toEqual({ apiKey: true, webhookSecret: true, prices: true }); // versioned live prices; env overrides ignored
    expect(configStatus('sandbox', { ...env, STRIPE_SANDBOX_SECRET_KEY: 'sk_live_NotSandbox' }).apiKey).toBe(false);
    const response = await listOrganizations(admin, directory, page, env);
    expect(JSON.stringify(response)).not.toContain('SyntheticKey');
    expect(JSON.stringify(response)).not.toContain('whsec_');
    expect(JSON.stringify(response)).not.toContain('price_');
  });
});
