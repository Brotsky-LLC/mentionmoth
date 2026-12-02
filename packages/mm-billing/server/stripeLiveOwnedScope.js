const { db } = require('./host');
const { pilotSlug } = require('./stripeLiveOrgConfig');

const userId = (value) => typeof value === 'string' && /^user_[A-Za-z0-9_]{1,120}$/.test(value);
// The live pilot organization is identified by its hardcoded slug; no environment setting
// or billing-mode row is needed.
async function verifiedLiveBillingMembership(session, slug, cfg, { lock = false, write = false } = {}) {
  if (!cfg || session?.status !== 200 || !userId(session.userId) || slug !== pilotSlug) return null;
  const member = await db.prepare(`
    SELECT o.id, o.slug, m.role
    FROM owned_organization_members m
    JOIN owned_organizations o ON o.id=m.organization_id
    WHERE o.slug=? AND m.auth_user_id=?
    ${lock ? 'FOR SHARE OF m' : ''}
  `).get(pilotSlug, session.userId);
  if (!member || (write && member.role !== 'owner')) return null;
  return member;
}

module.exports = { verifiedLiveBillingMembership };
