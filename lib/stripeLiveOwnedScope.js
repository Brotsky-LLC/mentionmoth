const db = require('./db');
const { pilotSlug, validOrgId } = require('./stripeLiveOrgConfig');

const userId = (value) => typeof value === 'string' && /^user_[A-Za-z0-9_]{1,120}$/.test(value);
async function verifiedLiveBillingMembership(session, slug, cfg, { lock = false, write = false } = {}) {
  if (session?.status !== 200 || !userId(session.userId) || slug !== pilotSlug || !validOrgId(cfg?.orgId)) return null;
  const member = await db.prepare(`
    SELECT o.id, o.slug, m.role
    FROM owned_organization_members m
    JOIN owned_organizations o ON o.id=m.organization_id
    JOIN org_billing_modes b ON b.org_id=o.id::text
    WHERE o.id=? AND o.slug=? AND m.auth_user_id=? AND b.mode='live'
    ${lock ? 'FOR SHARE OF m, b' : ''}
  `).get(cfg.orgId, pilotSlug, session.userId);
  if (!member || (write && member.role !== 'owner')) return null;
  return member;
}

module.exports = { verifiedLiveBillingMembership };
