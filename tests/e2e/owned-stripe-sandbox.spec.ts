import { build } from 'esbuild';
import { expect, test } from '@playwright/test';

test('Brotsky owners see a separate test checkout; members and other orgs never see purchase controls', async ({ page, request }) => {
  const { outputFiles } = await build({ entryPoints: ['tests/e2e/fixtures/owned-stripe-sandbox.tsx'],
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
  const testOnlyRedirect = 'https://checkout.stripe.com/c/pay/cs_test_BrotskyBrowserFixture';
  let calls = 0;
  let role = 'owner';
  let availability = 'disabled';
  let sandboxReads = 0;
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
      return route.fulfill({ json: { enabled: true, orgSlug: slug, canManage: role === 'owner',
        availablePlans: ['starter', 'team', 'agency'], canPortal: false, subscription: null } });
    }
    calls++;
    expect(slug).toBe('brotsky');
    expect(req.postDataJSON()).toEqual({ action: 'checkout', plan: 'agency' });
    return route.fulfill({ json: { url: testOnlyRedirect } });
  });
  await page.route(testOnlyRedirect, route => route.fulfill({ body: 'Test checkout fixture' }));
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
  await expect(section.getByText(/Sandbox subscriptions do not change your usage limits/)).toBeVisible();
  await expect(section.getByRole('button', { name: 'Test Starter checkout' })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Test Team checkout' })).toBeVisible();
  for (const name of ['Starter', 'Team', 'Agency']) {
    await expect(section.getByRole('listitem', { name, exact: true }).getByRole('button')).toHaveText(`Test ${name} checkout`);
  }
  await expect(section.getByRole('listitem', { name: 'Free', exact: true }).getByText('Current plan')).toBeVisible();
  await section.getByRole('listitem', { name: 'Agency', exact: true }).getByRole('button', { name: 'Test Agency checkout' }).click();
  await expect(page).toHaveURL(testOnlyRedirect);
  expect(calls).toBe(1);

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
  expect(calls).toBe(1);
});
