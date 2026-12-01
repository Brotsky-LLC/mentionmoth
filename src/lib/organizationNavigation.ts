export type OrganizationRole = 'owner' | 'admin' | 'member';
export type SidebarOrganization = { name: string; slug: string; role?: OrganizationRole };
export const organizationsHref = (slug?: string) => '/app/organizations' + (slug ? '?' + new URLSearchParams({ org: slug }) : '');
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
