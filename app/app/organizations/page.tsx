import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { auth, currentUser } from '@clerk/nextjs/server';
import { ArrowLeft, Building2 } from 'lucide-react';
import { clerkEnabled, decide, verifiedEmails } from '../../../lib/access';
import { rowsFor } from '../../../lib/members';
import { listUserOrganizations, listOrganizationProjects } from '../../../lib/organizationMembership';
import { ThemeToggle } from '../../../src/components/ThemeToggle';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Organizations', robots: { index: false } };
type Membership = { name: string; slug: string; role: 'owner' | 'admin' | 'member' };

async function verifiedAccount() {
  if (!clerkEnabled()) return null;
  const [session, account] = await Promise.all([auth(), currentUser()]);
  if (!session.userId || session.userId !== account?.id) return null;
  const emails = verifiedEmails(account);
  // Keep early-access and platform blocks intact, without reading a Clerk organization.
  return decide(emails, await rowsFor(emails)).ok ? session.userId : null;
}

export default async function OrganizationsPage({ searchParams }: { searchParams: Promise<{ org?: string | string[] }> }) {
  const userId = await verifiedAccount();
  const organizations: Membership[] = userId ? await listUserOrganizations(userId) : [];
  const requested = (await searchParams).org;
  const current = requested === undefined ? organizations[0] : organizations.find((org) => org.slug === requested);
  if (requested !== undefined && !current) notFound();
  const projects = userId && current ? await listOrganizationProjects(userId, current.slug) : [];

  return <div className="min-h-svh bg-background text-foreground">
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 p-4">
        <a href="/app" className="flex items-center gap-2 text-sm no-underline hover:underline"><ArrowLeft className="size-4" aria-hidden="true" /> Back to early-access app</a>
        <ThemeToggle />
      </div>
    </header>
    <main className="mx-auto max-w-4xl p-4 sm:p-6">
      <h1 className="text-2xl font-semibold">Your organizations</h1>
      {!userId ? <p className="mt-4 text-sm text-muted-foreground">Sign in with an approved MentionMoth account to see your organizations.</p>
        : organizations.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">You don’t belong to a MentionMoth organization yet.</p>
        : <div className="mt-5 grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <nav aria-label="Switch organization" className="flex flex-col gap-2">
            {organizations.map((org) => <Link key={org.slug} href={'/app/organizations?org=' + encodeURIComponent(org.slug)}
              aria-current={current?.slug === org.slug ? 'page' : undefined}
              className="flex items-center gap-2 rounded-lg border p-3 text-sm no-underline hover:bg-muted aria-current:bg-muted">
              <Building2 className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{org.name}</span>
            </Link>)}
          </nav>
          {current && <section aria-labelledby="organization-title" className="min-w-0 rounded-xl border bg-card p-4">
            <h2 id="organization-title" className="text-lg font-semibold">{current.name}</h2>
            <p className="mt-1 text-sm capitalize text-muted-foreground">Your role: {current.role}</p>
            <h3 className="mt-4 font-semibold">Projects</h3>
            {projects.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No projects are assigned to this organization.</p>
              : <ul className="mt-2 divide-y">{projects.map((project) => <li key={project.id} className="break-words py-2">
                <p className="font-medium">{project.name}</p>
                {project.target_domain && <p className="text-sm text-muted-foreground">{project.target_domain}</p>}
              </li>)}</ul>}
            <p className="mt-4 text-xs text-muted-foreground">This is your organization’s project inventory. The early-access tracker and its settings are not switched by this page.</p>
          </section>}
        </div>}
    </main>
  </div>;
}
