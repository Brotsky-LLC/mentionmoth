const { db, admin } = require('./host');
const { assertAdmin } = require('./orgBilling');
const fail = (status, message) => new admin.AdminError(status, message);

const pageSize = 15;
const validId = (id) => typeof id === 'string' && /^org_[a-zA-Z0-9]{1,100}$/.test(id);
const finiteDate = (ms) => Number.isFinite(ms) && Math.abs(ms) <= 8_640_000_000_000_000 ? new Date(ms).toISOString() : null;

async function organizationDetails(access, directory, id, url) {
  assertAdmin(access);
  const raw = url.searchParams.get('offset') ?? '0';
  const offset = /^\d{1,6}$/.test(raw) ? Number(raw) : NaN;
  if (!validId(id) || !Number.isSafeInteger(offset) || offset > 100_000) {
    throw fail(400, 'Invalid organization or member page.');
  }
  let org, members;
  try {
    org = await directory.getOrganization({ organizationId: id });
    if (org?.id !== id) throw fail(404, 'Organization not found.');
    members = await directory.getOrganizationMembershipList({ organizationId: id, limit: pageSize, offset });
    if (!Array.isArray(members.data) || !Number.isSafeInteger(members.totalCount)
        || members.totalCount < 0 || members.data.some((m) => m.organization?.id !== id)) {
      throw fail(503, 'Clerk did not return a verified member list.');
    }
  } catch (err) {
    if (err instanceof admin.AdminError) throw err;
    if (err?.status === 404) throw fail(404, 'Organization not found.');
    throw fail(503, 'Could not load organization details from Clerk.');
  }

  const row = await db.prepare(`SELECT b.mode, b.updated_at, a.plan, a.subscription_status, a.cancel_at_period_end, t.state
    FROM org_billing_modes b LEFT JOIN stripe_sandbox_accounts a ON a.org_id=b.org_id
    LEFT JOIN stripe_sandbox_attempts t ON t.org_id=a.org_id AND t.id=a.attempt_id WHERE b.org_id=?`).get(id);

  return {
    organization: { id, name: org.name, slug: org.slug || null, createdAt: finiteDate(org.createdAt) },
    memberCount: members.totalCount,
    members: members.data.map(({ id: membershipId, role, publicUserData, createdAt }) => ({
      id: membershipId, role, joinedAt: finiteDate(createdAt),
      name: [publicUserData?.firstName, publicUserData?.lastName].filter(Boolean).join(' ') || null,
      identifier: publicUserData?.identifier || null,
    })),
    nextOffset: offset + pageSize < members.totalCount ? offset + pageSize : null,
    pageSize,
    billing: {
      mode: row?.mode ?? 'disabled',
      updatedAt: row?.updated_at ?? null,
      sandbox: row?.plan && row?.subscription_status
        ? { plan: row.plan, status: row.subscription_status, cancelAtPeriodEnd: row.cancel_at_period_end }
        : null,
      sandboxCheckoutPending: !row?.subscription_status && ['reserved', 'open', 'complete'].includes(row?.state),
    },
    // Keep unknown off dashboards until verified Stripe receipts and provider usage
    // can be assigned to the same org. No sandbox invoice is real revenue.
    economics: { netRevenue: null, providerCost: null, contribution: null },
  };
}

module.exports = { organizationDetails };
