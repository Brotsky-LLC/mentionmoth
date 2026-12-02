// What the app passes each handler (lib/extensions/routes.ts in the app).
export type RouteContext = {
  params: Record<string, string>;
  currentAccess: (options?: { includeOrganization?: boolean }) => Promise<any>;
  organizationSession: (options?: { fresh?: boolean }) => Promise<any>;
};
