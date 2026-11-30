import { expect, test } from '@playwright/test';

test('Plans & usage renders the existing allowance and clearly marks paid pricing as unavailable', async ({ page }) => {
  await page.route('**/api/status', (route) => route.fulfill({
    json: {
      key_configured: false, key_source: null, key_hint: null, key: null, unread: 0,
      free_quota: { defaultLimit: 10, overrideLimit: 100, limit: 100, used: 3, remaining: 97 },
      can_manage_key: false, can_manage_free_quota: false,
    },
  }));
  await page.goto('/app#/plans');
  await expect(page.getByText('97 of 100 runs remaining · 3 used')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your current run allowance' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Free', exact: true })).toBeVisible();
  await expect(page.getByText('1 project and 100 check credits.')).toBeVisible();
  await expect(page.getByText('$39 / month')).toBeVisible();
  await expect(page.getByText('400 check credits each month across up to 3 projects.')).toBeVisible();
  await expect(page.getByText('$99 / month')).toBeVisible();
  await expect(page.getByText('1,000 shared check credits each month across up to 10 projects.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Agency', exact: true })).toBeVisible();
  await expect(page.getByText('$249 / month')).toBeVisible();
  await expect(page.getByText('Unlimited projects. Included check credits to be announced.')).toBeVisible();
  const packs = page.getByRole('region', { name: 'Prepaid credit packs' });
  await expect(packs.getByText('Optional one-time add-ons for subscribers.')).toBeVisible();
  for (const [credits, price, discount] of [
    ['100', '$10 once', null],
    ['500', '$45 once', '10%'],
    ['1,000', '$85 once', '15%'],
  ] as const) {
    const pack = packs.getByRole('listitem').filter({ has: page.getByRole('heading', { name: credits + ' check credits', exact: true }) });
    await expect(pack.getByText(price)).toBeVisible();
    if (discount) await expect(pack.getByText('Save ' + discount + ' vs. the 100-credit pack')).toBeVisible();
  }
  await expect(page.getByText(/Subscriptions and packs are not available yet\. No automatic overages\./)).toBeVisible();
  await expect(page.getByRole('button', { name: /subscribe|buy credits|checkout/i })).toHaveCount(0);
});

test('org admin can launch a sandbox-only plan and refresh its simulated allowance', async ({ page }) => {
  let active = false;
  let checkoutPending = false;
  const requests: unknown[] = [];
  await page.route('**/api/billing/sandbox', async (route) => {
    if (route.request().method() === 'POST') {
      requests.push(route.request().postDataJSON());
      if (!active && !checkoutPending) {
        checkoutPending = true;
        return route.fulfill({ status: 502, json: { error: 'Stripe sandbox is unavailable. Retry to resume the same checkout.' } });
      }
      if (!active) return route.fulfill({ json: { url: 'https://checkout.stripe.com/c/pay/cs_test_fake' } });
      return route.fulfill({ json: { url: 'https://billing.stripe.com/p/session/test_fake' } });
    }
    return route.fulfill({ json: { enabled: true, orgId: 'org_PlaywrightSandbox', canManage: true, canPortal: active, checkoutPending: !active && checkoutPending, pendingPlan: !active && checkoutPending ? 'team' : null, subscription: active ? { plan: 'team', status: 'active', cancelAtPeriodEnd: false, testCredits: 1000, testProjects: 5 } : null } });
  });
  await page.route('https://checkout.stripe.com/c/pay/**', (route) => route.fulfill({ body: 'Fake Stripe test checkout' }));
  await page.route('https://billing.stripe.com/p/session/**', (route) => route.fulfill({ body: 'Fake Stripe test portal' }));
  await page.goto('/app#/plans');
  await expect(page.getByRole('heading', { name: 'Your current run allowance' })).toHaveCount(0);
  const section = page.getByRole('region', { name: 'Stripe sandbox' });
  await expect(section.getByText(/do not change your usage limits/)).toBeVisible();
  await expect(section.getByRole('button', { name: /Agency/ })).toHaveCount(0);
  await section.getByRole('button', { name: 'Test Team checkout' }).click();
  await expect(section.getByRole('alert')).toHaveText(/resume the same checkout/);
  expect(requests).toEqual([{ action: 'checkout', orgId: 'org_PlaywrightSandbox', plan: 'team' }]);
  await section.getByRole('button', { name: 'Resume Team test checkout' }).click();
  await expect(page.getByText('Fake Stripe test checkout')).toBeVisible();
  await page.goto('/app#/plans');
  await expect(section.getByRole('status')).toHaveText(/Test checkout pending/);
  active = true;
  await section.getByRole('button', { name: 'Refresh test status' }).click();
  await expect(section.getByRole('status')).toHaveText(/1,000 check credits · 5 projects/);
  await expect(section.getByRole('button', { name: /checkout/ })).toHaveCount(0);
  await section.getByRole('button', { name: 'Manage test billing in Stripe' }).click();
  await expect(page.getByText('Fake Stripe test portal')).toBeVisible();
  expect(requests).toEqual([{ action: 'checkout', orgId: 'org_PlaywrightSandbox', plan: 'team' }, { action: 'checkout', orgId: 'org_PlaywrightSandbox', plan: 'team' }, { action: 'portal', orgId: 'org_PlaywrightSandbox' }]);
});

test('sandbox billing APIs fail closed when the feature switch is off', async ({ request }) => {
  const status = await request.get('/api/billing/sandbox');
  expect(await status.json()).toEqual({ enabled: false });
  expect((await request.post('/api/billing/sandbox', { data: { action: 'checkout', orgId: 'org_PlaywrightSandbox', plan: 'team' } })).status()).toBe(404);
  expect((await request.post('/api/billing/sandbox/webhook', { data: {} })).status()).toBe(404);
});
