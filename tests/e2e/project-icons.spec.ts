import { expect, test, type APIRequestContext } from '@playwright/test';

async function create(request: APIRequestContext, name: string, target_domain: string) {
  const res = await request.post('/api/projects', { data: { name, target_domain } });
  expect(res.ok()).toBeTruthy();
  return await res.json() as { id: string };
}

test('shows the project website icon on its card and sidebar, with initials when there is no icon', async ({ page, request }) => {
  const branded = await create(request, 'Branded project', 'icon-fixture.dev');
  const fallback = await create(request, 'No icon project', 'no-icon-fixture.dev');
  const noWebsite = await create(request, 'No website project', '');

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

test('shows the same website icon and fallback beside the project title', async ({ page, request }) => {
  const branded = await create(request, 'Branded header', 'icon-fixture.dev');
  const missing = await create(request, 'Missing header', 'no-icon-fixture.dev');
  const noWebsite = await create(request, 'Unlinked header', '');

  // Use the same card navigation a user takes, including at a narrow phone width.
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/app#/');
  const card = page.locator(`a[href="#/p/${branded.id}"]:not([data-project-link])`);
  const cardImage = card.getByTestId('project-icon').locator('img');
  const src = await cardImage.getAttribute('src');
  expect(src).toBeTruthy();
  await card.click();
  const title = page.getByRole('heading', { name: 'Branded header', level: 1, exact: true });
  const headerIcon = title.locator('..').getByTestId('project-icon');
  const img = headerIcon.locator('img');
  await expect(img).toHaveAttribute('src', src!);
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  await expect(headerIcon.getByTestId('project-icon-fallback')).toHaveCount(0);
  const [iconBox, titleBox] = await Promise.all([headerIcon.boundingBox(), title.boundingBox()]);
  expect(iconBox!.x + iconBox!.width).toBeLessThan(titleBox!.x);
  expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(320);

  for (const [project, name, initial] of [[missing, 'Missing header', 'M'], [noWebsite, 'Unlinked header', 'U']] as const) {
    await page.goto(`/app#/p/${project.id}`);
    const heading = page.getByRole('heading', { name, level: 1, exact: true });
    const logo = heading.locator('..').getByTestId('project-icon');
    await expect(logo.getByTestId('project-icon-fallback')).toHaveText(initial);
    await expect(logo.locator('img')).toHaveCount(0);
  }
});
