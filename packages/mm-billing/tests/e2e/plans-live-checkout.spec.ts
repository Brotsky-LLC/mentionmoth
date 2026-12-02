import { build } from 'esbuild';
import { expect, test } from '@playwright/test';

// Live Stripe billing (production pilot org): purchase and upgrade buttons sit inside each plan card,
// only Stripe-hosted URLs are followed, and subscribers switch plans in Stripe instead of a second checkout.
test('live owners subscribe or upgrade from inside a plan card; members get no checkout', async ({ page, request }) => {
  const { outputFiles } = await build({ entryPoints: ['packages/mm-billing/tests/e2e/fixtures/owned-stripe-sandbox.tsx'],
    bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
    plugins: [{
      name: 'legacy-clerk-unused-in-owned-fixture',
      setup(builder) {
        builder.onResolve({ filter: /^@clerk\/nextjs$/ }, () => ({ path: 'clerk-fixture', namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: 'export function OrganizationSwitcher(){throw Error("Unexpected legacy Clerk UI")} export const useAuth=OrganizationSwitcher',
        }));
      },
    }],
  });
  const app = await (await request.get('/app')).text();
  const styles = app.match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  const checkout = 'https://checkout.stripe.com/g/pay/cs_live_PlansFixture';
  let role = 'owner';
  let plan = 'free';
  let redirect = 'https://evil.example/c/pay/cs_live_PlansFixture';
  const posts: unknown[] = [];
  const portal = 'https://billing.stripe.com/p/session/live_PlansFixture';
  let status: Record<string, unknown> | null = null;
  await page.route(url => url.pathname === '/app' && url.searchParams.get('org') === 'aegis', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' + styles.join('') +
      `<div id="fixture" data-slug="aegis" data-role="${role}" data-plan="${plan}"></div>`,
  }));
  await page.route('**/api/billing/sandbox/organization?*', () => { throw new Error('Live org must not call sandbox billing'); });
  await page.route('**/api/billing/live/organization?org=aegis', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: status ?? { enabled: true, configured: true, canManage: role === 'owner' } });
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { url: route.request().postDataJSON().action === 'portal' ? portal : redirect } });
  });
  await page.route(checkout, route => route.fulfill({ body: 'Live checkout fixture' }));
  await page.route(portal, route => route.fulfill({ body: 'Live portal fixture' }));
  const open = async () => {
    await page.goto('about:blank');
    await page.goto('/app?org=aegis#/plans');
    await page.addScriptTag({ content: outputFiles[0].text });
  };

  await open();
  const live = page.getByRole('region', { name: 'Live subscription' });
  await expect(live.getByText('Live billing', { exact: true })).toBeVisible();
  await expect(page.getByText('Stripe sandbox · Test only')).toHaveCount(0);
  await expect(page.getByRole('progressbar', { name: 'Project slots used' })).toHaveAttribute('aria-valuenow', '100');
  await expect(page.getByText('Over project limit')).toBeVisible();
  const card = (name: string) => live.getByRole('listitem', { name, exact: true });
  await expect(card('Free').getByText('Current plan')).toBeVisible();
  await expect(card('Free').getByRole('button')).toHaveCount(0);
  await expect(card('Agency').getByRole('button')).toHaveCount(0);
  await expect(card('Agency').getByText('Not available for checkout yet')).toBeVisible();
  await expect(card('Team').getByRole('button')).toHaveText('Subscribe to Team');

  // A checkout URL that is not Stripe-hosted is refused in the browser.
  await card('Starter').getByRole('button', { name: 'Subscribe to Starter' }).click();
  await expect(live.getByRole('alert')).toHaveText('Stripe checkout could not be verified.');
  await expect(page).toHaveURL(/org=aegis/);

  redirect = checkout;
  await card('Starter').getByRole('button', { name: 'Subscribe to Starter' }).click();
  await expect(page).toHaveURL(checkout);
  expect(posts).toEqual([{ plan: 'starter' }, { plan: 'starter' }]);

  role = 'member';
  await open();
  await expect(live.getByText('An organization owner can start checkout.')).toBeVisible();
  await expect(live.getByRole('button')).toHaveCount(0);

  // A plan set by hand (no Stripe subscription yet) can be upgraded with a new checkout.
  role = 'owner';
  plan = 'starter';
  await open();
  await expect(card('Starter').getByText('Current plan')).toBeVisible();
  await expect(card('Starter').getByRole('button')).toHaveCount(0);
  await expect(card('Free').getByRole('button')).toHaveCount(0);
  await card('Team').getByRole('button', { name: 'Upgrade to Team' }).click();
  await expect(page).toHaveURL(checkout);
  expect(posts.at(-1)).toEqual({ plan: 'team' });

  // A Starter subscriber upgrades on Stripe's confirmation page, even while new checkouts are off.
  status = { enabled: false, configured: true, canManage: true, canPortal: true, checkoutPending: false,
    subscription: { plan: 'starter', status: 'active', cancelAtPeriodEnd: false } };
  await open();
  await expect(live.getByRole('heading', { name: 'Your subscription' })).toBeVisible();
  await expect(live.getByText(/Starter plan · active/)).toBeVisible();
  await expect(live.getByRole('button', { name: 'Manage billing in Stripe' })).toBeVisible();
  await expect(card('Agency').getByRole('button')).toHaveCount(0);
  await card('Team').getByRole('button', { name: 'Upgrade to Team' }).click();
  await expect(page).toHaveURL(portal);
  expect(posts.at(-1)).toEqual({ action: 'portal', plan: 'team' });

  // With online checkout switched off and no subscription, an owner is told why instead of seeing nothing.
  status = { enabled: false, configured: false };
  plan = 'free';
  await open();
  await expect(live.getByText(/Online upgrades aren’t switched on for this organization yet/)).toBeVisible();
  await expect(live.getByRole('button')).toHaveCount(0);
  role = 'member';
  await open();
  await expect(live.getByText(/Online upgrades aren’t switched on/)).toHaveCount(0);
  expect(posts).toHaveLength(4);
});
