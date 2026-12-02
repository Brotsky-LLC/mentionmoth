// Links the billing provider asks for, read from its dependency-free manifest (mm-billing/manifest),
// so light components such as ProjectLimitNotice never pull the provider's UI into their bundle.
import manifest from 'mm-billing/manifest';
import { orgAppHref } from '../lib/organizationNavigation';

let upgradeSection: string | null = validSection(manifest?.upgradeSection);
function validSection(section: unknown) {
  return typeof section === 'string' && /^[a-z][a-z0-9-]{0,40}$/.test(section) ? section : null;
}

/** Test hook: pretend the provider asks for another upgrade page (or none). */
export function setUpgradeSection(section: string | null) {
  upgradeSection = validSection(section);
}

/** Where "Compare upgrade options" goes when an organization reaches a limit; null hides the link. */
export function upgradeHref(organizationSlug: string): string | null {
  return upgradeSection ? orgAppHref(organizationSlug, upgradeSection) : null;
}
