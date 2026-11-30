import type { Metadata } from 'next';
import { SignOutButton } from '@clerk/nextjs';
import { currentAccess } from '../../../lib/currentAccess';
import { AuthShell } from '../../_auth';
import { AppMount } from './mount';

export const metadata: Metadata = { title: 'App', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function AppPage() {
  const access = await currentAccess();
  if (!access.ok) {
    return (
      <AuthShell>
        <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-[#1B1729] shadow-xl">
          <h1 className="font-semibold text-lg">This account doesn&apos;t have access</h1>
          <p className="mt-2 text-[#4A4560] text-sm">
            {access.email ? <>You&apos;re signed in as <strong>{access.email}</strong>. </> : null}
            Sign in with an account that&apos;s been given access to MentionMoth.
          </p>
          <SignOutButton redirectUrl="/sign-in"><button type="button" className="mt-5 h-10 w-full rounded-lg bg-[#6246CE] font-semibold text-sm text-white">Sign in with another account</button></SignOutButton>
        </div>
      </AuthShell>
    );
  }
  return <AppMount admin={access.admin} />;
}
