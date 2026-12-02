import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { organizationTeamHref } from '../../../../src/lib/organizationNavigation';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Organization team', robots: { index: false } };

// Team moved into the organization's workspace settings (Settings → Team). Old links and
// bookmarks land there; the app page checks membership for the organization as usual.
export default async function TeamPage({ searchParams }: { searchParams: Promise<{ org?: string | string[] }> }) {
  const { org } = await searchParams;
  if (typeof org !== 'string' || !org) notFound();
  redirect(organizationTeamHref(org));
}
