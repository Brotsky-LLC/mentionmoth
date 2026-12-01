import type { ProjectUsage } from './projectPlan';

export type OrganizationRole = 'owner' | 'admin' | 'member';
export type SidebarOrganization = { name: string; slug: string; role?: OrganizationRole; usage?: ProjectUsage };
export const organizationsHref = (slug?: string) => '/app/organizations' + (slug ? '?' + new URLSearchParams({ org: slug }) : '');
export const organizationTeamHref = (slug: string) => '/app/organizations/team?' + new URLSearchParams({ org: slug });

export function organizationInScope<T extends { slug: string }>(organizations: T[], requested: string | string[] | undefined) {
  return typeof requested === 'string' ? organizations.find(org => org.slug === requested) : undefined;
}

export const orgAppHref = (slug: string, ...parts: string[]) => '/app?' + new URLSearchParams({ org: slug }) + (parts.length ? '#/' + parts.map(encodeURIComponent).join('/') : '');
export const orgProjectHref = (slug: string, id: string, ...parts: string[]) => orgAppHref(slug, 'p', id, ...parts);

export function filterSidebarOrganizations(organizations: SidebarOrganization[], query: string) {
  const term = query.trim().toLowerCase();
  return term ? organizations.filter(({ name, slug }) => name.toLowerCase().includes(term) || slug.toLowerCase().includes(term))
    : organizations;
}

export function organizationInitials(name: string) {
  const [first, second] = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!first) return '?';
  const firsts = second ? [Array.from(first)[0], Array.from(second)[0]] : Array.from(first).slice(0, 2);
  return firsts.join('').toUpperCase();
}

export type SidebarProject = { id: string; name: string; target_domain?: string; archived_at?: string | null };
export const activeOrganizationProjects = (projects: SidebarProject[]) => projects.filter(project => !project.archived_at);

export function filterOrganizationProjects(projects: SidebarProject[], query: string) {
  const term = query.trim().toLowerCase();
  return term ? projects.filter(({ name, target_domain }) => name.toLowerCase().includes(term) || target_domain?.toLowerCase().includes(term)) : projects;
}
