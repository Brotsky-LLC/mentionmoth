'use client';

import { useState } from 'react';
import { Crown } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { Button, Check, Modal, Select, useAction } from './ui';

export type OrganizationRole = 'owner' | 'admin' | 'member';
export type OrganizationMember = {
  id: string;
  role: OrganizationRole;
  joinedAt: string;
  name: string | null;
  email: string | null;
  imageUrl: string | null;
  self?: true;
};
type Roster = { total: number; viewerRole?: OrganizationRole; members: OrganizationMember[] };

/** What each role may do (lib/organizationRoles.js and the billing rule in src/lib/billingAccess.ts). */
export const roleSummaries: Record<OrganizationRole, string> = {
  owner: 'Everything, including roles, ownership and moving projects to another organization.',
  admin: 'Manages projects, invitations and billing.',
  member: 'Uses the organization’s projects. Doesn’t see billing.',
};
const roleLabel: Record<OrganizationRole, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };

const initials = (member: OrganizationMember) => {
  const source = member.name || member.email || '?';
  const words = source.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? '?') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
};
const displayName = (member: OrganizationMember) => member.name || member.email || 'Team member';

/** Settings → Team: everyone who belongs to the organization. Owners change roles and can transfer ownership. */
export function OrganizationMembers({ organizationSlug, organizationName }: { organizationSlug: string; organizationName?: string }) {
  const { data, loading, error, reload, setData } = useApi<Roster>('/onboarding/members?' + new URLSearchParams({ org: organizationSlug }));
  const { busy, run } = useAction();
  const [transferTo, setTransferTo] = useState<OrganizationMember | null>(null);
  const [understood, setUnderstood] = useState(false);

  const changeRole = (member: OrganizationMember, role: OrganizationRole) =>
    run(`role-${member.id}`, () => api<{ id: string; role: OrganizationRole }>('/onboarding/members', { method: 'PATCH', body: { org: organizationSlug, userId: member.id, role } }),
      `${displayName(member)} is now ${role === 'admin' ? 'an admin' : 'a member'}`)
      .then((r) => { if (r) setData((d) => d && { ...d, members: d.members.map((m) => m.id === r.id ? { ...m, role: r.role } : m) }); });

  const transfer = () => transferTo && run('transfer', () => api('/onboarding/members/owner', { body: { org: organizationSlug, userId: transferTo.id } }),
    `${displayName(transferTo)} is now the owner. You’re an admin.`)
    .then((r) => {
      if (!r) return;
      setTransferTo(null);
      // Your role changed everywhere (sidebar, billing, settings), so load the page fresh.
      setTimeout(() => window.location.reload(), 900);
    });

  return <section className="mt-5 rounded-xl border bg-card p-4" aria-labelledby="organization-members-title">
    <div className="flex items-baseline justify-between gap-2">
      <h2 id="organization-members-title" className="text-lg font-semibold">Members</h2>
      {data && <span className="text-sm text-muted-foreground">{data.total} {data.total === 1 ? 'person' : 'people'}</span>}
    </div>
    <RoleLegend />
    {loading && !data && <p role="status" className="mt-3 text-sm">Loading members…</p>}
    {error && <div className="mt-3 space-y-2">
      <p role="alert" className="text-sm text-destructive">{error}</p>
      <Button type="button" size="sm" onClick={() => void reload()}>Try loading members again</Button>
    </div>}
    {data && <OrganizationMemberList roster={data} busy={busy} onRoleChange={changeRole} onTransfer={(m) => { setUnderstood(false); setTransferTo(m); }} />}
    {data?.viewerRole && data.viewerRole !== 'owner' && <p className="mt-3 text-xs text-muted-foreground">Only an owner can change roles or transfer ownership.</p>}

    {transferTo && <Modal open onClose={() => setTransferTo(null)} title={`Transfer ownership to ${displayName(transferTo)}?`}
      footer={<>
        <Button variant="ghost" onClick={() => setTransferTo(null)}>Cancel</Button>
        <Button variant="danger" disabled={!understood} loading={busy === 'transfer'} onClick={transfer}>Transfer ownership</Button>
      </>}>
      <div className="grid gap-3 text-sm">
        <p>{displayName(transferTo)} becomes the owner of {organizationName || 'this organization'}. You become an admin: you keep billing, projects and invitations, but you can no longer change roles, transfer ownership or move projects to another organization.</p>
        <p className="text-muted-foreground">Only the new owner can make you an owner again.</p>
        <Check label="I understand and want to transfer ownership" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
      </div>
    </Modal>}
  </section>;
}

function RoleLegend() {
  return <dl className="mt-3 grid gap-2 rounded-lg bg-muted/40 p-3 text-xs sm:grid-cols-3" aria-label="What each role can do">
    {(['owner', 'admin', 'member'] as const).map((role) => <div key={role}>
      <dt className="font-medium text-foreground">{roleLabel[role]}</dt>
      <dd className="mt-0.5 text-muted-foreground">{roleSummaries[role]}</dd>
    </div>)}
  </dl>;
}

export function OrganizationMemberList({ roster, busy, onRoleChange, onTransfer }: {
  roster: Roster;
  busy?: string | null;
  onRoleChange?: (member: OrganizationMember, role: OrganizationRole) => void;
  onTransfer?: (member: OrganizationMember) => void;
}) {
  if (!roster.members.length) return <p className="mt-3 text-sm text-muted-foreground">No members yet.</p>;
  const manage = roster.viewerRole === 'owner' && !!onRoleChange;
  return <>
    <ul className="mt-3 divide-y" aria-label="Organization members">
      {roster.members.map(member => {
        const editable = manage && !member.self && member.role !== 'owner';
        return <li key={member.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
          {member.imageUrl
            ? <img src={member.imageUrl} alt="" className="size-8 shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" />
            : <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium">{initials(member)}</span>}
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{displayName(member)}{member.self && <span className="font-normal text-muted-foreground"> (you)</span>}</p>
            {member.email && member.name && <p className="truncate text-muted-foreground">{member.email}</p>}
          </div>
          {editable ? <div className="flex shrink-0 items-center gap-2">
            <Select size="sm" aria-label={`Role for ${displayName(member)}`} value={member.role}
              onChange={(e) => onRoleChange?.(member, e.target.value as OrganizationRole)}>
              <option value="admin">Admin</option>
              <option value="member">Member</option>
            </Select>
            <Button size="sm" variant="ghost" icon={<Crown className="size-3.5" />} disabled={busy === `role-${member.id}`}
              aria-label={`Make ${displayName(member)} the owner`} onClick={() => onTransfer?.(member)}>Make owner</Button>
          </div> : <div className="shrink-0 text-right">
            <p className="capitalize">{member.role}</p>
            <p className="text-xs text-muted-foreground">Joined <time dateTime={member.joinedAt}>{member.joinedAt.slice(0, 10)}</time></p>
          </div>}
        </li>;
      })}
    </ul>
    {roster.total > roster.members.length && <p className="mt-2 text-xs text-muted-foreground">Showing the first {roster.members.length} of {roster.total} members.</p>}
  </>;
}
