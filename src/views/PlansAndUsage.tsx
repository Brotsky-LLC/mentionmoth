import { StripeSandboxBilling } from './StripeSandboxBilling';
import { Card, CardHead, Pill } from '../components/ui';

type FreeQuota = { limit: number; used: number; remaining: number };

const offers = [
  { name: 'Starter', price: '$39 / month', details: '400 check credits each month for one project.' },
  { name: 'Team', price: '$99 / month', details: '1,000 shared check credits each month across up to five projects.' },
  { name: 'Extra credits', price: '$10 once', details: 'An optional prepaid pack of 100 check credits.' },
] as const;

export function PlansAndUsage({ quota }: { quota?: FreeQuota | null }) {
  return (
    <Card className="xl:col-span-2">
      <CardHead title="Plans & usage" sub="Free runs and planned paid check credits" />
      <div className="mb-4 rounded-lg border border-border bg-muted/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Free · Bring your own key</h3>
          <Pill>{quota ? '$0 through MentionMoth' : 'Preview'}</Pill>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Use your own OpenRouter key. OpenRouter usage charges may apply. The default is 10 total runs per organization, with a limit an admin can change.
        </p>
        {quota ? (
          <p className="mt-2 text-sm font-medium" role="status">
            {quota.remaining} of {quota.limit} runs remaining · {quota.used} used
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">No free run allowance is currently available to display.</p>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3" aria-label="Paid pricing preview">
        {offers.map((offer) => (
          <div className="rounded-lg border border-border p-4" key={offer.name}>
            <h3 className="text-sm font-semibold">{offer.name}</h3>
            <p className="mt-1 font-semibold tabular-nums">{offer.price}</p>
            <p className="mt-1 text-sm text-muted-foreground">{offer.details}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        One check is one question on one model. Credit rates depend on the model and web search, and will be shown before a run. Paid plans are not available yet. No automatic overages.
      </p>
      <StripeSandboxBilling />
    </Card>
  );
}
