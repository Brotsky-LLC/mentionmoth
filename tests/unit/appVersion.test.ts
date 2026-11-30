import { expect, test } from 'bun:test';
import { availableVersion, getAppVersion } from '../../lib/appVersion';

test('deployment identity is server-selected, with a SHA fallback and no local default', () => {
  expect(getAppVersion({})).toBeNull();
  expect(getAppVersion({ VERCEL_DEPLOYMENT_ID: 'dpl_New', VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40) })).toBe('dpl_New');
  expect(getAppVersion({ VERCEL_DEPLOYMENT_ID: 'invalid', VERCEL_GIT_COMMIT_SHA: 'A'.repeat(40) })).toBe('a'.repeat(40));
});

test('offers only changed, valid, non-dismissed identities of the same kind', () => {
  expect(availableVersion('dpl_Old', 'dpl_New', null)).toBe('dpl_New');
  for (const value of [null, 'dpl_Old', 'dpl_Dismissed', 'a'.repeat(40), {}, 'bad']) {
    expect(availableVersion('dpl_Old', value, 'dpl_Dismissed')).toBeNull();
  }
});
