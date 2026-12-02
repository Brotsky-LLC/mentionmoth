import { type OrganizationRole } from '../lib/organizationNavigation';
import { projectPlanNames, type ProjectUsage } from '../lib/projectPlan';
import { upgradeHref } from '../extensions/links';

export function ProjectLimitNotice({ organizationSlug, usage, role, className = '' }: {
  organizationSlug: string; usage: ProjectUsage; role?: OrganizationRole; className?: string;
}) {
  // The billing provider decides where upgrades happen; self-hosted installs show no link.
  const upgrade = upgradeHref(organizationSlug);
  return <div role="status" className={`rounded-lg border border-warning/45 bg-warning/10 p-3 text-sm text-foreground ${className}`}>
    <p className="font-semibold">Project limit reached</p>
    <p className="mt-1">{projectPlanNames[usage.plan]} allows {usage.limit} {usage.limit === 1 ? 'project' : 'projects'}. This organization has {usage.used}, including archived projects.</p>
    {role && role !== 'owner' && <p className="mt-1 text-muted-foreground">Ask an organization owner to upgrade.</p>}
    {upgrade && <a href={upgrade} className="mt-2 inline-block font-medium text-primary underline underline-offset-4">Compare upgrade options</a>}
  </div>;
}
