import { expect, test, type Page, type APIRequestContext } from '@playwright/test';
import { build } from './fixtureBuild';

const invitation = { id: '0f5e7a4c-1b2d-4c3e-8f9a-0b1c2d3e4f5a', email: 'teammate@example.test', status: 'pending', expiresAt: '2099-01-08T00:00:00Z' };
const secret = 'S'.repeat(43);

// Mounts the real Team page with a fixture membership (local Playwright has no approved Clerk session)
// and stubs the invitations API so each delivery outcome can be shown.
async function mountTeam(page: Page, request: APIRequestContext, { emailEnabled, emailed }: { emailEnabled: boolean; emailed: boolean }) {
  const { outputFiles } = await build({ entryPoints: ['tests/e2e/fixtures/organization-team-page.tsx'],
    bundle: true, minify: true, write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  });
  const stylesheet = (await (await request.get('/app')).text()).match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  const script = '<script>' + outputFiles[0]!.text.replaceAll('</script', '<\\/script') + '</script>';
  await page.route(url => url.pathname === '/app/organizations/team',
    route => route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<!doctype html>' + stylesheet.join('') + '<div id="fixture"></div>' + script }));
  let created = false;
  const posts: unknown[] = [];
  await page.route(url => url.pathname === '/api/onboarding/invitations', route => {
    if (route.request().method() === 'POST') {
      posts.push(route.request().postDataJSON());
      created = true;
      return route.fulfill({ status: 201, json: { invitation, secret, emailed } });
    }
    return route.fulfill({ json: { canManage: true, invitations: created ? [invitation] : [], nextOffset: null, emailEnabled } });
  });
  await page.goto('/app/organizations/team?org=brotsky');
  await page.getByRole('button', { name: 'Manage invitation links' }).click();
  return posts;
}

test('with Resend on, the Team page emails the invite and still offers the link', async ({ page, request }) => {
  const posts = await mountTeam(page, request, { emailEnabled: true, emailed: true });
  await expect(page.getByText('MentionMoth emails the invitation link.')).toBeVisible();
  await page.getByLabel('Teammate’s email').fill('Teammate@example.test');
  await page.getByRole('button', { name: 'Email member invite' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Invitation emailed to teammate@example.test' })).toBeVisible();
  await expect(page.getByLabel('New invitation link (shown once)')).toHaveValue(/\/sign-in\/organization-invite#S{43}$/);
  expect(posts).toEqual([{ organizationSlug: 'brotsky', email: 'Teammate@example.test' }]);
});

test('a failed send says so and falls back to the copyable link', async ({ page, request }) => {
  await mountTeam(page, request, { emailEnabled: true, emailed: false });
  await page.getByLabel('Teammate’s email').fill('teammate@example.test');
  await page.getByRole('button', { name: 'Email member invite' }).click();
  await expect(page.getByRole('alert')).toContainText('the email couldn’t be sent');
  await expect(page.getByLabel('New invitation link (shown once)')).toHaveValue(/#S{43}$/);
});

test('without Resend, the Team page keeps the copy-a-link flow and says no email is sent', async ({ page, request }) => {
  await mountTeam(page, request, { emailEnabled: false, emailed: false });
  await expect(page.getByText('MentionMoth won’t send email here.')).toBeVisible();
  await page.getByLabel('Teammate’s email').fill('teammate@example.test');
  await page.getByRole('button', { name: 'Create member invite' }).click();
  await expect(page.getByLabel('New invitation link (shown once)')).toHaveValue(/#S{43}$/);
  await expect(page.getByText(/Invitation emailed/)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
