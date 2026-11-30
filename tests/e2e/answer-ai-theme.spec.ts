import { expect, test, type Locator } from '@playwright/test';

async function colors(button: Locator) {
  return button.evaluate((element) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    const sample = (css: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    };
    const over = (fg: number[], bg: number[]) => {
      const alpha = (fg[3] ?? 255) / 255;
      return [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha));
    };
    const surface = (node: Element | null): number[] => node
      ? over(sample(getComputedStyle(node).backgroundColor), surface(node.parentElement))
      : [255, 255, 255];
    const luminance = (rgb: number[]) => {
      const v = rgb.map((value) => (value /= 255) <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    };
    const ratio = (a: number[], b: number[]) => {
      const [x, y] = [luminance(a), luminance(b)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    const style = getComputedStyle(element);
    const iconStyle = getComputedStyle(element.querySelector('svg')!);
    const bg = surface(element);
    const outside = surface(element.parentElement);
    const icon = sample(iconStyle.color);
    icon[3] *= Number(iconStyle.opacity);
    return {
      text: ratio(over(sample(style.color), bg), bg),
      icon: ratio(over(icon, bg), bg),
      border: ratio(over(sample(style.borderTopColor), bg), outside),
      bg: style.backgroundColor,
      focus: element.matches(':focus-visible') && style.boxShadow !== 'none',
      ring: ratio(over(sample(style.getPropertyValue('--tw-ring-color').trim()), outside), outside),
    };
  });
}

test('AI answer actions stay readable in both themes and have visible dark hover and keyboard focus', async ({ page, request }) => {
  const original = await (await request.get('/api/models')).json();
  try {
    await request.put('/api/models', { data: { models: [{ id: 'openai/gpt-6-astra', name: 'Theme GPT' }] } });
    const project = await (await request.post('/api/projects', { data: { name: 'Action Theme', target_domain: 'theme.test' } })).json();
    await request.post(`/api/projects/${project.id}/questions`, { data: { items: [{ text: 'What tools track visibility?' }] } });
    const { run_id } = await (await request.post(`/api/projects/${project.id}/runs`, { data: {} })).json();
    const run = async () => (await request.get(`/api/runs/${run_id}`)).json();
    await expect.poll(async () => (await run()).run.status, { timeout: 90_000 }).toBe('done');
    const answerId = (await run()).responses[0].id;
    await page.route(`**/api/responses/${answerId}`, async (route) => {
      const answer = await (await route.fetch()).json();
      await route.fulfill({ json: { ...answer, status: 'ok', judged: 1, content: 'An example response for the style test.' } });
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(`/app#/p/${project.id}/a/${answerId}`);
    const labels = ['Re-score with AI', 'Find competitors with AI', 'Debug with AI'];
    for (const label of labels) {
      const action = page.getByRole('button', { name: label, exact: true });
      await expect(action).toBeVisible();
      expect((await colors(action)).text, `${label} light text`).toBeGreaterThanOrEqual(4.5);
    }

    await page.getByRole('radio', { name: 'Dark', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    for (const label of labels) {
      const action = page.getByRole('button', { name: label, exact: true });
      await page.mouse.move(0, 0);
      const rest = await colors(action);
      expect(rest.text, `${label} dark text`).toBeGreaterThanOrEqual(4.5);
      expect(rest.icon, `${label} dark icon`).toBeGreaterThanOrEqual(3);
      expect(rest.border, `${label} dark border`).toBeGreaterThanOrEqual(3);
      await action.hover();
      const hovered = await colors(action);
      expect(hovered.bg).not.toBe(rest.bg);
      expect(hovered.text).toBeGreaterThanOrEqual(4.5);
      expect(hovered.icon).toBeGreaterThanOrEqual(3);
      await page.keyboard.press('Tab');
      await action.focus();
      await expect(action).toBeFocused();
      const focused = await colors(action);
      expect(focused.focus).toBe(true);
      expect(focused.ring).toBeGreaterThanOrEqual(3);
    }
  } finally {
    await request.put('/api/models', { data: { models: original.map((m: any) => ({ ...m, enabled: !!m.enabled })) } });
  }
});
