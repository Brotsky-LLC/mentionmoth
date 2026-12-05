export const projectPlanNames = { free: 'Free', starter: 'Starter', team: 'Team', agency: 'Agency' } as const;
export type ProjectPlan = keyof typeof projectPlanNames;
export type ProjectUsage = { plan: ProjectPlan; used: number; limit: number | null; credits?: number };
export type ProjectLimit = ProjectUsage & { organizationSlug: string };

export function projectLimitReached(usage?: ProjectUsage | null) {
  return !!usage && usage.limit !== null && usage.used >= usage.limit;
}
