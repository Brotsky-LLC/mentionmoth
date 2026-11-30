import { describe, expect, test } from 'bun:test';
const { allowList, isAllowed, verifiedEmails, clerkEnabled } = require('../../lib/access');

describe('access allow list', () => {
  test('defaults to the brotskydesigns.com domain', () => {
    expect(allowList(undefined)).toEqual(['@brotskydesigns.com']);
    expect(isAllowed(['Brandon@BrotskyDesigns.com'], allowList(undefined))).toBe(true);
    expect(isAllowed(['someone@gmail.com'], allowList(undefined))).toBe(false);
  });
  test('accepts exact emails and @domains, ignoring case and spaces', () => {
    const list = allowList(' a@x.com, @myguardforce.com ,');
    expect(isAllowed(['A@X.com'], list)).toBe(true);
    expect(isAllowed(['ops@myguardforce.com'], list)).toBe(true);
    expect(isAllowed(['b@x.com'], list)).toBe(false);
    expect(isAllowed(['evil@notmyguardforce.com'], list)).toBe(false);
    expect(isAllowed([], list)).toBe(false);
  });
  test('only verified Clerk emails count', () => {
    const user = { emailAddresses: [
      { emailAddress: 'brandon@brotskydesigns.com', verification: { status: 'unverified' } },
      { emailAddress: 'b@gmail.com', verification: { status: 'verified' } },
    ] };
    expect(verifiedEmails(user)).toEqual(['b@gmail.com']);
    expect(isAllowed(verifiedEmails(user), ['@brotskydesigns.com'])).toBe(false);
  });
  test('local mode when Clerk keys are missing', () => {
    const saved = { p: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, s: process.env.CLERK_SECRET_KEY };
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY; delete process.env.CLERK_SECRET_KEY;
    expect(clerkEnabled()).toBe(false);
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = 'pk_test_x'; process.env.CLERK_SECRET_KEY = 'sk_test_x';
    expect(clerkEnabled()).toBe(true);
    if (saved.p === undefined) delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = saved.p;
    if (saved.s === undefined) delete process.env.CLERK_SECRET_KEY; else process.env.CLERK_SECRET_KEY = saved.s;
  });
});
