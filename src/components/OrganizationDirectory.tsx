import Link from 'next/link';
import { ArrowLeft, Building2, ChevronRight } from 'lucide-react';
import { organizationsHref, orgAppHref, orgProjectHref, type OrganizationRole, type SidebarOrganization, type SidebarProject } from '../lib/organizationNavigation';

import { OnboardingCreateOrganization } from './OnboardingCreateOrganization';
import { OnboardingTeam } from './OnboardingTeam';
import { ProjectIcon } from './ProjectIcon';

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
  return <section className={active ? "mx-auto max-w-6xl" : "mx-auto max-w-4xl"}>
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
      <section aria-labelledby="organization-projects-title" className="mt-6 min-w-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="organization-projects-title" className="text-lg font-semibold">Projects</h2>
          {trackerAccess && <Link href={orgAppHref(active.slug, 'new')} className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
            {projects.length ? 'New project' : 'Create your first project'}
          </Link>}
        </div>
        {projects.length === 0 ? <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">No projects are assigned to this organization. Start with a brand or website you want to track.</p>
          : <ul aria-label="Organization projects" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-3.5">
            {projects.map((project) => {
              const content = <>
                {trackerAccess && <ProjectIcon project={project} />}
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block text-base font-semibold">{project.name}</span>
                  {project.target_domain && <>{' '}<span className="mt-0.5 block text-sm text-muted-foreground">{project.target_domain}</span></>}
                  {project.archived_at && <>{' '}<span className="mt-2 inline-block rounded-full border px-2 py-0.5 text-xs text-muted-foreground">Archived</span></>}
                </span>
              </>;
              const surface = "flex h-full min-h-24 items-start gap-3 rounded-2xl border bg-card p-4 text-card-foreground shadow-xs";
              return <li key={project.id} className="min-w-0">
                {trackerAccess ? <Link href={orgProjectHref(active.slug, project.id)}
                  className={surface + " no-underline transition-colors hover:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"}>
                  {content}
                  <ChevronRight aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-foreground" />
                </Link> : <div className={surface}>{content}</div>}
              </li>;
            })}
          </ul>}
      </section>
      {verified && <OnboardingTeam organizationSlug={active.slug} />}
    </>}
  </section>;
}
