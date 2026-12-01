import { ArrowLeft } from 'lucide-react';
import { organizationsHref, type SidebarOrganization } from '../lib/organizationNavigation';
import { OrganizationMark } from './OrganizationDashboard';
import { OnboardingTeam } from './OnboardingTeam';

export function OrganizationTeamPage({ organization }: { organization: SidebarOrganization }) {
  return <section className="mx-auto max-w-6xl">
    <nav aria-label="Breadcrumb" className="mb-4 text-sm">
      <a href={organizationsHref(organization.slug)} className="inline-flex items-center gap-1.5 text-muted-foreground no-underline hover:text-foreground hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> Organization overview
      </a>
    </nav>
    <header className="flex min-w-0 items-center gap-3">
      <OrganizationMark name={organization.name} size="lg" />
      <div className="min-w-0">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Team</h1>
        <p className="break-words text-sm text-muted-foreground">{organization.name}{organization.role && <> · Your role: <span className="capitalize">{organization.role}</span></>}</p>
      </div>
    </header>
    <OnboardingTeam organizationSlug={organization.slug} />
  </section>;
}
