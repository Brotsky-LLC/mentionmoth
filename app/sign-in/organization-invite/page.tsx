import type { Metadata } from 'next';
import { auth } from '@clerk/nextjs/server';
import { clerkEnabled } from '../../../lib/access';
import { ThemeToggle } from '../../../src/components/ThemeToggle';
import { OnboardingAcceptInvitation } from '../../../src/components/OnboardingAcceptInvitation';
import { AuthShell } from '../../_auth';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Join a MentionMoth organization',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function OrganizationInvitePage() {
  const signedIn = clerkEnabled() && !!(await auth()).userId;
  return <AuthShell>
    <div className="absolute top-4 right-4"><ThemeToggle /></div>
    <OnboardingAcceptInvitation signedIn={signedIn} />
  </AuthShell>;
}
