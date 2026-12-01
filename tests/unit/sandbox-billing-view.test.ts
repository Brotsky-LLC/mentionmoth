import { expect, test } from 'bun:test';
import { sandboxBillingView, usesOwnedSandboxBilling, type SandboxBillingStatus } from '../../src/lib/sandboxBillingView';

const scope = { orgSlug: 'brotsky', loading: false, error: null };
const owner: SandboxBillingStatus = { enabled: true, orgSlug: 'brotsky', canManage: true, availablePlans: ['starter', 'team', 'agency'] };

test('only the named Brotsky workspace variants use the owned sandbox entry point', () => {
  expect(usesOwnedSandboxBilling('brotsky')).toBe(true);
  expect(usesOwnedSandboxBilling('brotsky-llc')).toBe(true);
  expect(usesOwnedSandboxBilling('aegis')).toBe(false);
  expect(usesOwnedSandboxBilling('brotsky-other')).toBe(false);
});

test('lookup states never expose old, disabled, or incorrectly scoped checkout choices', () => {
  expect(sandboxBillingView(null, scope)).toEqual({ state: 'loading' });
  expect(sandboxBillingView(owner, { ...scope, loading: true })).toEqual({ state: 'loading' });
  expect(sandboxBillingView(owner, { ...scope, error: 'request failed' })).toEqual({ state: 'error' });
  expect(sandboxBillingView({ enabled: false }, scope)).toEqual({ state: 'disabled' });
  expect(sandboxBillingView({ ...owner, orgSlug: 'aegis' }, scope)).toEqual({ state: 'mismatch' });
  expect(sandboxBillingView(owner, { ...scope, activeOrgId: 'org_Fixture' })).toEqual({ state: 'mismatch' });
});

test('an owner can start only an offered plan or resume the matching pending plan', () => {
  expect(sandboxBillingView(owner, scope)).toEqual({ state: 'ready', switchable: [], choices: ['starter', 'team', 'agency'] });
  expect(sandboxBillingView({ ...owner, checkoutPending: true, pendingPlan: 'team' }, scope)).toEqual({ state: 'ready', switchable: [], choices: ['team'] });
  expect(sandboxBillingView({ ...owner, availablePlans: ['starter'], checkoutPending: true, pendingPlan: 'team' }, scope)).toEqual({ state: 'ready', switchable: [], choices: [] });
  expect(sandboxBillingView({ ...owner, availablePlans: undefined }, scope)).toEqual({ state: 'ready', switchable: [], choices: [] });
  expect(sandboxBillingView({ ...owner, canManage: false }, scope)).toEqual({ state: 'ready', switchable: [], choices: [] });
});

test('active sandbox subscriptions cannot start a duplicate; legacy catalog still offers its original plans', () => {
  const subscription = { plan: 'starter', status: 'active', testCredits: 400, testProjects: 3, cancelAtPeriodEnd: false } as const;
  expect(sandboxBillingView({ ...owner, subscription }, scope)).toEqual({ state: 'ready', switchable: [], choices: [] });
  expect(sandboxBillingView({ ...owner, subscription: { ...subscription, status: 'canceled' } }, scope)).toEqual({ state: 'ready', switchable: [], choices: ['starter', 'team', 'agency'] });
  expect(sandboxBillingView({ enabled: true, orgId: 'org_Legacy', canManage: true }, { error: null, loading: false, activeOrgId: 'org_Legacy' }))
    .toEqual({ state: 'ready', switchable: [], choices: ['starter', 'team'] });
});

test('a current test subscriber with a portal switches plans instead of starting another checkout', () => {
  const subscription = { plan: 'starter', status: 'active', testCredits: 400, testProjects: 3, cancelAtPeriodEnd: false } as const;
  expect(sandboxBillingView({ ...owner, canPortal: true, subscription }, scope)).toEqual({ state: 'ready', choices: [], switchable: ['team', 'agency'] });
  expect(sandboxBillingView({ ...owner, canPortal: true, canManage: false, subscription }, scope)).toEqual({ state: 'ready', choices: [], switchable: [] });
  expect(sandboxBillingView({ ...owner, canPortal: true, subscription: { ...subscription, status: 'canceled' } }, scope))
    .toEqual({ state: 'ready', choices: ['starter', 'team', 'agency'], switchable: [] });
});
