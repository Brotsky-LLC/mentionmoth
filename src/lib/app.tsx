import { createContext, useContext } from 'react';

export type Status = { key_configured: boolean; key_source: string | null; key_hint: string | null; key: any; unread: number };
export type ProjectLite = { id: string; name: string; question_count: number; archived_at?: string | null; position?: number | null };

export const AppCtx = createContext<{
  status: Status | null;
  projects: ProjectLite[];
  reloadStatus: () => void;
  reloadProjects: () => void;
}>({ status: null, projects: [], reloadStatus: () => {}, reloadProjects: () => {} });

export const useApp = () => useContext(AppCtx);
