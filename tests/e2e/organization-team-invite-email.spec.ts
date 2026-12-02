import { expect, test, type Page, type APIRequestContext } from '@playwright/test';
import { build } from './fixtureBuild';

const invitation = { id: '0f5e7a4c-1b2d-4c3e-8f9a-0b1c2d3e4f5a', email: 'teammate@example.test', status: 'pending', expiresAt: '2099-01-08T00:00:00Z' };
const secret = 'S'.repeat(43);

// Mounts the real Settings → Team tab with a fixture membership (local Playwright has no approved Clerk session)
// and stubs the invitations API so each delivery outcome can be shown.
async function mountTeam(page: Page, request: APIRequestContext, { emailEnabled, emailed, pending = false, resendError }: { emailEnabled: boolean; emailed: boolean; pending?: boolean; resendError?: string }) {
  const { outputFiles } = await build({ entryPoints: ['tests/e2e/fixtures/organization-team-settings.tsx'],
    bundle: true, minify: true, write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  });
  const stylesheet = (await (await request.get('/app')).text()).match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  const script = '<script>' + outputFiles[0]!.text.replaceAll('</script', '<\\/script') + '</script>';
  await page.route(url => url.pathname === '/app' && url.searchParams.get('org') === 'brotsky',
    route => route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<!doctype html>' + stylesheet.join('') + '<div id="fixture"></div>' + script }));
  let created = pending;
  const posts: unknown[] = [];
  await page.route(url => url.pathname.startsWith('/api/onboarding/invitations'), route => {
    if (route.request().method() === 'POST') {
      posts.push({ path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
      if (resendError && new URL(route.request().url()).pathname.endsWith('/resend')) return route.fulfill({ status: 429, json: { error: resendError } });
      created = true;
      return route.fulfill({ status: 201, json: { invitation, secret: posts.length > 1 || pending ? 'R'.repeat(43) : secret, emailed } });
    }
    return route.fulfill({ json: { canManage: true, invitations: created ? [invitation] : [], nextOffset: null, emailEnabled } });
  });
  await page.goto('/app?org=brotsky#/settings/team');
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
  expect(posts).toEqual([{ path: '/api/onboarding/invitations', body: { organizationSlug: 'brotsky', email: 'Teammate@example.test' } }]);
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

test('Resend on a pending invite emails a fresh link', async ({ page, request }) => {
  const posts = await mountTeam(page, request, { emailEnabled: true, emailed: true, pending: true });
  await page.getByRole('button', { name: 'Resend invitation to teammate@example.test' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Invitation emailed to teammate@example.test' })).toBeVisible();
  await expect(page.getByLabel('New invitation link (shown once)')).toHaveValue(/#R{43}$/);
  await expect(page.getByText('Resending issues a new link and the old one stops working.')).toBeVisible();
  expect(posts).toEqual([{ path: '/api/onboarding/invitations/resend', body: { organizationSlug: 'brotsky', invitationId: invitation.id } }]);
});

test('a rate-limited resend shows why and no link', async ({ page, request }) => {
  await mountTeam(page, request, { emailEnabled: true, emailed: true, pending: true,
    resendError: 'This invitation was sent less than 10 minutes ago. Try again shortly.' });
  await page.getByRole('button', { name: 'Resend invitation to teammate@example.test' }).click();
  await expect(page.getByRole('alert')).toContainText('less than 10 minutes ago');
  await expect(page.getByLabel('New invitation link (shown once)')).toHaveCount(0);
});

test('the real resend route refuses cross-origin requests', async ({ request }) => {
  const foreign = await request.post('/api/onboarding/invitations/resend', {
    headers: { origin: 'https://not-this-app.example' }, data: { organizationSlug: 'brotsky', invitationId: invitation.id },
  });
  expect(foreign.status()).toBe(403);
  expect(foreign.headers()['cache-control']).toBe('no-store');
});
