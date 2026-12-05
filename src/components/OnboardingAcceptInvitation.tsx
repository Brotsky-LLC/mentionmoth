'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Link2Off, LogIn, MailOpen, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { organizationsHref } from '../lib/organizationNavigation';
import { Button, LinkButton } from './ui';

function Badge({ tone = 'accent', children }: { tone?: 'accent' | 'success' | 'muted'; children: ReactNode }) {
  const tones = {
    accent: 'bg-[color-mix(in_oklab,var(--auth-accent)_14%,transparent)] text-[var(--auth-accent)]',
    success: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300',
    muted: 'bg-[color-mix(in_oklab,var(--auth-secondary)_12%,transparent)] text-[var(--auth-secondary)]',
  };
  return <span aria-hidden="true" className={`mx-auto mb-5 grid size-12 place-items-center rounded-full ${tones[tone]}`}>{children}</span>;
}

export function OnboardingAcceptInvitation({ signedIn }: { signedIn: boolean }) {
  const [secret, setSecret] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [destination, setDestination] = useState('');

  useEffect(() => {
    const read = () => setSecret(/^[A-Za-z0-9_-]{43}$/.test(location.hash.slice(1)) ? location.hash.slice(1) : null);
    read();
    setReady(true);
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  async function accept() {
    if (!secret || busy || destination) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ organizationSlug: string; alreadyAccepted: boolean }>('/onboarding/invitations/accept', { body: { secret } });
      const target = organizationsHref(result.organizationSlug);
      setDestination(target);
      // Replace the personal link in history only once it has done its job.
      window.location.replace(target);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not accept this invitation.');
    } finally { setBusy(false); }
  }

  const tone = destination ? 'success' : ready && !secret ? 'muted' : 'accent';
  const icon = destination ? <CircleCheck className="size-6" /> : ready && !secret ? <Link2Off className="size-6" /> : <MailOpen className="size-6" />;

  return <section aria-labelledby="invitation-title"
    className="w-full max-w-[27rem] rounded-2xl bg-[var(--auth-surface)] px-6 py-8 text-center text-[var(--auth-text)] shadow-[0_24px_60px_-20px_rgb(0_0_0/0.55)] ring-1 ring-black/5 sm:px-8 dark:ring-white/10">
    <Badge tone={tone}>{icon}</Badge>
    <h1 id="invitation-title" className="text-xl font-semibold tracking-tight text-balance">Join a MentionMoth organization</h1>

    {!ready ? <p className="mt-2 text-sm text-[var(--auth-secondary)]">Checking the invitation link…</p>

      : destination ? <div className="mt-2 space-y-5">
        <p role="status" className="text-sm text-[var(--auth-secondary)]">You’re part of the organization. Taking you there now…</p>
        <LinkButton variant="primary" href={destination} className="w-full">Open organization</LinkButton>
      </div>

      : !secret ? <div className="mt-2 space-y-5">
        <p className="text-sm text-pretty text-[var(--auth-secondary)]">This invitation link is incomplete. Ask your teammate for a fresh link.</p>
        <LinkButton href="/app/organizations" className="w-full">Go to your organizations</LinkButton>
      </div>

      : <div className="mt-2 space-y-6">
        <p className="text-sm text-pretty text-[var(--auth-secondary)]">You’ve been invited to join as a <span className="font-medium text-[var(--auth-text)]">member</span>. Use the same verified email your teammate invited.</p>

        {!signedIn ? <div className="space-y-4 text-start">
          <ol className="space-y-4 text-sm">
            <li className="flex gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--auth-accent)_14%,transparent)] text-xs font-semibold text-[var(--auth-accent)]">1</span>
              <div className="min-w-0 flex-1 space-y-2.5">
                <p className="pt-0.5">Sign in or create an account. It opens in a new tab.</p>
                <div className="grid grid-cols-2 gap-2">
                  <LinkButton href="/sign-in" target="_blank" rel="noopener noreferrer"><LogIn className="size-4" />Sign in<span className="sr-only"> (opens a new tab)</span></LinkButton>
                  <LinkButton href="/sign-up" target="_blank" rel="noopener noreferrer"><UserPlus className="size-4" />Create an account<span className="sr-only"> (opens a new tab)</span></LinkButton>
                </div>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--auth-accent)_14%,transparent)] text-xs font-semibold text-[var(--auth-accent)]">2</span>
              <p className="pt-0.5">Come back to this tab to accept the invitation.</p>
            </li>
          </ol>
          <Button type="button" variant="primary" className="w-full" onClick={() => location.reload()}>I’ve signed in</Button>
        </div>

          : <Button type="button" variant="primary" className="w-full" loading={busy} disabled={busy} onClick={() => void accept()}>Accept invitation</Button>}

        {error && <div role="alert" className="flex gap-2.5 rounded-lg border border-[color-mix(in_oklab,var(--auth-danger)_35%,transparent)] bg-[color-mix(in_oklab,var(--auth-danger)_8%,transparent)] p-3 text-start text-sm text-[var(--auth-danger)]">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p>{error}</p>
            <a href="/app/organizations" className="mt-1 inline-block font-medium underline underline-offset-4">View your organizations</a>
          </div>
        </div>}
      </div>}
  </section>;
}
