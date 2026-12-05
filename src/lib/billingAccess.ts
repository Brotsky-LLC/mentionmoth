import type { OrganizationRole } from './organizationNavigation';

/**
 * Who sees and manages an organization's billing (Plans & usage, upgrades, credit packs): owners and
 * admins. Members don't see billing at all. Without an organization (self-hosted, or before one is
 * chosen) there is no role and nothing is hidden. The billing provider enforces the same rule on its routes.
 */
export const canManageBilling = (role?: OrganizationRole) => !role || role === 'owner' || role === 'admin';
