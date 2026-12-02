import { Check, CircleCheck } from 'lucide-react';
import type { ProjectPlan } from '@mentionmoth/host';
import { planOffers, type PaidPlan, type PlanCardAction } from './planCatalog';
import { cn } from '@mentionmoth/host';
import { Button, Pill } from '@mentionmoth/host';

/** Subscription plans as cards; each card owns its own purchase/upgrade action. */
export function PlanGrid({ actions, currentPlan, busy, onCheckout, onSwitch, test }: {
  actions?: Partial<Record<ProjectPlan, PlanCardAction>>;
  currentPlan?: ProjectPlan;
  busy?: string | null;
  onCheckout?: (plan: PaidPlan) => void;
  onSwitch?: (plan: PaidPlan) => void;
  test?: boolean;
}) {
  return (
    <ul aria-label="Subscription plans" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {planOffers.map((offer) => {
        const action = actions?.[offer.plan] ?? null;
        const current = offer.plan === currentPlan;
        const headingId = `plan-${offer.plan}-name`;
        return (
          <li key={offer.plan} aria-labelledby={headingId} data-plan={offer.plan}
            className={cn('relative flex flex-col rounded-xl border bg-background p-5 shadow-xs/5 transition-shadow',
              current ? 'border-primary/50 ring-2 ring-primary/15' : 'hover:shadow-sm')}>
            <div className="flex items-center justify-between gap-2">
              <h3 id={headingId} className="font-heading font-semibold text-base">{offer.name}</h3>
              {current && <Pill tone="info">Current</Pill>}
            </div>
            <p className="mt-1 text-sm sm:min-h-10 text-muted-foreground">{offer.summary}</p>
            <p className="mt-4 flex items-baseline gap-1.5">
              <span className="font-heading font-semibold text-3xl tabular-nums tracking-tight">{offer.price}</span>
              <span className="text-sm text-muted-foreground">{offer.cadence}</span>
            </p>
            <ul className="mt-4 space-y-2 border-t pt-4 text-sm">
              {offer.features.map((feature) => (
                <li key={feature} className="flex items-start gap-2">
                  <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-5">
              <PlanAction action={action} busy={busy} onCheckout={action?.kind === 'switch' ? onSwitch : onCheckout} test={test} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function PlanAction({ action, busy, onCheckout, test }: { action: PlanCardAction; busy?: string | null; onCheckout?: (plan: PaidPlan) => void; test?: boolean }) {
  if (!action) return null;
  if (action.kind === 'checkout' || action.kind === 'switch') {
    return (
      <Button type="button" variant="primary" className="w-full" disabled={!!busy || !onCheckout} loading={busy === action.plan}
        onClick={() => onCheckout?.(action.plan)}>
        {action.label}
      </Button>
    );
  }
  if (action.kind === 'current') {
    return (
      <p className={cn('flex items-center justify-center gap-1.5 rounded-lg border border-dashed py-2 text-sm font-medium',
        test && action.label !== 'Current plan' ? 'text-warning-foreground' : 'text-primary')}>
        <CircleCheck aria-hidden className="size-4" />{action.label}
      </p>
    );
  }
  return <p className="py-2 text-center text-sm text-muted-foreground">{action.label}</p>;
}
