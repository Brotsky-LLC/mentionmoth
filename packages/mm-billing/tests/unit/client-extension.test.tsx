import { expect, test } from 'bun:test';
import billing from '../../client';
import { billingClient } from '../../../../src/extensions';
import { upgradeHref } from '../../../../src/extensions/links';

test('the app picks up the mm-billing UI: Plans & usage page, admin billing section and upgrade links', () => {
  expect(billingClient()).toBe(billing);
  expect(billing.pages?.map(({ section, label, feature, allowWithoutKey }) => ({ section, label, feature, allowWithoutKey })))
    .toEqual([{ section: 'plans', label: 'Plans & usage', feature: undefined, allowWithoutKey: true }]);
  expect(billing.adminSections?.map((s) => s.id)).toEqual(['organization-billing']);
  expect(upgradeHref('aegis')).toBe('/app?org=aegis#/plans');
  expect(billing.creditBalanceSection).toBe('plans');
});
