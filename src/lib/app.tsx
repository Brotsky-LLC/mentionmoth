import { createContext, useContext } from 'react';
import type { SidebarOrganization } from './organizationNavigation';

export type FreeQuota = { defaultLimit: number; overrideLimit: number | null; limit: number; used: number; remaining: number };
export type Status = {
  key_configured: boolean; key_source: string | null; key_hint: string | null; key: any; unread: number;
  can_view_provider_costs?: boolean;
  org_check_credit_balance?: number | null;
  /** Feature switches from the billing provider (src/extensions). */
  features?: Record<string, boolean>;
  free_quota?: FreeQuota | null; can_manage_key?: boolean; can_manage_free_quota?: boolean;
  /** The hosted app (app.mentionmoth.com) rather than a self-hosted install. */
  hosted?: boolean;
};
export type ProjectLite = { id: string; name: string; target_domain?: string; question_count: number; archived_at?: string | null; position?: number | null };

export const AppCtx = createContext<{
  canViewProviderCosts: boolean;
  /** The organization this screen is scoped to (?org=slug), when there is one. */
  organization?: SidebarOrganization;
  status: Status | null;
  projects: ProjectLite[];
  projectOrganization?: SidebarOrganization;
  transferDestinations?: SidebarOrganization[];
  reloadStatus: () => void;
  reloadProjects: () => void;
}>({ canViewProviderCosts: false, status: null, projects: [], reloadStatus: () => {}, reloadProjects: () => {} });

export const useApp = () => useContext(AppCtx);
