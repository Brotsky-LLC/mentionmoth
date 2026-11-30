import type { Metadata } from 'next';
import { clerkClient } from '@clerk/nextjs/server';
import { ArrowLeft } from 'lucide-react';
import { organizationSession } from '../../../lib/organizationSession';
import { loadTeam } from '../../../lib/organizationTeam';
import { ThemeToggle } from '../../../src/components/ThemeToggle';
import { OrganizationChoice } from '../../../src/components/OrganizationChoice';
import { OrganizationTeam } from '../../../src/views/OrganizationTeam';
import { getAppVersion } from '../../../lib/appVersion';
import { DeployUpdateNotifier } from '../../../src/components/DeployUpdateNotifier';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Organization', robots: { index: false } };

export default async function OrganizationPage({ searchParams }: { searchParams: Promise<{ offset?: string | string[] }> }) {
  const access = await organizationSession({ fresh: true });
  const raw = (await searchParams).offset;
  const offset = typeof raw === 'string' && /^\d{1,5}$/.test(raw) ? Number(raw) : 0;
  let team: Awaited<ReturnType<typeof loadTeam>> | null = null;
  let issue = '';
  if (access.status === 200 && access.orgId) {
    try { team = await loadTeam((await clerkClient()).organizations, access, { offset, boundOrg: access.boundOrg }); }
    catch { issue = 'Could not verify this organization’s team. Switch organizations or try again.'; }
  }
  return <div className="min-h-svh bg-background text-foreground">
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 p-4">
        <a href="/app" className="flex items-center gap-2 text-sm no-underline hover:underline"><ArrowLeft className="size-4" aria-hidden="true" /> Back to app</a>
        <ThemeToggle />
      </div>
    </header>
    <main className="mx-auto max-w-3xl p-4 sm:p-6">
      <p className="text-sm text-muted-foreground">MentionMoth workspace</p>
      <h1 className="text-2xl font-semibold">{team?.name || 'Your organization'}</h1>
      {access.status === 200 ? <>
        <OrganizationChoice current={access.orgId} />
        <DeployUpdateNotifier loadedVersion={getAppVersion()} />
        {issue && <p className="text-sm text-destructive" role="alert">{issue}</p>}
        {team && <OrganizationTeam team={team} offset={offset} />}
      </> : <p className="mt-4 text-sm text-muted-foreground">Organization details require an approved Clerk sign-in. Return to the app to sign in or switch accounts.</p>}
    </main>
  </div>;
}
