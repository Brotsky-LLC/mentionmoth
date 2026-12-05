'use client';

import { useApi } from '../lib/api';
import { Button } from './ui';

export type OrganizationMember = {
  id: string;
  role: 'owner' | 'admin' | 'member';
  joinedAt: string;
  name: string | null;
  email: string | null;
  imageUrl: string | null;
  self?: true;
};
type Roster = { total: number; members: OrganizationMember[] };

const initials = (member: OrganizationMember) => {
  const source = member.name || member.email || '?';
  const words = source.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? '?') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
};

/** Settings → Team: everyone who belongs to the organization. */
export function OrganizationMembers({ organizationSlug }: { organizationSlug: string }) {
  const { data, loading, error, reload } = useApi<Roster>('/onboarding/members?' + new URLSearchParams({ org: organizationSlug }));
  return <section className="mt-5 rounded-xl border bg-card p-4" aria-labelledby="organization-members-title">
    <div className="flex items-baseline justify-between gap-2">
      <h2 id="organization-members-title" className="text-lg font-semibold">Members</h2>
      {data && <span className="text-sm text-muted-foreground">{data.total} {data.total === 1 ? 'person' : 'people'}</span>}
    </div>
    {loading && !data && <p role="status" className="mt-3 text-sm">Loading members…</p>}
    {error && <div className="mt-3 space-y-2">
      <p role="alert" className="text-sm text-destructive">{error}</p>
      <Button type="button" size="sm" onClick={() => void reload()}>Try loading members again</Button>
    </div>}
    {data && <OrganizationMemberList roster={data} />}
  </section>;
}

export function OrganizationMemberList({ roster }: { roster: Roster }) {
  if (!roster.members.length) return <p className="mt-3 text-sm text-muted-foreground">No members yet.</p>;
  return <>
    <ul className="mt-3 divide-y" aria-label="Organization members">
      {roster.members.map(member => <li key={member.id} className="flex items-center gap-3 py-2.5 text-sm">
        {member.imageUrl
          ? <img src={member.imageUrl} alt="" className="size-8 shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" />
          : <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium">{initials(member)}</span>}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{member.name || member.email || 'Team member'}{member.self && <span className="font-normal text-muted-foreground"> (you)</span>}</p>
          {member.email && member.name && <p className="truncate text-muted-foreground">{member.email}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="capitalize">{member.role}</p>
          <p className="text-xs text-muted-foreground">Joined <time dateTime={member.joinedAt}>{member.joinedAt.slice(0, 10)}</time></p>
        </div>
      </li>)}
    </ul>
    {roster.total > roster.members.length && <p className="mt-2 text-xs text-muted-foreground">Showing the first {roster.members.length} of {roster.total} members.</p>}
  </>;
}
