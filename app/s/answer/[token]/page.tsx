import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SharedAnswerDebug } from '../../../../src/components/DebugWithAi';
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
        {answer.project && <section aria-label="Project visibility" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Tracked project</p>
            {answer.project.website
              ? <a className="wrap-anywhere font-semibold text-primary underline underline-offset-4" href={answer.project.website} rel="noopener noreferrer nofollow" referrerPolicy="no-referrer">{answer.project.name}</a>
              : <p className="wrap-anywhere font-semibold">{answer.project.name}</p>}
            <p className="mt-1 wrap-anywhere text-sm">{answer.project.name} {answer.project.mentioned ? 'was mentioned in this answer.' : 'was not mentioned in this answer.'}</p>
          </div>
          <SharedAnswerDebug project={answer.project.name} website={answer.project.website ?? undefined}
            question={answer.question} answer={answer.content} status={answer.project.mentioned ? 'mentioned' : 'not-mentioned'} className="" />
        </section>}
        <h1 id="shared-answer-question" className="mb-2 wrap-anywhere text-2xl font-semibold sm:text-3xl">{answer.question}</h1>
        <p className="mb-5 wrap-anywhere text-sm text-muted-foreground">Answered by {answer.model}</p>
        <div className="rounded-xl border bg-card p-4 sm:p-6">
          <SharedAnswerBody content={answer.content} />
        </div>
      </article>
    </main>
  );
}
