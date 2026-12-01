import Link from 'next/link';
import { ArrowLeft, Building2, ChevronRight } from 'lucide-react';
import { organizationsHref, orgAppHref, orgProjectHref, type OrganizationRole, type SidebarOrganization, type SidebarProject } from '../lib/organizationNavigation';

import { OnboardingCreateOrganization } from './OnboardingCreateOrganization';
import { OnboardingTeam } from './OnboardingTeam';

export type OrgMembership = SidebarOrganization & { role: OrganizationRole };
export type DirectoryProject = SidebarProject;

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
      {verified && <p className="mt-2 text-sm text-muted-foreground">An organization is where your team keeps related brands, projects, and reports together.</p>}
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
      {verified && trackerAccess && <OnboardingCreateOrganization first={organizations.length === 0} />}
    </> : <>
      <h1 className="break-words text-2xl font-semibold">{active.name}</h1>
      <p className="mt-1 text-sm capitalize text-muted-foreground">Your role: {active.role}</p>
      <section aria-labelledby="organization-projects-title" className="mt-5 min-w-0 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="organization-projects-title" className="text-lg font-semibold">Projects</h2>
          {trackerAccess && <Link href={orgAppHref(active.slug, 'new')} className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
            {projects.length ? 'New project' : 'Create your first project'}
          </Link>}
        </div>
        {projects.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No projects are assigned to this organization. Start with a brand or website you want to track.</p>
          : <ul className="mt-2 divide-y">
            {projects.map((project) => {
              const identity = <span className="min-w-0 break-words">
                <span className="block font-medium">{project.name}{project.archived_at && <span className="ml-2 text-xs font-normal text-muted-foreground">Archived</span>}</span>
                {project.target_domain && <>{' '}<span className="block text-sm text-muted-foreground">{project.target_domain}</span></>}
              </span>;
              return <li key={project.id}>
                {trackerAccess ? <Link href={orgProjectHref(active.slug, project.id)}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-md px-2 py-2 no-underline hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
                  {identity}
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                </Link> : <div className="flex min-h-11 items-center px-2 py-2">{identity}</div>}
              </li>;
            })}
          </ul>}
      </section>
      {verified && <OnboardingTeam organizationSlug={active.slug} />}
    </>}
  </section>;
}
