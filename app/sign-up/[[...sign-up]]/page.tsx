import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SignUp } from '@clerk/nextjs';
import { AuthShell, clerkAppearance } from '../../_auth';

export const metadata: Metadata = { title: 'Create your account', robots: { index: false } };

export default function SignUpPage() {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) redirect('/app'); // local mode: no sign-in
  return <AuthShell><SignUp appearance={clerkAppearance} path="/sign-up" signInUrl="/sign-in" fallbackRedirectUrl="/app" /><p className="max-w-sm text-center text-sm text-white/80">After verifying your email, you’ll need approved access. If you were invited to a team, use the same email and return to the invitation link.</p></AuthShell>;
}
