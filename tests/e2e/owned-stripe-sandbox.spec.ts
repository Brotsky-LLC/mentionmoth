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
  const fixture = '/owned-stripe-test-fixture';
  const testOnlyRedirect = 'https://checkout.stripe.com/c/pay/cs_test_BrotskyBrowserFixture';
  let calls = 0;
  let role = 'owner';
  await page.route('**/owned-stripe-test-fixture?*', route => {
    const slug = new URL(route.request().url()).searchParams.get('org');
    if (slug !== 'brotsky' && slug !== 'aegis') throw new Error('Unexpected fixture slug');
    return route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' + styles.join('') + `<div id="fixture" data-slug="${slug}"></div>` });
  });
  await page.route('**/api/billing/sandbox/organization?*', route => {
    const req = route.request();
    const slug = new URL(req.url()).searchParams.get('org');
    if (req.method() === 'GET') return route.fulfill({ json: slug === 'brotsky' ? { enabled: true,
      orgSlug: slug, canManage: role === 'owner', availablePlans: ['starter', 'team', 'agency'], canPortal: false, subscription: null } : { enabled: false } });
    calls++;
    expect(slug).toBe('brotsky');
    expect(req.postDataJSON()).toEqual({ action: 'checkout', plan: 'agency' });
    return route.fulfill({ json: { url: testOnlyRedirect } });
  });
  await page.route(testOnlyRedirect, route => route.fulfill({ body: 'Test checkout fixture' }));
  await page.goto(fixture + '?org=brotsky');
  await page.addScriptTag({ content: outputFiles[0].text });
  const section = page.getByRole('region', { name: 'Stripe sandbox' });
  await expect(section.getByRole('heading', { name: 'Stripe sandbox · TEST ONLY' })).toBeVisible();
  await expect(section.getByText(/Sandbox subscriptions do not change your usage limits/)).toBeVisible();
  await expect(section.getByRole('button', { name: 'Test Starter checkout' })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Test Team checkout' })).toBeVisible();
  await section.getByRole('button', { name: 'Test Agency checkout' }).click();
  await expect(page).toHaveURL(testOnlyRedirect);
  expect(calls).toBe(1);

  role = 'member';
  await page.goto(fixture + '?org=brotsky');
  await page.addScriptTag({ content: outputFiles[0].text });
  await expect(section.getByText('Only an organization owner can manage test billing.')).toBeVisible();
  await expect(section.getByRole('button', { name: /checkout/ })).toHaveCount(0);

  const status = page.waitForResponse(r => r.url().includes('/api/billing/sandbox/organization?org=aegis'));
  await page.goto(fixture + '?org=aegis');
  await page.addScriptTag({ content: outputFiles[0].text });
  await status;
  await expect(section).toHaveCount(0);
  expect(calls).toBe(1);
});
