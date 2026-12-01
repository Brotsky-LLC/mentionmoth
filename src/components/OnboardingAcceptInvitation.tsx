'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { organizationsHref } from '../lib/organizationNavigation';
import { Button } from './ui';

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

  return <section className="rounded-2xl border bg-card p-5 sm:p-6" aria-labelledby="invitation-title">
    <h1 id="invitation-title" className="text-xl font-semibold">Join a MentionMoth organization</h1>
    {!ready ? <p className="mt-3 text-sm text-muted-foreground">Checking the invitation link…</p>
      : destination ? <div className="mt-3 space-y-3">
        <p role="status">You’re part of the organization.</p>
        <a className="inline-flex font-medium underline" href={destination}>Open organization</a>
      </div> : !secret ? <p className="mt-3 text-sm text-muted-foreground">This invitation link is incomplete. Ask your teammate for a fresh link.</p>
        : <div className="mt-3 space-y-3">
          <p className="text-sm text-muted-foreground">Use the same verified email your teammate invited. The invitation gives you the member role.</p>
          {!signedIn ? <>
            <p className="text-sm">Sign in or make an account in a new tab, then come back and reload this page.</p>
            <div className="flex flex-wrap gap-4 text-sm">
              <a href="/sign-in" target="_blank" rel="noopener noreferrer">Sign in (opens a new tab)</a>
              <a href="/sign-up" target="_blank" rel="noopener noreferrer">Create an account (opens a new tab)</a>
            </div>
            <Button type="button" onClick={() => location.reload()}>I’ve signed in</Button>
          </> : <Button type="button" variant="primary" loading={busy} disabled={busy} onClick={() => void accept()}>Accept invitation</Button>}
          {error && <div role="alert" className="text-sm text-destructive">
            <p>{error}</p>
            <a href="/app/organizations" className="mt-2 inline-block">View your organizations</a>
          </div>}
        </div>}
  </section>;
}
