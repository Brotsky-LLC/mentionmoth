import { Coins, FolderKanban } from 'lucide-react';
import type { SidebarOrganization } from '../lib/organizationNavigation';
import { usesOwnedSandboxBilling } from '../lib/sandboxBillingView';
import { creditPacks } from '../lib/creditPacks';
import { planCardActions, projectUsageMeter } from '../lib/planCatalog';
import { cn } from '../lib/cn';
import { OwnedSandboxPlans, StripeSandboxPlans } from './StripeSandboxBilling';
import { LivePlans } from './LiveOrganizationBilling';
import { PlanGrid } from './PlanGrid';
import { Card, Pill } from '../components/ui';

type FreeQuota = { limit: number; used: number; remaining: number };

export function PlansAndUsage({ quota, organization }: { quota?: FreeQuota | null; organization?: SidebarOrganization }) {
  const usage = organization?.usage;
  const currentPlan = usage?.plan;
  const ownedSandbox = organization && usesOwnedSandboxBilling(organization.slug);
  const plans = !organization ? <StripeSandboxPlans />
    : ownedSandbox ? <OwnedSandboxPlans key={organization.slug} orgSlug={organization.slug} currentPlan={currentPlan} />
    : organization.slug === 'aegis' ? <LivePlans key={organization.slug} orgSlug={organization.slug} currentPlan={currentPlan} isOwner={organization.role === 'owner'} />
    : <PlanGrid currentPlan={currentPlan} actions={planCardActions({ mode: null, choices: [], currentPlan })} />;
  return (
    <Card className="p-6 xl:col-span-2">
      <header className="mb-5">
        <h2 className="font-heading font-semibold text-xl tracking-tight">Plans &amp; usage</h2>
        <p className="mt-1 text-sm text-muted-foreground">Monthly subscriptions and prepaid credit add-ons</p>
      </header>
      {usage && organization && <UsageSummary organization={organization} usage={usage} hideContactNote={!!ownedSandbox || organization.slug === 'aegis'} />}
      {quota && <div className="mb-5 rounded-xl border bg-muted/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Your current run allowance</h3>
          <Pill>Legacy access</Pill>
        </div>
        <p className="mt-2 text-sm font-medium" role="status">
          {quota.remaining} of {quota.limit} runs remaining · {quota.used} used
        </p>
      </div>}
      {plans}
      <section aria-labelledby="credit-packs-heading" className="mt-8">
        <div className="flex flex-wrap items-center gap-2">
          <Coins aria-hidden className="size-4 text-muted-foreground" />
          <h3 id="credit-packs-heading" className="font-heading font-semibold text-base">Prepaid credit packs</h3>
          <Pill>Coming soon</Pill>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Optional one-time add-ons for subscribers.</p>
        <ul className="mt-3 grid gap-3 sm:grid-cols-3">
          {creditPacks.map(({ credits, cents, savingsPercent }) => (
            <li key={credits} className="rounded-xl border border-dashed p-4">
              <div className="flex items-baseline justify-between gap-3">
                <h4 className="text-sm font-semibold">{credits.toLocaleString('en-US')} check credits</h4>
                <p className="font-semibold tabular-nums">${cents / 100} once</p>
              </div>
              {savingsPercent > 0 && <p className="mt-1 text-xs font-medium text-success-foreground">Save {savingsPercent}% vs. the 100-credit pack</p>}
            </li>
          ))}
        </ul>
      </section>
      <p className="mt-4 text-xs text-muted-foreground">
        One check is one question on one model. Credit rates depend on the model and web search, and will be shown before a run. Credit packs are not available yet. No automatic overages.
      </p>
    </Card>
  );
}

// Organizations with their own billing panel (Brotsky sandbox, AEGIS live) explain upgrades there.
function UsageSummary({ organization, usage, hideContactNote }: {
  organization: SidebarOrganization; usage: NonNullable<SidebarOrganization['usage']>; hideContactNote: boolean;
}) {
  const meter = projectUsageMeter(usage);
  return (
    <div className="mb-6 rounded-xl border bg-gradient-to-br from-primary/5 to-transparent p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <FolderKanban aria-hidden className="size-4 text-primary" />
          {organization.name} · {meter.planName} plan
        </h3>
        {meter.over && <Pill tone="warn">Over project limit</Pill>}
      </div>
      <p className="mt-1 text-sm" role="status">{meter.label}. Archived projects count toward the limit.</p>
      {meter.percent !== null && (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Project slots used"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={meter.percent}>
          <div className={cn('h-full rounded-full transition-[width]', meter.over ? 'bg-warning' : 'bg-primary')} style={{ width: `${meter.percent}%` }} />
        </div>
      )}
      {!hideContactNote && <p className="mt-3 text-sm text-muted-foreground">{organization.role === 'owner'
        ? 'Contact your MentionMoth representative if you need a different plan and do not see a checkout option.'
        : 'Ask an organization owner to request a different plan.'}</p>}
    </div>
  );
}
