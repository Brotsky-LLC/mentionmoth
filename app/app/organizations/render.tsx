import { notFound } from 'next/navigation';
import { auth, currentUser } from '@clerk/nextjs/server';
import { clerkEnabled, decide, verifiedEmails } from '../../../lib/access';
import { rowsFor } from '../../../lib/members';
import { listUserOrganizations, listOrganizationProjects } from '../../../lib/organizationMembership';
import { ThemeToggle } from '../../../src/components/ThemeToggle';
import { currentAccess } from '../../../lib/currentAccess';
import { AppMount } from '../[[...slug]]/mount';
import { getAppVersion } from '../../../lib/appVersion';
import { OrganizationDirectory, type OrgMembership } from '../../../src/components/OrganizationDirectory';
import { OrganizationTeamPage } from '../../../src/components/OrganizationTeamPage';
import { organizationInScope } from '../../../src/lib/organizationNavigation';
import { DeployUpdateNotifier } from '../../../src/components/DeployUpdateNotifier';

async function verifiedAccount() {
  if (!clerkEnabled()) return null;
  const [session, account] = await Promise.all([auth(), currentUser()]);
  if (!session.userId || session.userId !== account?.id) return null;
  const emails = verifiedEmails(account);
  // Keep early-access and platform blocks intact, without reading a Clerk organization.
  return decide(emails, await rowsFor(emails)).ok ? session.userId : null;
}

export type OrganizationPageProps = { searchParams: Promise<{ org?: string | string[] }> };

export async function renderOrganizationPage({ searchParams }: OrganizationPageProps, view: 'overview' | 'team') {
  const [userId, access] = await Promise.all([verifiedAccount(), currentAccess()]);
  const organizations: OrgMembership[] = userId ? await listUserOrganizations(userId) : [];
  const requested = (await searchParams).org;
  const current = organizationInScope(organizations, requested);
  if ((view === 'team' || requested !== undefined) && !current) notFound();
  const projects = userId && current ? await listOrganizationProjects(userId, current.slug) : [];

  const content = view === 'team' && current ? <OrganizationTeamPage organization={current} />
    : <OrganizationDirectory organizations={organizations} active={current} projects={projects}
    verified={!!userId} trackerAccess={access.ok} backLink />;
  // The directory keeps its own verified membership boundary. It never feeds the
  // old unscoped project index into the sidebar, even when the tracker is available.
  const local = access.ok && access.local && !process.env.VERCEL && process.env.NODE_ENV !== 'production';
  if (!userId && !local) return <main className="min-h-svh bg-background p-6 text-foreground">
    <div className="mx-auto flex max-w-4xl justify-end"><ThemeToggle /></div>
    {content}
  </main>;
  return <>
    <AppMount admin={!local && access.ok && access.admin} organizations={organizations}
      directory={{ activeSlug: current?.slug, trackerAccess: access.ok, projects, view }}>
      {content}
    </AppMount>
    <DeployUpdateNotifier loadedVersion={getAppVersion()} />
  </>;
}
