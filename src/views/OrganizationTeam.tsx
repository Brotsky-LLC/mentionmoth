'use client';

import { useRef, useState, type FormEvent } from 'react';
import { MailPlus, UsersRound } from 'lucide-react';
import { api } from '../lib/api';
import { Button, Input } from '../components/ui';

type Team = {
  id: string; name: string; role: string; memberCount: number; nextOffset: number | null; invitesAvailable: boolean;
  members: { id: string; name: string; role: string; self?: boolean }[];
};
const roleName = (role: string) => role === 'org:admin' ? 'Org admin' : role === 'org:member' ? 'Member' : role.replace(/^org:/, '').replaceAll('_', ' ');

export function OrganizationTeam({ team, offset }: { team: Team; offset: number }) {
  return <div className="space-y-4">
    <section aria-label="Organization team" className="rounded-xl border bg-card p-4 sm:p-6">
      <h2 className="flex items-center gap-2 font-semibold"><UsersRound className="size-4" aria-hidden="true" /> Team members ({team.memberCount})</h2>
      <p className="mt-1 text-sm text-muted-foreground">Your role in {team.name}: {roleName(team.role)}.</p>
      {team.members.length ? <ul className="mt-4 divide-y">
        {team.members.map((member) => <li key={member.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
          <span className="font-medium">{member.name}{member.self ? ' (you)' : ''}</span>
          <span className="text-muted-foreground">{roleName(member.role)}</span>
        </li>)}
      </ul> : <p className="mt-4 text-sm text-muted-foreground">No members on this page.</p>}
      {(offset > 0 || team.nextOffset != null) && <nav aria-label="Team pages" className="mt-3 flex flex-wrap gap-4 text-sm">
        {offset > 0 && <a href={`/app/organization?offset=${Math.max(0, offset - 15)}`}>Previous members</a>}
        {team.nextOffset != null && <a href={`/app/organization?offset=${team.nextOffset}`}>Next members</a>}
      </nav>}
    </section>
    <section aria-label="Team invitations" className="rounded-xl border bg-card p-4 sm:p-6">
      <h2 className="flex items-center gap-2 font-semibold"><MailPlus className="size-4" aria-hidden="true" /> Invite a team member</h2>
      {team.invitesAvailable ? <InviteForm orgId={team.id} /> : <p className="mt-2 text-sm text-muted-foreground">
        {team.role === 'org:admin' ? 'Invitations aren’t enabled on this deployment.' : 'Only an organization admin can invite members.'}
      </p>}
    </section>
  </div>;
}

function InviteForm({ orgId }: { orgId: string }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState('');
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  async function invite(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || !email.trim()) return;
    inFlight.current = true;
    setBusy(true); setReceipt(''); setError('');
    try {
      const result = await api<{ sent: boolean; email: string }>('/organization/invitations', { body: { orgId, email } });
      if (!result.sent) throw new Error('Could not confirm the invitation. Check Clerk before retrying.');
      setReceipt(result.email); setEmail('');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not send the invitation.'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <form onSubmit={invite} className="mt-2">
    <p className="text-sm text-muted-foreground">Clerk sends a member invitation valid for 7 days. The recipient must already be approved to sign in to MentionMoth.</p>
    <label htmlFor="invite-email" className="mt-3 block text-sm font-medium">Work email</label>
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <Input id="invite-email" type="email" autoComplete="off" placeholder="teammate@example.com" value={email} maxLength={254} required
        onChange={(e) => { setEmail(e.target.value); setReceipt(''); setError(''); }} disabled={busy} className="w-full sm:max-w-xs" />
      <Button type="submit" disabled={busy || !email.trim()} loading={busy}>Send member invitation</Button>
    </div>
    {receipt && <p className="mt-2 text-sm" role="status">Invitation sent to {receipt}.</p>}
    {error && <p className="mt-2 text-sm text-destructive" role="alert">{error}</p>}
  </form>;
}
