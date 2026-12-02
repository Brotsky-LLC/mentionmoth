import { build } from 'esbuild';
import { expect, test } from '@playwright/test';

test('Brotsky owners see a separate test checkout; members and other orgs never see purchase controls', async ({ page, request }) => {
  const { outputFiles } = await build({ entryPoints: ['packages/mm-billing/tests/e2e/fixtures/owned-stripe-sandbox.tsx'],
    bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
    plugins: [{
      name: 'legacy-clerk-unused-in-owned-fixture',
      setup(builder) {
        // A bare esbuild browser fixture cannot resolve Next's Clerk server subpaths.
        // Fail if the app-owned component accidentally renders the Clerk controls.
        builder.onResolve({ filter: /^@clerk\/nextjs$/ }, () => ({ path: 'clerk-fixture', namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: 'export function OrganizationSwitcher(){throw Error("Unexpected legacy Clerk UI")} export const useAuth=OrganizationSwitcher',
        }));
      },
    }],
  });
  const app = await (await request.get('/app')).text();
  const styles = app.match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  const fixture = '/app';
  const testOnlyRedirect = 'https://checkout.stripe.com/g/pay/cs_test_BrotskyBrowserFixture';
  let calls = 0;
  let role = 'owner';
  let availability = 'disabled';
  let sandboxReads = 0;
  let plan = 'free';
  await page.route('**/fixture/organization-usage', route => route.fulfill({
    json: { plan, used: 2, limit: plan === 'agency' ? null : plan === 'starter' ? 3 : 1 },
  }));
  const testPortal = 'https://billing.stripe.com/p/session/test_BrotskySwitchFixture';
  const posts: unknown[] = [];
  // No Clerk in local E2E. Mount the real Plans & usage screen at its application URL.
  await page.route(url => url.pathname === fixture && url.searchParams.has('org'), route => {
    const slug = new URL(route.request().url()).searchParams.get('org');
    if (slug !== 'brotsky' && slug !== 'aegis') throw new Error('Unexpected fixture slug');
    return route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' + styles.join('') + `<div id="fixture" data-slug="${slug}" data-role="${role}"></div>` });
  });
  await page.route('**/api/billing/sandbox/organization?*', route => {
    const req = route.request();
    const slug = new URL(req.url()).searchParams.get('org');
    if (req.method() === 'GET') {
      sandboxReads++;
      expect(slug).toBe('brotsky');
      if (availability === 'disabled') return route.fulfill({ json: { enabled: false } });
      if (availability === 'error') return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
      if (availability === 'subscribed') return route.fulfill({ json: { enabled: true, orgSlug: slug, canManage: true,
        availablePlans: ['starter', 'team', 'agency'], canPortal: true,
        subscription: { plan: 'starter', status: 'active', cancelAtPeriodEnd: false, testCredits: 400, testProjects: 3 } } });
      return route.fulfill({ json: { enabled: true, orgSlug: slug, canManage: role === 'owner',
        availablePlans: ['starter', 'team', 'agency'], canPortal: false, subscription: null } });
    }
    calls++;
    expect(slug).toBe('brotsky');
    posts.push(req.postDataJSON());
    return route.fulfill({ json: { url: req.postDataJSON().action === 'portal' ? testPortal : testOnlyRedirect } });
  });
  await page.route(testOnlyRedirect, route => route.fulfill({ body: 'Test checkout fixture' }));
  await page.route(testPortal, route => route.fulfill({ body: 'Test portal fixture' }));
  await page.goto(fixture + '?org=brotsky#/plans');
  await page.addScriptTag({ content: outputFiles[0].text });
  const section = page.getByRole('region', { name: 'Stripe sandbox' });
  await expect(page.getByText('2 of 1 project slots used. Archived projects count toward the limit.')).toBeVisible();
  await expect(section.getByRole('heading', { name: 'Test a plan upgrade' })).toBeVisible();
  await expect(section.getByRole('status')).toHaveText('Test upgrades are not available for this organization right now.');
  await expect(section.getByRole('button', { name: /checkout/ })).toHaveCount(0);
  availability = 'error';
  await section.getByRole('button', { name: 'Retry test availability' }).click();
  await expect(section.getByRole('alert')).toHaveText('Sandbox billing status is unavailable.');
  availability = 'enabled';
  await section.getByRole('button', { name: 'Retry test availability' }).click();
  await expect(section.getByText('Stripe sandbox · Test only')).toBeVisible();
  await expect(page.getByText(/Live upgrades aren’t available/)).toHaveCount(0);
  // The Brotsky test lane is the real upgrade flow with test cards: it changes the plan and limits.
  await expect(section.getByText(/test subscription sets this organization’s plan and project limits/)).toBeVisible();
  await expect(section.getByText(/do not change your usage limits/)).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Test Starter checkout' })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Test Team checkout' })).toBeVisible();
  for (const name of ['Starter', 'Team', 'Agency']) {
    await expect(section.getByRole('listitem', { name, exact: true }).getByRole('button')).toHaveText(`Test ${name} checkout`);
  }
  await expect(section.getByRole('listitem', { name: 'Free', exact: true }).getByText('Current plan')).toBeVisible();
  await section.getByRole('listitem', { name: 'Agency', exact: true }).getByRole('button', { name: 'Test Agency checkout' }).click();
  await expect(page).toHaveURL(testOnlyRedirect);
  expect(calls).toBe(1);
  expect(posts).toEqual([{ action: 'checkout', plan: 'agency' }]);

  // After a Starter test subscription, the org is on Starter and other cards switch the plan in Stripe.
  availability = 'subscribed';
  plan = 'starter';
  await page.goto(fixture + '?org=brotsky#/plans');
  await page.addScriptTag({ content: outputFiles[0].text });
  await expect(page.getByRole('heading', { name: 'Brotsky · Starter plan' })).toBeVisible();
  await expect(section.getByRole('status').first()).toContainText('Starter test subscription: active. Plan limit: 3 projects');
  const card = (name: string) => section.getByRole('listitem', { name, exact: true });
  await expect(card('Starter').getByText('Current plan')).toBeVisible();
  await expect(page.getByText('2 of 3 project slots used. Archived projects count toward the limit.')).toBeVisible();
  // The org can also have a manual plan higher than the active test subscription.
  plan = 'agency';
  await section.getByRole('button', { name: 'Refresh test status' }).click();
  await expect(page.getByRole('heading', { name: 'Brotsky · Agency plan' })).toBeVisible();
  await expect(page.getByText('2 projects · Unlimited projects. Archived projects count toward the limit.')).toBeVisible();
  plan = 'starter';
  await section.getByRole('button', { name: 'Refresh test status' }).click();
  await expect(page.getByRole('heading', { name: 'Brotsky · Starter plan' })).toBeVisible();
  await expect(card('Agency').getByRole('button')).toHaveText('Upgrade to Agency');
  await expect(card('Free').getByRole('button')).toHaveCount(0);
  await card('Team').getByRole('button', { name: 'Upgrade to Team' }).click();
  await expect(page).toHaveURL(testPortal);
  expect(posts.at(-1)).toEqual({ action: 'portal', plan: 'team' });
  expect(calls).toBe(2);
  availability = 'enabled';
  plan = 'free';

  role = 'member';
  await page.goto(fixture + '?org=brotsky#/plans');
  await page.addScriptTag({ content: outputFiles[0].text });
  await expect(section.getByText('Only an organization owner can manage test billing.')).toBeVisible();
  await expect(section.getByRole('button', { name: /checkout/ })).toHaveCount(0);

  const readsBeforeSwitch = sandboxReads;
  await page.route('**/api/billing/live/organization?org=aegis', route => route.fulfill({ json: { enabled: false } }));
  await page.goto(fixture + '?org=aegis#/plans');
  await page.addScriptTag({ content: outputFiles[0].text });
  await expect(page.getByRole('heading', { name: 'AEGIS · Free plan' })).toBeVisible();
  await expect(section).toHaveCount(0);
  expect(sandboxReads).toBe(readsBeforeSwitch);
  expect(calls).toBe(2);
});
