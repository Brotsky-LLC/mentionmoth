import type { Metadata } from 'next';
import { OrganizationSwitcher, SignOutButton } from '@clerk/nextjs';
import { auth } from '@clerk/nextjs/server';
import { listUserOrganizations, listOrganizationProjects } from '../../../lib/organizationMembership';
import { notFound } from 'next/navigation';
import { OrganizationDirectory, type OrgMembership } from '../../../src/components/OrganizationDirectory';
import { currentAccess } from '../../../lib/currentAccess';
import { configuredOrg } from '../../../lib/freeQuota';
import { AuthShell } from '../../_auth';
import { AppMount } from './mount';
import { getAppDeployment } from '../../../lib/appDeployment';
import { DeployUpdateNotifier } from '../../../src/components/DeployUpdateNotifier';
import { RequestApprovalButton } from '../../../src/components/RequestApprovalButton';
import { approvalRequestConfig } from '../../../lib/approvalRequest';
import { SingleOrganizationRedirect } from '../../../src/components/SingleOrganizationRedirect';
import { organizationsHref } from '../../../src/lib/organizationNavigation';

export const metadata: Metadata = { title: 'App', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function AppPage({ params, searchParams }: { params: Promise<{ slug?: string[] }>; searchParams: Promise<{ org?: string | string[] }> }) {
  const access = await currentAccess();
  if (!access.ok) {
    const canRequest = !!access.email && !configuredOrg() && !!approvalRequestConfig();
    return (
      <AuthShell>
        <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-[#1B1729] shadow-xl">
          <h1 className="font-semibold text-lg">Your account isn&apos;t approved yet</h1>
          <p className="mt-2 text-[#4A4560] text-sm">
            {access.email ? <>You&apos;re signed in as <strong>{access.email}</strong>. </> : null}
            {configuredOrg() ? 'Select the organization configured for this instance, or sign in with an approved account.' : 'Verify your email and ask your MentionMoth contact to approve this account. If they sent you an invitation, return to the invitation link after approval.'}
          </p>
          {configuredOrg() && access.reason === 'not-allowed' && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY
            && <div className="mt-3"><OrganizationSwitcher hidePersonal /></div>}
          {canRequest && <RequestApprovalButton />}
          <SignOutButton redirectUrl="/sign-in"><button type="button" className={`${canRequest ? 'mt-3' : 'mt-5'} h-10 w-full rounded-lg bg-[#6246CE] font-semibold text-sm text-white`}>Use a different account</button></SignOutButton>
        </div>
      </AuthShell>
    );
  }
  const userId = access.local ? null : (await auth()).userId;
  const organizations: OrgMembership[] | undefined = access.local ? undefined : await listUserOrganizations(userId);
  const requested = (await searchParams).org;
  const current = organizations?.find((org) => org.slug === requested);
  if (organizations && requested !== undefined && !current) notFound();
  const scope = current && userId ? { slug: current.slug, projects: await listOrganizationProjects(userId, current.slug) } : undefined;
  const organizationHome = organizations && <OrganizationDirectory organizations={organizations} active={current} projects={scope?.projects ?? []}
    verified={!!userId} trackerAccess backLink={!!current} />;
  const app = <>
    <AppMount admin={access.admin} organizations={organizations} scope={scope} organizationHome={organizationHome} />
    <DeployUpdateNotifier deployment={getAppDeployment()} />
  </>;
  // The bare main dashboard (/app) with only one organization goes to that organization's overview.
  const only = organizations?.length === 1 && requested === undefined && !(await params).slug?.length ? organizations[0] : undefined;
  return only ? <SingleOrganizationRedirect href={organizationsHref(only.slug)}>{app}</SingleOrganizationRedirect> : app;
}
