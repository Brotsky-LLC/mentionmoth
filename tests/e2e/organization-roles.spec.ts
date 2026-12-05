import { expect, test, type Page, type APIRequestContext } from '@playwright/test';
import { build } from './fixtureBuild';

type Member = { id: string; role: 'owner' | 'admin' | 'member'; joinedAt: string; name: string | null; email: string | null; imageUrl: null; self?: true };

// The real Settings → Team tab on a fixture membership, with the members API stubbed.
async function mountTeam(page: Page, request: APIRequestContext, viewerRole: Member['role']) {
  const { outputFiles } = await build({ entryPoints: ['tests/e2e/fixtures/organization-team-settings.tsx'],
    bundle: true, minify: true, write: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' } });
  const stylesheet = (await (await request.get('/app')).text()).match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  const script = '<script>' + outputFiles[0]!.text.replaceAll('</script', '<\\/script') + '</script>';
  await page.route(url => url.pathname === '/app' && url.searchParams.get('org') === 'brotsky',
    route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html>' + stylesheet.join('') + '<div id="fixture"></div>' + script }));
  await page.route(url => url.pathname.startsWith('/api/onboarding/invitations'),
    route => route.fulfill({ json: { canManage: viewerRole !== 'member', invitations: [], nextOffset: null, emailEnabled: false } }));
  const members: Member[] = [
    { id: 'user_owner', role: viewerRole === 'owner' ? 'owner' : 'admin', joinedAt: '2026-11-01T00:00:00Z', name: 'Brandon Brotsky', email: 'brandon@example.test', imageUrl: null, self: true },
    { id: 'user_ada', role: 'admin', joinedAt: '2026-11-02T00:00:00Z', name: 'Ada Admin', email: 'ada@example.test', imageUrl: null },
    { id: 'user_max', role: 'member', joinedAt: '2026-11-03T00:00:00Z', name: 'Max Member', email: 'max@example.test', imageUrl: null },
  ];
  const writes: { method: string; path: string; body: unknown }[] = [];
  await page.route(url => url.pathname.startsWith('/api/onboarding/members'), route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (req.method() === 'GET') return route.fulfill({ json: { total: members.length, viewerRole, members } });
    const body = req.postDataJSON();
    writes.push({ method: req.method(), path, body });
    if (path.endsWith('/owner')) return route.fulfill({ json: { owner: body.userId, yourRole: 'admin' } });
    return route.fulfill({ json: { id: body.userId, role: body.role } });
  });
  await page.goto('/app?org=brotsky#/settings/team');
  return writes;
}

test('owners change roles and transfer ownership from Settings → Team', async ({ page, request }) => {
  const writes = await mountTeam(page, request, 'owner');
  const list = page.getByRole('list', { name: 'Organization members' });
  await expect(page.getByRole('definition').filter({ hasText: 'Doesn’t see billing' })).toBeVisible();
  await expect(list.getByRole('combobox', { name: 'Role for Brandon Brotsky' })).toHaveCount(0);

  await list.getByRole('combobox', { name: 'Role for Max Member' }).click();
  await page.getByRole('option', { name: 'Admin' }).click();
  await expect(list.getByRole('combobox', { name: 'Role for Max Member' })).toHaveText('Admin');
  expect(writes[0]).toEqual({ method: 'PATCH', path: '/api/onboarding/members', body: { org: 'brotsky', userId: 'user_max', role: 'admin' } });

  await list.getByRole('button', { name: 'Make Ada Admin the owner' }).click();
  const dialog = page.getByRole('dialog', { name: 'Transfer ownership to Ada Admin?' });
  await expect(dialog.getByText(/You become an admin/)).toBeVisible();
  const confirm = dialog.getByRole('button', { name: 'Transfer ownership' });
  await expect(confirm).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('transfer-dialog.png') });
  await dialog.getByText('I understand and want to transfer ownership').click();
  await confirm.click();
  await expect(dialog).toBeHidden();
  expect(writes[1]).toEqual({ method: 'POST', path: '/api/onboarding/members/owner', body: { org: 'brotsky', userId: 'user_ada' } });
});

test('admins and members see roles but cannot change them', async ({ page, request }) => {
  await mountTeam(page, request, 'admin');
  const list = page.getByRole('list', { name: 'Organization members' });
  await expect(list.getByText('Max Member')).toBeVisible();
  await expect(list.getByRole('combobox')).toHaveCount(0);
  await expect(list.getByRole('button', { name: /Make .* the owner/ })).toHaveCount(0);
  await expect(page.getByText('Only an owner can change roles or transfer ownership.')).toBeVisible();
});
