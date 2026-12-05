import type { ComponentType, ReactNode } from 'react';
import type { Status } from '../lib/app';
import type { SidebarOrganization } from '../lib/organizationNavigation';

export type ExtensionPageProps = { organization?: SidebarOrganization; status?: Status | null };

/** A page at #/<section> in the app, with a link in the sidebar's Workspace menu. */
export type ExtensionPage = {
  section: string;
  /** Sidebar label and page heading. */
  label: string;
  icon: ComponentType;
  render: (props: ExtensionPageProps) => ReactNode;
  /** Open even before an OpenRouter key is set up (billing must stay reachable). */
  allowWithoutKey?: boolean;
  /** Only shown when /api/status reports this feature switch from the provider. */
  feature?: string;
  /** Billing pages are hidden from organization members (owners and admins only; src/lib/billingAccess.ts). */
  billing?: boolean;
};

/** A block on /admin or on the Settings page. */
export type ExtensionSection = {
  id: string;
  /** Sidebar label on /admin; defaults to the id in words. */
  label?: string;
  /** Sidebar icon on /admin; defaults to a card. */
  icon?: ComponentType<{ className?: string }>;
  render: () => ReactNode;
};

/** Everything the billing provider's client code may add to the app. Every field is optional. */
export type BillingClientExtension = {
  pages?: readonly ExtensionPage[];
  adminSections?: readonly ExtensionSection[];
  settingsSections?: readonly ExtensionSection[];
  /** Page section the sidebar credit balance links to; shown when the `creditBalance` feature is on. */
  creditBalanceSection?: string;
};
