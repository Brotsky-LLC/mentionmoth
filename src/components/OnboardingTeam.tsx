'use client';

import { useState } from 'react';
import { api, useApi } from '../lib/api';
import { Button, Input } from './ui';

type Invitation = { id: string; email: string; status: 'pending' | 'accepted' | 'expired' | 'revoked'; expiresAt: string };
type Directory = { canManage: boolean; invitations: Invitation[]; nextOffset: number | null; emailEnabled?: boolean };
const endpoint = '/onboarding/invitations';

export function OnboardingTeam({ organizationSlug }: { organizationSlug: string }) {
  return <InvitationPanel key={organizationSlug} organizationSlug={organizationSlug} />;
}

function InvitationPanel({ organizationSlug }: { organizationSlug: string }) {
  const [expanded, setExpanded] = useState(false);
  const [offset, setOffset] = useState(0);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [clipboard, setClipboard] = useState('');
  const [newLink, setNewLink] = useState<{ id: string; url: string; email: string; emailed: boolean } | null>(null);
  const { data, loading, error, reload } = useApi<Directory>(expanded
    ? endpoint + '?' + new URLSearchParams({ org: organizationSlug, offset: String(offset) })
    : null);

  async function create() {
    if (busy || !email.trim()) return;
    setBusy(true);
    setErrorMessage('');
    setClipboard('');
    setNewLink(null);
    try {
      const result = await api<{ invitation: Invitation; secret: string; emailed?: boolean }>(endpoint, { body: { organizationSlug, email: email.trim() } });
      setNewLink({ id: result.invitation.id, url: location.origin + '/sign-in/organization-invite#' + result.secret,
        email: result.invitation.email, emailed: result.emailed === true });
      setEmail('');
      if (offset === 0) await reload();
      else setOffset(0);
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Could not create the invitation.');
    } finally { setBusy(false); }
  }

  async function resend(invitationId: string) {
    if (busy) return;
    setBusy(true);
    setErrorMessage('');
    setClipboard('');
    setNewLink(null);
    try {
      const result = await api<{ invitation: Invitation; secret: string; emailed?: boolean }>(endpoint + '/resend', { body: { organizationSlug, invitationId } });
      setNewLink({ id: result.invitation.id, url: location.origin + '/sign-in/organization-invite#' + result.secret,
        email: result.invitation.email, emailed: result.emailed === true });
      await reload();
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Could not resend the invitation.');
    } finally { setBusy(false); }
  }

  async function revoke(invitationId: string) {
    if (busy) return;
    setBusy(true);
    setErrorMessage('');
    try {
      await api(endpoint, { method: 'DELETE', body: { organizationSlug, invitationId } });
      if (invitationId === newLink?.id) setNewLink(null);
      await reload();
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Could not revoke the invitation.');
    } finally { setBusy(false); }
  }

  async function copyLink() {
    if (!newLink) return;
    try {
      await navigator.clipboard.writeText(newLink.url);
      setClipboard('Link copied. Send it only to the person you invited.');
    } catch { setClipboard('Could not copy automatically. Select the link above and copy it manually.'); }
  }

  return <section className="mt-5 rounded-xl border bg-card p-4" aria-labelledby="onboarding-team-title">
    <h2 id="onboarding-team-title" className="text-lg font-semibold">Invite your team</h2>
    <p className="mt-1 text-sm text-muted-foreground">Owners and admins can invite an approved teammate to this organization.</p>
    <Button type="button" size="sm" aria-expanded={expanded} aria-controls="onboarding-team-links" className="mt-3" onClick={() => {
      setExpanded(x => !x);
      setNewLink(null);
      setClipboard('');
      setErrorMessage('');
    }}>{expanded ? 'Hide invitation links' : 'Manage invitation links'}</Button>
    {expanded && <div id="onboarding-team-links" className="mt-3 space-y-3">
      {loading && <p role="status" className="text-sm">Loading team invitations…</p>}
      {error && <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">{error}</p>
        <Button type="button" size="sm" onClick={() => void reload()}>Try loading invitations again</Button>
      </div>}
      {!loading && !error && data && (!data.canManage ? <p className="text-sm text-muted-foreground">Ask an organization owner or admin to invite someone.</p> : <>
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void create(); }}>
          <label className="min-w-0 flex-1 text-sm" htmlFor="onboarding-invite-email">Teammate’s email
            <Input id="onboarding-invite-email" type="email" value={email} required maxLength={254} autoComplete="off"
              onChange={event => setEmail(event.target.value)} />
          </label>
          <Button type="submit" loading={busy} disabled={busy}>{data.emailEnabled ? 'Email member invite' : 'Create member invite'}</Button>
        </form>
        <p className="text-xs text-muted-foreground">{data.emailEnabled
          ? 'MentionMoth emails the invitation link. '
          : 'MentionMoth won’t send email here. Copy the link and send it yourself. '}
          Role: Member. Links expire in 7 days and can be used only by the invited email. Resending issues a new link and the old one stops working.</p>
        {newLink && <div className="space-y-2 rounded-md border p-3">
          {newLink.emailed
            ? <p role="status" className="text-sm">Invitation emailed to <span className="break-all font-medium">{newLink.email}</span>. You can also copy the link below.</p>
            : data.emailEnabled && <p role="alert" className="text-sm text-destructive">The invitation was created, but the email couldn’t be sent. Copy the link below and send it yourself.</p>}
          <label className="block text-sm" htmlFor="invite-copy-url">New invitation link (shown once)</label>
          <Input id="invite-copy-url" readOnly value={newLink.url} onFocus={event => event.currentTarget.select()} />
          <Button type="button" size="sm" onClick={() => void copyLink()}>Copy invitation link</Button>
          {clipboard && <p role="status" className="text-sm">{clipboard}</p>}
        </div>}
        {data.invitations.length === 0 ? <p className="text-sm text-muted-foreground">No invitation links on this page.</p> : <ul className="divide-y">
          {data.invitations.map(invite => <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div className="min-w-0">
              <p className="break-all font-medium">{invite.email}</p>
              <p className="text-muted-foreground"><span className="capitalize">{invite.status}</span> · Expires <time dateTime={invite.expiresAt}>{invite.expiresAt.slice(0, 10)} UTC</time></p>
            </div>
            {invite.status === 'pending' && <div className="flex gap-2">
              <Button type="button" size="sm" disabled={busy} aria-label={`Resend invitation to ${invite.email}`} onClick={() => void resend(invite.id)}>Resend</Button>
              <Button type="button" size="sm" disabled={busy} aria-label={`Revoke invitation for ${invite.email}`} onClick={() => void revoke(invite.id)}>Revoke</Button>
            </div>}
          </li>)}
        </ul>}
        {(offset > 0 || data.nextOffset !== null) && <div className="flex gap-2">
          <Button type="button" size="sm" disabled={busy || offset === 0} onClick={() => setOffset(x => Math.max(x - 25, 0))}>Previous invitations</Button>
          <Button type="button" size="sm" disabled={busy || data.nextOffset === null} onClick={() => data.nextOffset !== null && setOffset(data.nextOffset)}>Next invitations</Button>
        </div>}
      </>)}
      {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
    </div>}
  </section>;
}
