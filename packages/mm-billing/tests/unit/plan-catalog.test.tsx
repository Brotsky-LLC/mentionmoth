import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { liveCheckoutChoices, liveSwitchChoices, planCardActions, planOffers, projectUsageMeter, verifiedStripeRedirect } from '../../client/planCatalog';
import { PlanGrid } from '../../client/PlanGrid';
import { livePlans } from '../../server/stripeLiveOrgConfig';
import { validPrice } from '../../server/stripeSandbox';
import { ownedSandboxSubscriptionPrices } from '../../server/stripePriceCatalog';

const cents = (price: string) => Number(price.replace('$', '')) * 100;

test('displayed plan prices match both the Stripe sandbox and live catalogs', () => {
  const sandboxPrices = ownedSandboxSubscriptionPrices()!;
  for (const offer of planOffers.filter((o) => o.plan !== 'free')) {
    const plan = offer.plan as 'starter' | 'team' | 'agency';
    expect(livePlans[plan].cents).toBe(cents(offer.price));
    const id = sandboxPrices[plan];
    expect(validPrice({ id, livemode: false, active: true, currency: 'usd', unit_amount: cents(offer.price), type: 'recurring',
      recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' }, billing_scheme: 'per_unit' }, plan, id, { ownedOrganizationId: 'fixture' })).toBe(true);
  }
});

test('sandbox owners get one test checkout per offered card, never on the current plan', () => {
  const actions = planCardActions({ mode: 'sandbox', choices: ['starter', 'team', 'agency'], currentPlan: 'free', canManage: true });
  expect(actions).toEqual({
    free: { kind: 'current', label: 'Current plan' },
    starter: { kind: 'checkout', plan: 'starter', label: 'Test Starter checkout' },
    team: { kind: 'checkout', plan: 'team', label: 'Test Team checkout' },
    agency: { kind: 'checkout', plan: 'agency', label: 'Test Agency checkout' },
  });
  const pending = planCardActions({ mode: 'sandbox', choices: ['team'], currentPlan: 'free', checkoutPending: true, canManage: true });
  expect(pending.team).toEqual({ kind: 'checkout', plan: 'team', label: 'Resume Team test checkout' });
  expect(pending.starter).toBeNull();
  const subscribed = planCardActions({ mode: 'sandbox', choices: [], currentPlan: 'free', testPlan: 'team', canManage: true });
  expect(subscribed.team).toEqual({ kind: 'current', label: 'Active test plan' });
  expect(subscribed.starter).toBeNull();
});

test('live checkout is owner-only, only offers upgrades, and never sells Agency', () => {
  expect(liveCheckoutChoices(null)).toEqual([]);
  expect(liveCheckoutChoices({ enabled: false, canManage: true })).toEqual([]);
  expect(liveCheckoutChoices({ enabled: true, canManage: false })).toEqual([]);
  // A plan set by hand can still be upgraded online; nothing is offered at or below it.
  expect(liveCheckoutChoices({ enabled: true, canManage: true }, 'starter')).toEqual(['team']);
  expect(liveCheckoutChoices({ enabled: true, canManage: true }, 'team')).toEqual([]);
  expect(planCardActions({ mode: 'live', choices: ['team'], currentPlan: 'starter', canManage: true }).team)
    .toEqual({ kind: 'checkout', plan: 'team', label: 'Upgrade to Team' });
  // A current Stripe subscription is managed in the portal; an ended one can subscribe again.
  const sub = (status: string) => ({ enabled: true, canManage: true, subscription: { plan: 'starter' as const, status, cancelAtPeriodEnd: false } });
  expect(liveCheckoutChoices(sub('past_due'), 'free')).toEqual([]);
  expect(liveCheckoutChoices(sub('canceled'), 'free')).toEqual(['starter', 'team']);
  // Subscribers switch plans on Stripe's confirmation page, even while new checkouts are off.
  expect(liveSwitchChoices({ ...sub('active'), enabled: false, canPortal: true })).toEqual(['team']);
  expect(liveSwitchChoices({ ...sub('active'), canPortal: false })).toEqual([]);
  expect(liveSwitchChoices({ ...sub('canceled'), canPortal: true })).toEqual([]);
  const switching = planCardActions({ mode: 'live', choices: [], switchable: ['starter', 'team'], currentPlan: 'team', canManage: true });
  expect(switching.starter).toEqual({ kind: 'switch', plan: 'starter', label: 'Switch to Starter' });
  expect(switching.team).toEqual({ kind: 'current', label: 'Current plan' });
  expect(planCardActions({ mode: 'live', choices: [], switchable: ['team'], currentPlan: 'starter' }).team)
    .toEqual({ kind: 'switch', plan: 'team', label: 'Upgrade to Team' });
  expect(liveCheckoutChoices({ enabled: true, canManage: true }, 'free')).toEqual(['starter', 'team']);
  const actions = planCardActions({ mode: 'live', choices: ['starter', 'team'], currentPlan: 'free', canManage: true });
  expect(actions.starter).toEqual({ kind: 'checkout', plan: 'starter', label: 'Subscribe to Starter' });
  expect(actions.team).toEqual({ kind: 'checkout', plan: 'team', label: 'Subscribe to Team' });
  expect(actions.agency).toEqual({ kind: 'unavailable', label: 'Not available for checkout yet' });
  expect(planCardActions({ mode: 'live', choices: [], currentPlan: 'free', canManage: false }).agency).toBeNull();
  expect(planCardActions({ mode: null, choices: ['starter'], currentPlan: 'team' })).toEqual({
    free: null, starter: null, team: { kind: 'current', label: 'Current plan' }, agency: null,
  });
});

test('only Stripe-hosted checkout and portal URLs are followed', () => {
  for (const layout of ['c', 'g']) {
    const url = `https://checkout.stripe.com/${layout}/pay/cs_test_1?locale=en#fixture`;
    expect(verifiedStripeRedirect(url, 'checkout')).toBe(url);
  }
  expect(verifiedStripeRedirect('https://billing.stripe.com/p/session/test_1', 'portal')).toBe('https://billing.stripe.com/p/session/test_1');
  for (const [url, kind] of [
    ['https://billing.stripe.com/p/session/test_1', 'checkout'],
    ['https://checkout.stripe.com/c/pay/cs_test_1', 'portal'],
    ['https://checkout.stripe.com.evil.test/c/pay/x', 'checkout'],
    ['https://user:pw@checkout.stripe.com/c/pay/x', 'checkout'],
    ['http://checkout.stripe.com/c/pay/x', 'checkout'],
    ['https://checkout.stripe.com/other', 'checkout'],
    ['https://checkout.stripe.com/g/other/cs_test_1', 'checkout'],
    ['https://checkout.stripe.com/g/pay/', 'checkout'],
    ['not a url', 'portal'],
  ] as const) expect(() => verifiedStripeRedirect(url, kind)).toThrow(/could not be verified/);
});

test('project usage meter caps the bar and flags organizations over their limit', () => {
  expect(projectUsageMeter({ plan: 'free', used: 2, limit: 1 })).toEqual({ planName: 'Free', percent: 100, over: true, label: '2 of 1 project slots used' });
  expect(projectUsageMeter({ plan: 'team', used: 4, limit: 10 })).toEqual({ planName: 'Team', percent: 40, over: false, label: '4 of 10 project slots used' });
  expect(projectUsageMeter({ plan: 'agency', used: 1, limit: null })).toEqual({ planName: 'Agency', percent: null, over: false, label: '1 project · Unlimited projects' });
});

test('plan cards render their purchase button inside the matching card', () => {
  const html = renderToStaticMarkup(<PlanGrid currentPlan="free" onCheckout={() => {}}
    actions={planCardActions({ mode: 'sandbox', choices: ['team'], currentPlan: 'free', canManage: true })} />);
  const cards = html.match(/<li aria-labelledby="plan-[a-z]+-name"[\s\S]*?<\/div><\/li>/g) ?? [];
  expect(cards).toHaveLength(4);
  const team = cards.find((card) => card.includes('data-plan="team"'))!;
  expect(team).toContain('$99');
  expect(team).toContain('>Test Team checkout<');
  expect(cards.filter((card) => card.includes('<button'))).toHaveLength(1);
  expect(cards.find((card) => card.includes('data-plan="free"'))).toContain('Current plan');
});
