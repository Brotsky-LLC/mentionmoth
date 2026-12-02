import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { build } from './fixtureBuild';

let script: string;
test.beforeAll(async () => {
  const result = await build({ entryPoints: ['tests/e2e/fixtures/organization-switcher.tsx'], bundle: true, write: false,
    define: { 'process.env.NODE_ENV': '"production"' }, minify: true });
  script = result.outputFiles[0]!.text;
});

async function openFixture(page: Page, request: APIRequestContext, query = '') {
  // The local suite does not sign into Clerk. Mount the actual sidebar with fake
  // memberships and the app stylesheet; the destination URLs remain real.
  const app = await (await request.get('/app')).text();
  const styles = app.match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  expect(styles.length).toBeGreaterThan(0);
  const body = '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' + styles.join('') + '<div id="root"></div>';
  const fixture = { contentType: 'text/html; charset=utf-8', body };
  await page.route(url => url.pathname === '/org-switcher-fixture', route => route.fulfill(fixture));
  await page.route(url => url.pathname === '/app/organizations' && url.searchParams.get('org') === 'myguardforce', route => route.fulfill(fixture));
  await page.goto('/org-switcher-fixture' + query);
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

test('switching orgs resets the project filter and scopes navigation and project creation to the selected org', async ({ page, request }) => {
  await page.route('**/api/project-organizations', route => route.fulfill({ json: [
    { id: 'brotsky-fixture', name: 'Brotsky, LLC', slug: 'brotsky' },
    { id: 'guard-fixture', name: 'MyGuardForce', slug: 'myguardforce' },
  ] }));
  await openFixture(page, request, '?project=prj_Brotsky');
  const brotsky = page.getByRole('region', { name: 'Brotsky, LLC projects' });
  const selected = brotsky.getByRole('link', { name: 'Brotsky Designs' });
  await expect(selected).toHaveAttribute('aria-current', 'page');
  await expect(selected).toHaveAttribute('href', '/app?org=brotsky#/p/prj_Brotsky');
  await expect(brotsky.getByRole('link', { name: 'Archived fixture' })).toHaveCount(0);
  await brotsky.getByRole('searchbox').fill('brotskydesigns.com');
  await expect(selected).toBeVisible();
  await expect(brotsky.getByRole('link', { name: 'Fixture 0' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Switch organization: Brotsky, LLC' }).click();
  await page.getByRole('dialog', { name: 'Switch organization' }).getByRole('link', { name: /MyGuardForce/ }).click();
  await expect(page).toHaveURL('/app/organizations?org=myguardforce');
  await page.addScriptTag({ content: script });
  const guard = page.getByRole('region', { name: 'MyGuardForce projects' });
  await expect(guard.getByRole('link', { name: 'Organization overview' })).toHaveAttribute('aria-current', 'page');
  await expect(guard.getByRole('link', { name: 'Guard training' })).toHaveAttribute('href', '/app?org=myguardforce#/p/prj_Guard');
  await expect(guard.getByRole('searchbox')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Brotsky Designs' })).toHaveCount(0);
  await guard.getByRole('button', { name: 'New project in MyGuardForce' }).click();

  const draft = page.getByRole('dialog', { name: 'New project' });
  await expect(draft.getByText(/This project will be created in MyGuardForce/)).toBeVisible();
  await expect(draft.getByRole('combobox', { name: 'Project organization' })).toHaveCount(0);
  await draft.getByRole('textbox', { name: 'Name' }).fill('New Guard project');
  await page.route('**/api/projects', route => {
    expect(route.request().postDataJSON()).toMatchObject({ organizationId: 'guard-fixture', name: 'New Guard project' });
    return route.fulfill({ json: { id: 'prj_NewGuard' } });
  });
  await draft.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL('/app?org=myguardforce#/p/prj_NewGuard/questions');
});
