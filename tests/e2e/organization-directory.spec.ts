import { expect, test } from '@playwright/test';
import { build } from './fixtureBuild';

test('organization inventory requires a verified account and guesses do not expose project names', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/organizations');
  await expect(page.getByRole('heading', { name: 'Your organizations' })).toBeVisible();
  await expect(page.getByText(/Sign in with an approved MentionMoth account/)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Switch organization' })).toHaveCount(0);
  const guessed = await request.get('/app/organizations?org=brotsky-llc');
  expect(guessed.status()).toBe(404);
  expect(await guessed.text()).not.toContain('Brotsky, LLC');
});

test('Organizations shares the desktop sidebar, and sidebar links leave the directory correctly', async ({ page }) => {
  const globalProjectRequests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/projects') globalProjectRequests.push(request.url());
  });
  await page.goto('/app/organizations');
  await expect(page.getByRole('link', { name: 'Back to app', exact: true })).toHaveAttribute('href', '/app');
  await expect(page.getByText('Back to early-access app')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Organizations', exact: true })).toHaveAttribute('href', '/app/organizations');
  // With no memberships the sidebar's Organizations link is the only way home, so the duplicate is gone.
  await expect(page.getByRole('link', { name: 'All organizations' })).toHaveCount(0);
  expect(globalProjectRequests).toEqual([]);
  // Models is a tab in Settings now, not a sidebar link.
  await expect(page.getByRole('list', { name: 'Workspace' }).getByRole('link', { name: 'Models', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Models' }).click();
  await expect(page).toHaveURL(/\/app#\/models$/);
});

test('the standard mobile sidebar opens and closes on Organizations', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/organizations');
  await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
  await expect(page.getByRole('link', { name: 'Organizations', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Organizations', exact: true })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Back to app', exact: true })).toBeVisible();
});

test('organization projects show responsive cards, website icons and fallbacks, and open in their org', async ({ page, request }) => {
  const ids = await Promise.all([
    ['Brotsky Designs fixture', 'icon-fixture.dev'],
    ['Missing icon fixture', 'no-icon-fixture.dev'],
    ['Archived fixture', ''],
  ].map(async ([name, target_domain]) => {
    const response = await request.post('/api/projects', { data: { name, target_domain } });
    expect(response.ok()).toBe(true);
    return response.json();
  }));
  const [branded, missing, archived] = ids;
  const projects = [branded, missing, { ...archived, archived_at: '2026-12-01' }];

  // Clerk is absent in the local suite. Mount the real directory in the browser with
  // an approved membership fixture; leave the icon endpoint and destination live.
  const { outputFiles } = await build({ entryPoints: ['tests/e2e/fixtures/organization-project-cards.tsx'],
    bundle: true, minify: true, write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' } });
  const app = await (await request.get('/app')).text();
  const styles = app.match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  expect(styles.length).toBeGreaterThan(0);
  const data = JSON.stringify(projects).replaceAll('&', '&amp;').replaceAll("'", '&#39;').replaceAll('<', '&lt;');
  await page.route('**/app/organizations?org=brotsky-fixture', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' +
      styles.join('') + `<div id="fixture" data-projects='${data}'></div>` }));

  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto('/app/organizations?org=brotsky-fixture');
  await page.addScriptTag({ content: outputFiles[0]!.text });
  const cards = page.getByRole('list', { name: 'Organization projects' });
  const link = cards.getByRole('link', { name: 'Brotsky Designs fixture icon-fixture.dev' });
  const missingCard = cards.getByRole('link', { name: /^Missing icon fixture/ });
  const archivedList = page.getByRole('list', { name: 'Archived projects' });
  const archivedCard = archivedList.getByRole('link', { name: /Archived fixture/ });
  const icon = link.getByTestId('project-icon');
  await expect(icon.locator('img')).toBeVisible();
  await expect(icon.getByTestId('project-icon-fallback')).toHaveCount(0);
  await expect(missingCard.getByTestId('project-icon-fallback')).toHaveText('M');
  await expect(missingCard.getByTestId('project-icon').locator('img')).toHaveCount(0);
  await expect(archivedCard).toBeHidden();
  await page.getByText('Archived (1)').click();
  await expect(archivedCard).toHaveAttribute('href', `/app?org=brotsky-fixture#/p/${archived.id}`);
  await expect(cards.getByRole('link', { name: /Archived fixture/ })).toHaveCount(0);
  // Live stats from /api/home: a fresh project says what it needs next.
  await expect(cards.getByRole('link', { name: 'Add buyer questions for Brotsky Designs fixture' }))
    .toHaveAttribute('href', `/app?org=brotsky-fixture#/p/${branded.id}/questions`);
  const desktop = await Promise.all([link.boundingBox(), missingCard.boundingBox()]);
  expect(desktop[0]!.x).toBeLessThan(desktop[1]!.x);

  await page.setViewportSize({ width: 320, height: 700 });
  const mobile = await Promise.all([link.boundingBox(), missingCard.boundingBox()]);
  expect(mobile[0]!.x).toBe(mobile[1]!.x);
  expect(mobile[0]!.y).toBeLessThan(mobile[1]!.y);
  expect(mobile[0]!.x + mobile[0]!.width).toBeLessThanOrEqual(320);
  await expect(link).toHaveAttribute('href', `/app?org=brotsky-fixture#/p/${branded.id}`);
  const destination = page.waitForResponse(response => {
    const url = new URL(response.url());
    return response.request().isNavigationRequest() && url.pathname === '/app' && url.searchParams.get('org') === 'brotsky-fixture';
  });
  await link.getByText('icon-fixture.dev').click();
  await expect(page).toHaveURL(`/app?org=brotsky-fixture#/p/${branded.id}`);
  expect((await destination).ok()).toBe(true);
});
