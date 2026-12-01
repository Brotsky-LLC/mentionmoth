import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { build } from 'esbuild';

let script: string;
test.beforeAll(async () => {
  const result = await build({ entryPoints: ['tests/e2e/fixtures/organization-switcher.tsx'], bundle: true, write: false,
    define: { 'process.env.NODE_ENV': '"production"' }, minify: true });
  script = result.outputFiles[0]!.text;
});

async function openFixture(page: Page, request: APIRequestContext) {
  // The local suite does not sign into Clerk. Mount the actual sidebar with fake
  // memberships and the app stylesheet; the destination URLs remain real.
  const app = await (await request.get('/app')).text();
  const styles = app.match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  expect(styles.length).toBeGreaterThan(0);
  await page.route('**/org-switcher-fixture', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' + styles.join('') + '<div id="root"></div>' }));
  await page.goto('/org-switcher-fixture');
  await page.addScriptTag({ content: script });
}

test('the org switcher searches memberships, marks the active org, and works in the collapsed sidebar', async ({ page, request }) => {
  await openFixture(page, request);
  const trigger = page.getByRole('button', { name: 'Switch organization: Brotsky, LLC' });
  await expect(trigger).toContainText('owner');
  await trigger.focus();
  await trigger.press('Enter');
  const popup = page.getByRole('dialog', { name: 'Switch organization' });
  const search = popup.getByRole('searchbox', { name: 'Search organizations' });
  await expect(search).toBeFocused();
  await expect(popup.getByRole('link', { name: /Brotsky/ })).toHaveAttribute('aria-current', 'page');
  await search.fill('  sEcOnD-TEAM  ');
  await expect(popup.getByRole('link', { name: /Another team/ })).toBeVisible();
  await expect(popup.getByRole('link', { name: /Brotsky/ })).toHaveCount(0);
  await search.fill('no matching team');
  await expect(popup.getByText('No organizations match your search.')).toBeVisible();
  await expect(popup.getByRole('link', { name: 'View all organizations' })).toHaveAttribute('href', '/app');
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
  await expect(trigger.getByText('Brotsky, LLC')).toBeHidden();
  await trigger.click();
  await expect(search).toHaveValue('');
  await expect(popup.getByRole('link', { name: /PRLane/ })).toHaveAttribute('href', '/app/organizations?org=prlane');
  await page.route('**/app/organizations?org=prlane', route => route.fulfill({ body: 'PRLane directory navigation' }));
  await popup.getByRole('link', { name: /PRLane/ }).click();
  await expect(page).toHaveURL('/app/organizations?org=prlane');
});

test('the mobile organization picker fits inside the sidebar and Escape only dismisses the picker first', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await openFixture(page, request);
  await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
  const sidebar = page.getByRole('dialog', { name: 'Sidebar' });
  const trigger = sidebar.getByRole('button', { name: 'Switch organization: Brotsky, LLC' });
  await trigger.click();
  const popup = sidebar.getByRole('dialog', { name: 'Switch organization' });
  const search = popup.getByRole('searchbox');
  await search.fill('guard');
  await expect(popup.getByRole('link', { name: /MyGuardForce/ })).toBeVisible();
  const bounds = (await popup.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(375);
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
  await expect(sidebar).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sidebar).toBeHidden();
});
