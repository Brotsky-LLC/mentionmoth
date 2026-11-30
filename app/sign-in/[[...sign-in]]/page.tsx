import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SignIn } from '@clerk/nextjs';
import { AuthShell, clerkAppearance } from '../../_auth';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false } };

export default function SignInPage() {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) redirect('/app'); // local mode: no sign-in
  return <AuthShell><SignIn appearance={clerkAppearance} path="/sign-in" signUpUrl="/sign-up" fallbackRedirectUrl="/app" /></AuthShell>;
}
