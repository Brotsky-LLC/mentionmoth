import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SharedAnswerBody } from '../../../../src/components/SharedAnswerBody';
const shares = require('../../../../lib/answerShares');

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Shared AI answer',
  description: 'A read-only answer shared from MentionMoth.',
  robots: { index: false, follow: false, noarchive: true },
  referrer: 'no-referrer',
  // Do not expose answer text to link unfurlers or search previews through metadata.
  openGraph: { type: 'website', title: 'Shared AI answer', description: 'A read-only answer shared from MentionMoth.' },
  twitter: { card: 'summary', title: 'Shared AI answer', description: 'A read-only answer shared from MentionMoth.' },
};

export default async function SharedAnswerPage({ params }: { params: Promise<{ token: string }> }) {
  const answer = await shares.readPublic((await params).token);
  if (!answer) notFound();
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        <a href="https://mentionmoth.com" className="font-heading text-base font-semibold no-underline">MentionMoth</a>
        <span className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground">Read-only snapshot</span>
      </div>
      <article aria-labelledby="shared-answer-question">
        <h1 id="shared-answer-question" className="mb-2 wrap-anywhere text-2xl font-semibold sm:text-3xl">{answer.question}</h1>
        <p className="mb-5 wrap-anywhere text-sm text-muted-foreground">Answered by {answer.model}</p>
        <div className="rounded-xl border bg-card p-4 sm:p-6">
          <SharedAnswerBody content={answer.content} />
        </div>
      </article>
    </main>
  );
}
