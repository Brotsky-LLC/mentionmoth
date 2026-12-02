import { expect, test } from '@playwright/test';
import { build } from './fixtureBuild';

test('old Team links open the Team tab of the workspace settings, and the sidebar has no Team item', async ({ page, request }) => {
  const { outputFiles } = await build({ entryPoints: ['tests/e2e/fixtures/organization-team-settings.tsx'],
    bundle: true, minify: true, write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  });
  const stylesheet = (await (await request.get('/app')).text()).match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  const script = '<script>' + outputFiles[0]!.text.replaceAll('</script', '<\\/script') + '</script>';
  // Local Playwright has no approved Clerk session. The old Team route is the real one (it only
  // redirects); the app page it points to mounts the real sidebar and Settings with a fixture membership.
  await page.route(url => url.pathname === '/app' && url.searchParams.get('org') === 'brotsky',
    route => route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<!doctype html>' + stylesheet.join('') + '<div id="fixture"></div>' + script }));
  await page.route(url => url.pathname === '/api/onboarding/invitations', route => {
    expect(new URL(route.request().url()).searchParams.get('org')).toBe('brotsky');
    return route.fulfill({ json: { canManage: true, invitations: [], nextOffset: null } });
  });

  // Browsers follow the redirect without passing it through page.route, so follow the real Location by hand.
  const moved = await request.get('/app/organizations/team?org=brotsky', { maxRedirects: 0 });
  await page.goto(moved.headers().location!);
  await expect(page).toHaveURL(/\/app\?org=brotsky#\/settings\/team$/);
  await expect(page.getByRole('link', { name: 'Team', exact: true })).toHaveCount(0);
  const tabs = page.getByRole('tablist');
  await expect(tabs.getByRole('tab', { name: 'Team' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Team', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Manage invitation links' }).click();
  await expect(page.getByRole('button', { name: 'Create member invite' })).toBeVisible();

  await tabs.getByRole('tab', { name: 'General' }).click();
  await expect(page).toHaveURL(/\/app\?org=brotsky#\/settings$/);
  await expect(page.getByRole('heading', { name: 'OpenRouter API key (global)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage invitation links' })).toHaveCount(0);
  await tabs.getByRole('tab', { name: 'Team' }).click();
  await expect(page).toHaveURL(/#\/settings\/team$/);
  await expect(page.getByRole('heading', { name: 'Team', exact: true })).toBeVisible();
});

test('the old Team route redirects one organization and denies a missing or ambiguous one', async ({ request }) => {
  const moved = await request.get('/app/organizations/team?org=brotsky', { maxRedirects: 0 });
  expect([307, 308]).toContain(moved.status());
  expect(moved.headers().location).toMatch(/\/app\?org=brotsky#\/settings\/team$/);
  for (const query of ['', '?org=brotsky&org=other']) {
    const response = await request.get('/app/organizations/team' + query);
    expect(response.status()).toBe(404);
    expect(await response.text()).not.toContain('Manage invitation links');
  }
});
