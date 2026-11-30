import { expect, test } from '@playwright/test';

test('the digest AI summary has readable text and accent in light, dark and print', async ({ page, request }) => {
  const response = await request.post('/api/projects', { data: { name: 'Theme Audit', target_domain: 'theme.test' } });
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  await page.route(`**/api/projects/${id}/reports/digest?*`, (route) => route.fulfill({ json: {
    latest: { id: 'run_theme', number: 6, created_at: '2026-11-30T10:00:00Z' },
    kpis: { visibility: 0.24, recommended_rate: 0.12 }, inaccuracies: [], gaps: [], broken_links: 0, open_actions: [],
    summary: 'Visibility is **24%** in this run.',
  } }));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`/app#/p/${id}/reports`);
  const heading = page.getByRole('heading', { name: 'AI summary of run #6' });
  await expect(heading).toBeVisible();
  const panel = page.getByTestId('digest-ai-summary');
  const contrast = () => panel.evaluate((card) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    function sample(color: string) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      const linear = (x: number) => x / 255 <= .04045 ? x / 255 / 12.92 : ((x / 255 + .055) / 1.055) ** 2.4;
      return { alpha: a, value: .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b) };
    }
    const bg = sample(getComputedStyle(card).backgroundColor);
    const fg = (selector: string) => sample(getComputedStyle(card.querySelector(selector)!).color).value;
    const ratio = (v: number) => (Math.max(bg.value, v) + .05) / (Math.min(bg.value, v) + .05);
    return { bg, title: ratio(fg('h2')), text: ratio(fg('.prose-answer p')), icon: ratio(fg('h2 svg')) };
  });
  const assertContrast = (colors: Awaited<ReturnType<typeof contrast>>) => {
    expect(colors.bg.alpha).toBe(255);
    expect(colors.title).toBeGreaterThanOrEqual(4.5);
    expect(colors.text).toBeGreaterThanOrEqual(4.5);
    expect(colors.icon).toBeGreaterThanOrEqual(3);
  };

  const light = await contrast();
  assertContrast(light);
  expect(light.bg.value).toBeGreaterThan(0.8);
  await page.getByRole('radio', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  const dark = await contrast();
  assertContrast(dark);
  expect(dark.bg.value).toBeLessThan(0.15);
  await expect(panel.locator('strong')).toHaveText('24%');
  await page.emulateMedia({ media: 'print' });
  const print = await contrast();
  assertContrast(print);
  expect(print.bg.value).toBeGreaterThan(0.8);
});
