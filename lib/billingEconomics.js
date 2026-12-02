const db = require('./db');
const { assertAdmin } = require('./adminAccess');

// Historical rows do not record the paying organization or key owner.
// Never assign them to an org based on Clerk membership or current settings.
async function billingEconomics(access) {
  assertAdmin(access);
  const row = await db.prepare(`
    WITH saved_costs AS (
      SELECT cost FROM responses WHERE created_at >= now() - interval '30 days'
      UNION ALL SELECT judge_cost FROM responses WHERE created_at >= now() - interval '30 days'
      UNION ALL SELECT cost FROM insights WHERE created_at >= now() - interval '30 days'
    )
    SELECT SUM(cost) FILTER (WHERE cost >= 0 AND cost < 'Infinity'::float8) AS observed_cost,
           COUNT(*) FILTER (WHERE cost > 0 AND cost < 'Infinity'::float8) AS nonzero_entries
    FROM saved_costs
  `).get();
  return {
    windowDays: 30,
    currency: 'USD',
    unattributedModelCost: row.nonzero_entries > 0 ? row.observed_cost : null,
    // Until verified payment and provider usage ledgers exist, neither value is known.
    orgRevenue: null,
    orgProviderCost: null,
  };
}

module.exports = { billingEconomics };
