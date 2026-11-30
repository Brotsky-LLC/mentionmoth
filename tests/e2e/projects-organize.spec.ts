import { expect, test } from '@playwright/test';

// Sidebar order (drag or Alt+arrows), archiving and the Danger zone.
const sidebarNames = async (page: any) => (await page.getByTestId('sidebar-project').allInnerTexts()).map((t: string) => t.split('\n')[0].trim());

test('reorder projects in the sidebar by dragging or with Alt+arrow keys', async ({ page, request }) => {
  const stamp = Date.now();
  const mk = async (n: string) => (await (await request.post('/api/projects', { data: { name: `${n} ${stamp}`, target_domain: `${n.toLowerCase()}${stamp}.test` } })).json()).id;
  const ids = [await mk('Alpha'), await mk('Bravo'), await mk('Charlie')];
  const all = (await (await request.get('/api/projects')).json()).filter((p: any) => !p.archived_at).map((p: any) => p.id);
  await request.put('/api/projects/order', { data: { ids: [...ids, ...all.filter((id: number) => !ids.includes(id))] } });

  await page.goto('/app');
  const ours = async () => (await sidebarNames(page)).filter((n: string) => n.endsWith(String(stamp))).map((n: string) => n.split(' ')[0]);
  await expect.poll(ours).toEqual(['Alpha', 'Bravo', 'Charlie']);

  // drag Charlie onto Alpha
  await page.getByTestId('sidebar-project').filter({ hasText: `Charlie ${stamp}` }).dragTo(page.getByTestId('sidebar-project').filter({ hasText: `Alpha ${stamp}` }));
  await expect.poll(ours).toEqual(['Charlie', 'Alpha', 'Bravo']);

  // keyboard: Alt+Down moves the focused project down one
  await page.getByTestId('sidebar-project').filter({ hasText: `Charlie ${stamp}` }).getByRole('link').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect.poll(ours).toEqual(['Alpha', 'Charlie', 'Bravo']);

  // the order is saved
  await page.reload();
  await expect.poll(ours).toEqual(['Alpha', 'Charlie', 'Bravo']);
});

test('archive and restore a project from the Danger zone; delete needs the name typed', async ({ page, request }) => {
  const name = `Archive Me ${Date.now()}`;
  const p = await (await request.post('/api/projects', { data: { name, target_domain: 'archive.test' } })).json();

  await page.goto(`/app#/p/${p.id}/settings`);
  const zone = page.getByTestId('danger-zone');
  await expect(zone.getByText('Danger zone')).toBeVisible();
  await zone.getByRole('button', { name: 'Archive project' }).click();
  await expect(page.getByText(`Archived ${name}`)).toBeVisible();
  await expect(page.getByTestId('sidebar-project').filter({ hasText: name })).toHaveCount(0);
  await expect(page.getByTestId('archived-notice')).toBeVisible();

  // Home lists it under Archived
  await page.goto('/app#/');
  await expect(page.getByRole('region', { name: 'Archived' }).getByText(name)).toBeVisible();

  // restore from the project page
  await page.goto(`/app#/p/${p.id}`);
  await page.getByTestId('archived-notice').getByRole('button', { name: 'Restore project' }).click();
  await expect(page.getByTestId('archived-notice')).toHaveCount(0);
  await expect(page.getByTestId('sidebar-project').filter({ hasText: name })).toHaveCount(1);

  // delete: the button stays disabled until the name is typed
  await page.goto(`/app#/p/${p.id}/settings`);
  await page.getByTestId('danger-zone').getByRole('button', { name: 'Delete project' }).click();
  const dialog = page.getByRole('dialog', { name: `Delete ${name}?` });
  const confirm = dialog.getByRole('button', { name: 'Delete for good' });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Project name to confirm').fill(name);
  await confirm.click();
  await expect(page).toHaveURL(/#\/$/);
  expect((await (await request.get('/api/projects')).json()).some((x: any) => x.id === p.id)).toBe(false);
});
