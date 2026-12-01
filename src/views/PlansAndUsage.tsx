import { projectPlanNames } from '../lib/projectPlan';
import type { SidebarOrganization } from '../lib/organizationNavigation';
import { usesOwnedSandboxBilling } from '../lib/sandboxBillingView';
import { creditPacks } from '../lib/creditPacks';
import { OwnedStripeSandboxBilling, StripeSandboxBilling } from './StripeSandboxBilling';
import { LiveOrganizationBilling } from './LiveOrganizationBilling';
import { Card, CardHead, Pill } from '../components/ui';

type FreeQuota = { limit: number; used: number; remaining: number };

const offers = [
  { name: 'Free', price: '$0', details: '1 project and 100 check credits.' },
  { name: 'Starter', price: '$39 / month', details: '400 check credits each month across up to 3 projects.' },
  { name: 'Team', price: '$99 / month', details: '1,000 shared check credits each month across up to 10 projects.' },
  { name: 'Agency', price: '$249 / month', details: 'Unlimited projects. Included check credits to be announced.' },
] as const;

export function PlansAndUsage({ quota, organization }: { quota?: FreeQuota | null; organization?: SidebarOrganization }) {
  const usage = organization?.usage;
  const ownedSandbox = organization && usesOwnedSandboxBilling(organization.slug);
  return (
    <Card className="xl:col-span-2">
      <CardHead title="Plans & usage" sub="Monthly subscriptions and prepaid credit add-ons" />
      {usage && <div className="mb-4 rounded-lg border bg-muted/30 p-4">
        <h3 className="text-sm font-semibold">{organization.name} · {projectPlanNames[usage.plan]} plan</h3>
        <p className="mt-1 text-sm" role="status">{usage.used} {usage.limit === null ? 'projects · Unlimited projects' : `of ${usage.limit} project slots used`}. Archived projects count toward the limit.</p>
        {!ownedSandbox && <p className="mt-2 text-sm text-muted-foreground">{organization.role === 'owner'
          ? 'Contact your MentionMoth representative if you need a different plan and do not see a checkout option.'
          : 'Ask an organization owner to request a different plan.'}</p>}
      </div>}
      {ownedSandbox && <OwnedStripeSandboxBilling key={organization.slug} orgSlug={organization.slug} />}
      {quota && <div className="mb-4 rounded-lg border border-border bg-muted/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Your current run allowance</h3>
          <Pill>Legacy access</Pill>
        </div>
        <p className="mt-2 text-sm font-medium" role="status">
          {quota.remaining} of {quota.limit} runs remaining · {quota.used} used
        </p>
      </div>}
      <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4" aria-label="Subscription pricing preview">
        {offers.map((offer) => (
          <div className="rounded-lg border border-border p-4" key={offer.name}>
            <h3 className="text-sm font-semibold">{offer.name}</h3>
            <p className="mt-1 font-semibold tabular-nums">{offer.price}</p>
            <p className="mt-1 text-sm text-muted-foreground">{offer.details}</p>
          </div>
        ))}
      </div>
      <section aria-labelledby="credit-packs-heading" className="mt-5">
        <h3 id="credit-packs-heading" className="text-sm font-semibold">Prepaid credit packs</h3>
        <p className="mt-1 text-sm text-muted-foreground">Optional one-time add-ons for subscribers.</p>
        <ul className="mt-3 grid gap-3 sm:grid-cols-3">
          {creditPacks.map(({ credits, cents, savingsPercent }) => (
            <li key={credits} className="rounded-lg border border-border p-4">
              <h4 className="text-sm font-semibold">{credits.toLocaleString('en-US')} check credits</h4>
              <p className="mt-1 font-semibold tabular-nums">${cents / 100} once</p>
              {savingsPercent > 0 && <p className="mt-1 text-sm text-muted-foreground">Save {savingsPercent}% vs. the 100-credit pack</p>}
            </li>
          ))}
        </ul>
      </section>
      <p className="mt-3 text-sm text-muted-foreground">
        One check is one question on one model. Credit rates depend on the model and web search, and will be shown before a run. Credit packs are not available yet. No automatic overages.
      </p>
      {organization?.slug === 'aegis' && <LiveOrganizationBilling key={organization.slug} orgSlug={organization.slug} />}
      {!organization && <StripeSandboxBilling />}
    </Card>
  );
}
