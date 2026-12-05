// Client side of the billing extension point (src/extensions). Fixture extensions only.
import { organizationBalanceLabel } from '../../src/lib/usageDisplay';
import { afterEach, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { billingClient, extensionPages, hasFeature, setBillingClientExtension } from '../../src/extensions';
import { setUpgradeSection, upgradeHref } from '../../src/extensions/links';
import none from '../../src/extensions/none';
import { ProjectLimitNotice } from '../../src/components/ProjectLimitNotice';
import type { BillingClientExtension } from '../../src/host';

const installed = billingClient();
const installedUpgrade = upgradeHref('x') ? 'plans' : null;
afterEach(() => { setBillingClientExtension(installed); setUpgradeSection(installedUpgrade); });
const Icon = () => null;
const page = (section: string, feature?: string) => ({ section, label: section, icon: Icon, render: () => section, feature });
const usage = { plan: 'free' as const, used: 1, limit: 1 };

test('self-hosted: no pages, no upgrade link, no features', () => {
  setBillingClientExtension(none);
  setUpgradeSection(null);
  expect(extensionPages({ key_configured: true, key_source: null, key_hint: null, key: null, unread: 0 })).toEqual([]);
  expect(upgradeHref('acme')).toBeNull();
  expect(hasFeature(null, 'billing')).toBe(false);
  const html = renderToStaticMarkup(<ProjectLimitNotice organizationSlug="acme" usage={usage} />);
  expect(html).toContain('Project limit reached');
  expect(html).not.toContain('Compare upgrade options');
});

test('pages wait for their feature switch and cannot replace core sections', () => {
  const extension: BillingClientExtension = { pages: [page('plans', 'billing'), page('settings'), page('Bad Section'), page('usage')] };
  setBillingClientExtension(extension);
  const status = (features?: Record<string, boolean>) => ({ key_configured: true, key_source: null, key_hint: null, key: null, unread: 0, features });
  expect(extensionPages(status()).map((p) => p.section)).toEqual(['usage']);
  expect(extensionPages(status({ billing: false })).map((p) => p.section)).toEqual(['usage']);
  expect(extensionPages(status({ billing: true })).map((p) => p.section)).toEqual(['plans', 'usage']);
});

test('limit notices send owners and admins to upgrade; members get no billing link', () => {
  setUpgradeSection('plans');
  expect(upgradeHref('acme')).toBe('/app?org=acme#/plans');
  const html = renderToStaticMarkup(<ProjectLimitNotice organizationSlug="acme" usage={usage} role="member" />);
  expect(html).not.toContain('#/plans');
  expect(html).toContain('Only owners and admins can change this organization’s plan.');
  for (const role of ['owner', 'admin'] as const) {
    const managerHtml = renderToStaticMarkup(<ProjectLimitNotice organizationSlug="acme" usage={usage} role={role} />);
    expect(managerHtml).toContain('href="/app?org=acme#/plans"');
    expect(managerHtml).toContain('Compare upgrade options');
    expect(managerHtml).not.toContain('Only owners and admins');
  }
});

test('billing pages are for owners and admins only', () => {
  const { canManageBilling } = require('../../src/lib/billingAccess');
  expect([undefined, 'owner', 'admin', 'member'].map((role) => canManageBilling(role))).toEqual([true, true, true, false]);
});

test('the sidebar balance reads the plan allowance when no ledger balance is reported', () => {
  expect(organizationBalanceLabel(null ?? 100)).toBe('100 check credits remaining');
  expect(organizationBalanceLabel(undefined)).toBe('Balance not available yet');
});
