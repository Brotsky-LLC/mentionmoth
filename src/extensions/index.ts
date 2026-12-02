// Client-side extension registry. The billing provider's UI comes from `mm-billing/client`, which
// next.config.ts points at ./none.ts when the package is not installed.
import installed from 'mm-billing/client';
import type { Status } from '../lib/app';
import type { BillingClientExtension, ExtensionPage } from './types';

let billing: BillingClientExtension = installed ?? {};

/** Test hook: render the app with another extension (or none). */
export function setBillingClientExtension(extension: BillingClientExtension | null) {
  billing = extension ?? {};
}

export const billingClient = () => billing;

export function hasFeature(status: Status | null | undefined, name: string) {
  return status?.features?.[name] === true;
}

/** Extension pages the sidebar shows. A page tied to a feature waits until /api/status turns it on. */
export function extensionPages(status: Status | null | undefined): ExtensionPage[] {
  return (billing.pages ?? []).filter((page) => /^[a-z][a-z0-9-]{0,40}$/.test(page.section) && !corePages.has(page.section)
    && (!page.feature || hasFeature(status, page.feature)));
}
const corePages = new Set(['p', 'models', 'settings', 'feedback', 'notifications', 'new']);

export function upgradeHref(organizationSlug: string): string | null {
  return billing.upgradeHref?.(organizationSlug) ?? null;
}
