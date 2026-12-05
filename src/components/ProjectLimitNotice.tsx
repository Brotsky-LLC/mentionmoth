import { Lock } from 'lucide-react';
import { type OrganizationRole } from '../lib/organizationNavigation';
import { projectPlanNames, type ProjectUsage } from '../lib/projectPlan';
import { upgradeHref } from '../extensions/links';
import { canManageBilling } from '../lib/billingAccess';

export function ProjectLimitNotice({ organizationSlug, usage, role, className = '' }: {
  organizationSlug: string; usage: ProjectUsage; role?: OrganizationRole; className?: string;
}) {
  // Owners and admins manage billing; members can't see the plans page, so they get no link.
  const managesBilling = canManageBilling(role);
  // The billing provider decides where upgrades happen; self-hosted installs show no link.
  const upgrade = managesBilling ? upgradeHref(organizationSlug) : null;
  return <div role="status" className={`rounded-lg border border-warning/45 bg-warning/10 p-3 text-sm text-foreground ${className}`}>
    <p className="font-semibold">Project limit reached</p>
    <p className="mt-1">{projectPlanNames[usage.plan]} allows {usage.limit} {usage.limit === 1 ? 'project' : 'projects'}. This organization has {usage.used}, including archived projects.</p>
    {!managesBilling && <p className="mt-2 flex items-start gap-2 rounded-md bg-background/70 px-2.5 py-2 font-medium">
      <Lock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span>Only owners and admins can change this organization’s plan. Ask one of them to upgrade.</span>
    </p>}
    {upgrade && <a href={upgrade} className="mt-2 inline-block font-medium text-primary underline underline-offset-4">Compare upgrade options</a>}
  </div>;
}
