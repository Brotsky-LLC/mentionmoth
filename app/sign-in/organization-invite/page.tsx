import type { Metadata } from 'next';
import { auth } from '@clerk/nextjs/server';
import { clerkEnabled } from '../../../lib/access';
import { ThemeToggle } from '../../../src/components/ThemeToggle';
import { OnboardingAcceptInvitation } from '../../../src/components/OnboardingAcceptInvitation';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Join a MentionMoth organization',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function OrganizationInvitePage() {
  const signedIn = clerkEnabled() && !!(await auth()).userId;
  return <main className="mx-auto max-w-lg p-6">
    <div className="mb-6 flex justify-end"><ThemeToggle /></div>
    <OnboardingAcceptInvitation signedIn={signedIn} />
  </main>;
}
