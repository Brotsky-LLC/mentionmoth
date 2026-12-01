import Link from 'next/link';
import { ArrowLeft, Building2 } from 'lucide-react';
import { organizationsHref, orgProjectHref, type SidebarOrganization } from '../lib/organizationNavigation';

export type OrgMembership = SidebarOrganization & { role: 'owner' | 'admin' | 'member' };
export type DirectoryProject = { id: string; name: string; target_domain?: string };

export function OrganizationDirectory({ organizations, active, projects, verified, trackerAccess, backLink = false }: {
  organizations: OrgMembership[];
  active?: OrgMembership;
  projects: DirectoryProject[];
  verified: boolean;
  trackerAccess: boolean;
  backLink?: boolean;
}) {
  return <section className="mx-auto max-w-4xl">
    {backLink && <Link href='/app' className="mb-4 inline-flex items-center gap-2 text-sm no-underline hover:underline">
      <ArrowLeft className="size-4" aria-hidden="true" /> {active ? 'All organizations' : 'Back to app'}
    </Link>}
    {!active ? <>
      <h1 className="text-2xl font-semibold">Your organizations</h1>
      {!verified ? <p className="mt-4 text-sm text-muted-foreground">Sign in with an approved MentionMoth account to see your organizations.</p>
        : organizations.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">You don’t belong to a MentionMoth organization yet.</p>
          : <ul className="mt-5 grid gap-3 sm:grid-cols-2">
            {organizations.map((org) => <li key={org.slug} className="min-w-0">
              <Link className="flex h-full items-start gap-3 rounded-xl border bg-card p-4 no-underline hover:border-ring"
                href={organizationsHref(org.slug)}>
                <Building2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words"><strong className="block">{org.name}</strong>
                  <span className="text-sm capitalize text-muted-foreground">{org.role}</span></span>
              </Link>
            </li>)}
          </ul>}
    </> : <>
      <h1 className="break-words text-2xl font-semibold">{active.name}</h1>
      <p className="mt-1 text-sm capitalize text-muted-foreground">Your role: {active.role}</p>
      <section aria-labelledby="organization-projects-title" className="mt-5 min-w-0 rounded-xl border bg-card p-4">
        <h2 id="organization-projects-title" className="text-lg font-semibold">Projects</h2>
        {projects.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No projects are assigned to this organization.</p>
          : <ul className="mt-2 divide-y">
            {projects.map((project) => <li key={project.id} className="break-words py-2">
              {trackerAccess ? <Link className="font-medium" href={orgProjectHref(active.slug, project.id)}>{project.name}</Link>
                : <p className="font-medium">{project.name}</p>}
              {project.target_domain && <p className="text-sm text-muted-foreground">{project.target_domain}</p>}
            </li>)}
          </ul>}
      </section>
    </>}
  </section>;
}
