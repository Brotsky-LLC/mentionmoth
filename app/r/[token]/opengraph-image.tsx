import { notFound } from 'next/navigation';
import { contentType as type, renderCard, size as dims } from '../../../lib/og/cards';
const shares = require('../../../lib/shares');

// Share card for a public report link: the brand's AI visibility score and per-assistant bars.
export const alt = 'MentionMoth AI visibility report';
export const size = dims;
export const contentType = type;
export const dynamic = 'force-dynamic';

const day = (iso: string) => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso));

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const card = await shares.shareCard((await params).token);
  if (!card) notFound();
  const { project, kpis, per_model, questions, updated_at } = card;
  const count = `${questions} question${questions === 1 ? '' : 's'}`;
  return renderCard({
    template: 'report', brand: project.name, domain: project.target_domain,
    visibility: kpis.visibility, recommended: kpis.recommended_rate, cited: kpis.cited_rate, models: per_model,
    updated: updated_at ? `Updated ${day(updated_at)} · ${count}` : count,
  }, {
    // Reports change with every run and links can be revoked, so never let a CDN or browser keep an old card.
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
  });
}
