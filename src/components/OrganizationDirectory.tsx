import Link from 'next/link';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { organizationsHref, type OrganizationRole, type SidebarOrganization, type SidebarProject } from '../lib/organizationNavigation';

import { OnboardingCreateOrganization } from './OnboardingCreateOrganization';
import { OrganizationDashboard, OrganizationMark, currentBg } from './OrganizationDashboard';
import { Mote } from './mote/Mote';

export type OrgMembership = SidebarOrganization & { role: OrganizationRole; projectCount?: number };
export type DirectoryProject = SidebarProject;

const journey = [
  ['Organization', 'A home for your team’s brands and reports.'],
  ['Project', 'The brand or website AI should recommend.'],
  ['First report', 'Ask a few buyer questions across models.'],
] as const;

export function OrganizationDirectory({ organizations, active, projects, verified, trackerAccess, backLink = false }: {
  organizations: OrgMembership[];
  active?: OrgMembership;
  projects: DirectoryProject[];
  verified: boolean;
  trackerAccess: boolean;
  backLink?: boolean;
}) {
  if (active) return <section className="mx-auto max-w-6xl">
    {backLink && <nav aria-label="Breadcrumb" className="mb-3 text-sm">
      <Link href="/app" className="inline-flex items-center gap-1.5 text-muted-foreground no-underline hover:text-foreground hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> All organizations
      </Link>
    </nav>}
    <OrganizationDashboard organization={active} projects={projects} verified={verified} trackerAccess={trackerAccess} />
  </section>;

  const first = verified && trackerAccess && organizations.length === 0;
  return <section className="mx-auto max-w-4xl">
    {backLink && !verified && <Link href='/app' className="mb-4 inline-flex items-center gap-2 text-sm no-underline hover:underline">
      <ArrowLeft className="size-4" aria-hidden="true" /> Back to app
    </Link>}
    <h1 className="font-heading text-2xl font-semibold tracking-tight">Your organizations</h1>
    {verified && !first && <p className="mt-1 text-sm text-muted-foreground">Pick an organization to see its projects, reports and team.</p>}
    {!verified ? <p className="mt-4 text-sm text-muted-foreground">Sign in with an approved MentionMoth account to see your organizations.</p>
      : first ? <div className="mt-5 overflow-hidden rounded-2xl border bg-card" data-testid="first-organization">
        <div className="flex flex-wrap items-center gap-4 border-b bg-primary/5 p-5">
          <Mote pose="hello" size={72} motion={['wave', 'blink']} />
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="text-lg font-semibold">Welcome to MentionMoth</h2>
            <p className="mt-1 text-sm text-muted-foreground">Three steps to your first report on how AI assistants talk about your brand. Start by naming your organization.</p>
          </div>
        </div>
        <ol aria-label="Getting started" className="grid grid-cols-3 gap-px bg-border">
          {journey.map(([title, detail], i) => <li key={title} className={(i === 0 ? currentBg : 'bg-card') + ' p-4'} aria-current={i === 0 ? 'step' : undefined}>
            <span className={'mb-2 grid size-7 place-items-center rounded-full border text-xs font-semibold ' + (i === 0 ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground')}>{i + 1}</span>
            <span className="block text-sm font-medium">{title}</span>
            <span className="hidden text-xs text-muted-foreground sm:block">{detail}</span>
          </li>)}
        </ol>
        <div className="border-t p-5"><OnboardingCreateOrganization first /></div>
      </div>
        : <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {organizations.map((org) => <li key={org.slug} className="min-w-0">
            <Link className="flex h-full items-center gap-3 rounded-2xl border bg-card p-4 no-underline transition-colors hover:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              href={organizationsHref(org.slug)}>
              <OrganizationMark name={org.name} />
              <span className="min-w-0 flex-1 break-words"><strong className="block">{org.name}</strong>
                <span className="text-sm text-muted-foreground"><span className="capitalize">{org.role}</span>
                  {org.projectCount !== undefined && <> · {org.projectCount} project{org.projectCount === 1 ? '' : 's'}</>}</span></span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>)}
        </ul>}
    {verified && trackerAccess && !first && <OnboardingCreateOrganization />}
  </section>;
}
