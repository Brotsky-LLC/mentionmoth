import { expect, test } from '@playwright/test';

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
  await expect(page.getByRole('link', { name: 'All organizations' })).toHaveAttribute('href', '/app');
  expect(globalProjectRequests).toEqual([]);
  await page.getByRole('link', { name: 'Models', exact: true }).click();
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

test('selecting the domain in an organization project row opens that project', async ({ page, request }) => {
  const { execFileSync } = await import('node:child_process');
  const response = await request.post('/api/projects', { data: { name: 'Brotsky Designs fixture', target_domain: 'brotskydesigns.example' } });
  expect(response.ok()).toBe(true);
  const project = await response.json();

  // The local browser suite runs without Clerk. Render the real directory
  // with an approved membership fixture; leave the project destination live.
  const html = execFileSync('bun', ['tests/e2e/fixtures/render-organization-directory.tsx', JSON.stringify(project)], { encoding: 'utf8' });
  await page.route('**/app/organizations?org=brotsky-fixture', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/organizations?org=brotsky-fixture');

  const link = page.getByRole('link', { name: 'Brotsky Designs fixture brotskydesigns.example' });
  await expect(link).toHaveAttribute('href', `/app?org=brotsky-fixture#/p/${project.id}`);
  await link.getByText('brotskydesigns.example').click();
  await expect(page).toHaveURL(`/app?org=brotsky-fixture#/p/${project.id}`);
  await expect(page.getByRole('heading', { name: 'Brotsky Designs fixture', exact: true })).toBeVisible();
});
