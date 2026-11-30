import type { Metadata } from 'next';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { PublicReportMount } from './mount';
const shares = require('../../../lib/shares');

// Public, read-only report behind a share link (lib/shares.js). No sign-in: proxy.ts lets /r/* through.
// Unknown, revoked and expired links all get the same plain 404.
export const dynamic = 'force-dynamic';

// generateMetadata and the page share one lookup (and one counted view) per request.
const load = cache(async (token: string) => shares.publicReport(token));

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const data = await load((await params).token);
  const title = data ? `${data.project.name}: AI visibility report` : 'Report not found';
  return {
    title,
    // The share card image comes from ./opengraph-image.tsx; leaving `images` unset lets Next fill it in.
    ...(data ? { openGraph: { type: 'website', siteName: 'MentionMoth', title, description: `How often ChatGPT, Claude, Gemini and other AI assistants mention ${data.project.name}.` } } : {}),
    // Links stay out of search results, but crawlers may follow the link to the brand's own site (a backlink).
    robots: { index: false, follow: true },
    referrer: 'no-referrer', // keep the token out of Referer headers when someone follows a link in the report
  };
}

export default async function PublicReportPage({ params }: { params: Promise<{ token: string }> }) {
  const data = await load((await params).token);
  if (!data) notFound();
  return <PublicReportMount data={data} />;
}
