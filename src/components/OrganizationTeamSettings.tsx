import type { SidebarOrganization } from '../lib/organizationNavigation';
import { OrganizationMark } from './OrganizationDashboard';
import { OnboardingTeam } from './OnboardingTeam';
import { OrganizationMembers } from './OrganizationMembers';

/** Settings → Team: who belongs to the organization, and who can join through invitation links. */
export function OrganizationTeamSettings({ organization }: { organization: SidebarOrganization }) {
  return <section aria-labelledby="team-settings-title" className="max-w-[1100px]">
    <header className="flex min-w-0 items-center gap-3">
      <OrganizationMark name={organization.name} size="lg" />
      <div className="min-w-0">
        <h2 id="team-settings-title" className="font-heading text-xl font-semibold tracking-tight">Team</h2>
        <p className="break-words text-sm text-muted-foreground">{organization.name}{organization.role && <> · Your role: <span className="capitalize">{organization.role}</span></>}</p>
      </div>
    </header>
    <OrganizationMembers organizationSlug={organization.slug} organizationName={organization.name} />
    <OnboardingTeam organizationSlug={organization.slug} />
  </section>;
}
