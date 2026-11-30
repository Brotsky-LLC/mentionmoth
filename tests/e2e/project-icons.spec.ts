import { expect, test } from '@playwright/test';

test('shows the project website icon on its card and sidebar, with initials when there is no icon', async ({ page, request }) => {
  const create = async (name: string, target_domain: string) => {
    const res = await request.post('/api/projects', { data: { name, target_domain } });
    expect(res.ok()).toBeTruthy();
    return await res.json() as { id: string };
  };
  const branded = await create('Branded project', 'icon-fixture.dev');
  const fallback = await create('No icon project', 'no-icon-fixture.dev');
  const noWebsite = await create('No website project', '');

  await page.goto('/app#/');
  const card = (id: string) => page.locator(`a[href="#/p/${id}"]:not([data-project-link])`);
  const sidebar = (id: string) => page.locator(`a[data-project-link="${id}"]`);
  for (const surface of [card, sidebar]) {
    await surface(branded.id).scrollIntoViewIfNeeded();
    const logo = surface(branded.id).getByTestId('project-icon');
    const img = logo.locator('img');
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
    await expect(logo.getByTestId('project-icon-fallback')).toHaveCount(0);
    await surface(fallback.id).scrollIntoViewIfNeeded();
    await expect(surface(fallback.id).getByTestId('project-icon-fallback')).toHaveText('N');
    await expect(surface(fallback.id).getByTestId('project-icon').locator('img')).toHaveCount(0);
    await expect(surface(noWebsite.id).getByTestId('project-icon-fallback')).toHaveText('N');
  }

  const update = await request.put(`/api/projects/${branded.id}`, { data: { target_domain: 'no-icon-fixture.dev' } });
  expect(update.ok()).toBeTruthy();
  await page.reload();
  await expect(card(branded.id).getByTestId('project-icon-fallback')).toHaveText('B');
});
