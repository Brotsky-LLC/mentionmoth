import { expect, test } from '@playwright/test';

test('app offers a manual refresh only when the deployment changes', async ({ page, request }) => {
  const endpoint = await request.get('/api/version');
  expect(endpoint.ok()).toBeTruthy();
  expect(endpoint.headers()['cache-control']).toBe('no-store');
  const { version: loaded } = await endpoint.json();
  expect(loaded).toBe('a'.repeat(40));
  let version = loaded;
  let checks = 0;
  await page.route('**/api/version', (route) => {
    checks++;
    return route.fulfill({ json: { version } });
  });
  await page.setViewportSize({ width: 375, height: 750 });
  await page.goto('/app#/settings');
  const notice = page.getByTestId('deploy-update-notice');
  await expect.poll(() => checks).toBeGreaterThan(0);
  await expect(notice).toHaveCount(0);

  const checkOnFocus = async () => {
    const before = checks;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => checks).toBeGreaterThan(before);
  };

  let navigations = 0;
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
  version = 'b'.repeat(40);
  await checkOnFocus();
  await expect(notice.getByText('A new version of MentionMoth is available')).toBeVisible();
  expect(navigations).toBe(0);
  await notice.getByRole('button', { name: 'Dismiss update notice' }).click();
  await checkOnFocus();
  await expect(notice).toHaveCount(0);

  version = 'c'.repeat(40);
  await checkOnFocus();
  await expect(notice).toBeVisible();
  version = loaded;
  await Promise.all([page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
    notice.getByRole('button', { name: 'Refresh', exact: true }).click()]);
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(notice).toHaveCount(0);
});

test('the admin page also offers the refresh without navigating', async ({ page }) => {
  await page.route('**/api/version', (route) => route.fulfill({ json: { version: 'b'.repeat(40) } }));
  await page.goto('/admin#organizations');
  await expect(page.getByTestId('deploy-update-notice')).toBeVisible();
  await expect(page).toHaveURL(/\/admin#organizations$/);
});
