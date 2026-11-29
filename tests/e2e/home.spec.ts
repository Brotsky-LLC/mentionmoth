import { expect, test } from '@playwright/test';

test('home page explains the product and walks through setup', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/MentionMoth/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Know when AI\s*recommends you\./);
  // the example answer and its score are labelled as an example
  await expect(page.getByRole('figure', { name: /an AI answer, scored by MentionMoth/ })).toBeVisible();
  await expect(page.getByText('Example answer with fictional brands.')).toBeVisible();
  // the onboarding steps, in order
  await expect(page.locator('#setup ol > li h3')).toHaveText([
    'Create your organization', 'Type your domain', 'Add the questions buyers ask', 'Run them across models', 'Read the gaps, then act',
  ]);
  await expect(page.locator('#key')).toContainText('your own API key');
  // calls to action
  const cta = page.getByRole('link', { name: 'Get early access' }).first();
  await expect(cta).toHaveAttribute('href', /^mailto:hello@mentionmoth\.com/);
  await page.getByRole('link', { name: 'See how setup works' }).click();
  await expect(page).toHaveURL(/#setup$/);
});

test('the logo flaps its wings on load and on hover', async ({ page }) => {
  await page.goto('/');
  const moth = page.locator('.nav-logo .mm-moth');
  await expect(moth).toHaveClass(/is-flapping/);
  await expect(moth).not.toHaveClass(/is-flapping/, { timeout: 5000 }); // stops after a few beats
  await page.locator('.nav-logo').hover();
  await expect(moth).toHaveClass(/is-flapping/);
  const anim = await page.locator('.nav-logo .mm-wing-l').evaluate((el) => getComputedStyle(el).animationName);
  expect(anim).toBe('mm-flap');
});

test('the logo stays still for reduced motion', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(`${baseURL}/`);
  await page.locator('.nav-logo').hover();
  await expect(page.locator('.nav-logo .mm-moth')).not.toHaveClass(/is-flapping/);
  // the hero copy is visible immediately (no reveal transition)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await ctx.close();
});

test('the dashboard lives at /app', async ({ page }) => {
  await page.goto('/app#/');
  await expect(page.getByRole('heading', { name: 'All projects' })).toBeVisible();
  await expect(page.locator('[data-sidebar] .mm-moth, aside .mm-moth').first()).toBeVisible();
});
