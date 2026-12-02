import { expect, test } from '@playwright/test';
import { build } from './fixtureBuild';

test('the Team sidebar link opens a dedicated org-scoped page and keeps its invitations scoped', async ({ page, request }) => {
  const { outputFiles } = await build({ entryPoints: ['tests/e2e/fixtures/organization-team-page.tsx'],
    bundle: true, minify: true, write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  });
  const stylesheet = (await (await request.get('/app')).text()).match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  const script = '<script>' + outputFiles[0]!.text.replaceAll('</script', '<\\/script') + '</script>';
  // Local Playwright has no approved Clerk session. Mount the real sidebar and page
  // with a fixture membership; the unverified real route is checked separately.
  await page.route(url => /^\/app\/organizations(?:\/team)?$/.test(url.pathname),
    route => route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<!doctype html>' + stylesheet.join('') + '<div id="fixture"></div>' + script }));
  await page.route(url => url.pathname === '/api/onboarding/invitations', route => {
    expect(new URL(route.request().url()).searchParams.get('org')).toBe('brotsky');
    return route.fulfill({ json: { canManage: true, invitations: [], nextOffset: null } });
  });

  await page.goto('/app/organizations?org=brotsky');
  await expect(page.getByRole('heading', { name: 'Projects overview' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage invitation links' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Team', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/organizations\/team\?org=brotsky$/);
  await expect(page.getByRole('heading', { name: 'Team', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Team', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Projects overview' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Manage invitation links' }).click();
  await expect(page.getByRole('button', { name: 'Create member invite' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Organization overview' }).click();
  await expect(page).toHaveURL(/\/app\/organizations\?org=brotsky$/);
});

test('the real Team route denies a missing, ambiguous, or unverified organization', async ({ request }) => {
  for (const query of ['', '?org=brotsky', '?org=brotsky&org=other']) {
    const response = await request.get('/app/organizations/team' + query);
    expect(response.status()).toBe(404);
    expect(await response.text()).not.toContain('Manage invitation links');
  }
});
