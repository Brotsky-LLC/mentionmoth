import { expect, test, type Page } from '@playwright/test';

// The hosted app (app.mentionmoth.com) no longer shows the instance-wide "OpenRouter API key (global)" card;
// self-hosted installs keep it. The fixture server is self-hosted, so the hosted view is simulated
// by marking /api/status as hosted.
const markHosted = (page: Page, patch: Record<string, unknown> = {}) => page.route(url => url.pathname === '/api/status', async (route) => {
  const response = await route.fetch();
  await route.fulfill({ response, json: { ...(await response.json()), hosted: true, can_manage_key: false, ...patch } });
});

test('hosted Settings has no global OpenRouter key card', async ({ page }) => {
  await markHosted(page);
  await page.goto('/app#/settings');
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  // The rest of Settings is still there.
  await expect(page.getByText('Web search', { exact: true })).toBeVisible();
  await expect(page.getByText('AI features', { exact: true })).toBeVisible();
  await expect(page.getByText('OpenRouter API key (global)')).toHaveCount(0);
  await expect(page.getByPlaceholder('sk-or-v1-…')).toHaveCount(0);
  await expect(page.getByText('One OpenRouter key gives the tracker every model on OpenRouter.')).toHaveCount(0);
});

test('hosted first run without a key explains that an admin sets it up', async ({ page }) => {
  await markHosted(page, { key_configured: false, key_source: null, key_hint: null, key: null });
  await page.goto('/app#/');
  await expect(page.getByRole('heading', { name: 'Connect OpenRouter' })).toBeVisible();
  await expect(page.getByText('A MentionMoth admin needs to set it up.')).toBeVisible();
  await expect(page.getByPlaceholder('sk-or-v1-…')).toHaveCount(0);
});

test('self-hosted Settings keeps the global OpenRouter key card', async ({ page }) => {
  await page.goto('/app#/settings');
  await expect(page.getByText('OpenRouter API key (global)')).toBeVisible();
  await expect(page.getByPlaceholder('sk-or-v1-…')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true }).first()).toBeVisible();
});
