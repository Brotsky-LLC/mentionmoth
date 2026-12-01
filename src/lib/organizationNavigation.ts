export type SidebarOrganization = { name: string; slug: string };
export const organizationsHref = (slug?: string) => '/app/organizations' + (slug ? '?' + new URLSearchParams({ org: slug }) : '');
export const orgAppHref = (slug: string, ...parts: string[]) => '/app?' + new URLSearchParams({ org: slug }) + (parts.length ? '#/' + parts.map(encodeURIComponent).join('/') : '');
export const orgProjectHref = (slug: string, id: string, ...parts: string[]) => orgAppHref(slug, 'p', id, ...parts);
