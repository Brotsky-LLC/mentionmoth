import { useState } from 'react';
import { qs, useApi } from '@mentionmoth/host';
import { fmtDay } from '@mentionmoth/host';
import { Button } from '@mentionmoth/host';

type Details = {
  organization: { id: string; name: string; slug: string | null; createdAt: string | null };
  memberCount: number;
  members: { id: string; role: string; name: string | null; identifier: string | null; joinedAt: string | null }[];
  nextOffset: number | null;
  pageSize: number;
  billing: {
    mode: 'disabled' | 'sandbox' | 'live'; updatedAt: string | null;
    sandbox: { plan: string; status: string; cancelAtPeriodEnd: boolean } | null;
    sandboxCheckoutPending: boolean;
  };
};

const displayRole = (role: string) => role === 'org:admin' ? 'Org admin'
  : role === 'org:member' ? 'Member' : role.replace(/^org:/, '').replaceAll('_', ' ');
const labels = { disabled: 'Off', sandbox: 'Sandbox', live: 'Live preference only' };

export function OrganizationDetails({ id, mode }: { id: string; mode: string }) {
  const [offset, setOffset] = useState(0);
  const { data, error, loading, reload } = useApi<Details>(
    '/admin/billing/organizations/' + encodeURIComponent(id) + qs({ offset }), [mode],
  );
  if (loading) return <p className="py-3 text-sm" role="status">Loading organization details…</p>;
  if (error) return <div className="flex items-center gap-3 py-3 text-sm">
    <p role="alert">{error}</p><Button type="button" size="sm" onClick={() => void reload()}>Retry</Button>
  </div>;
  if (!data || data.organization.id !== id) return null;
  return <section aria-label={`${data.organization.name} details`} className="mt-1 w-full rounded-lg bg-muted/40 p-3 sm:p-4">
    <dl className="grid gap-3 sm:grid-cols-3">
      <div><dt className="text-xs text-muted-foreground">Created</dt><dd>{fmtDay(data.organization.createdAt) || 'Not available'}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Billing mode</dt><dd>{labels[data.billing.mode]}</dd></div>
      <div>
        <dt className="text-xs text-muted-foreground">Sandbox subscription</dt>
        <dd className={data.billing.sandbox ? 'capitalize' : undefined}>
          {data.billing.sandbox ? `${data.billing.sandbox.plan} · ${data.billing.sandbox.status.replaceAll('_', ' ')}`
            : data.billing.sandboxCheckoutPending ? 'Test checkout pending' : 'None recorded'}
          {data.billing.sandbox?.cancelAtPeriodEnd && <span className="block text-xs normal-case">Cancels at the end of the period</span>}
        </dd>
      </div>
    </dl>
    <div className="mt-4">
      <h3 className="font-semibold">Members ({data.memberCount.toLocaleString()})</h3>
      <p className="text-xs text-muted-foreground">Clerk organization roles. These are separate from MentionMoth platform admin access.</p>
      {data.members.length ? <ul className="mt-2 divide-y">
        {data.members.map((member) => <li className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm" key={member.id}>
          <div className="min-w-0 break-words">
            <p className="font-medium">{member.name || member.identifier || 'Unknown member'}</p>
            {member.identifier && member.name && <p className="text-xs text-muted-foreground">{member.identifier}</p>}
          </div>
          <div className="text-end">
            <p>{displayRole(member.role)}</p>
            {member.joinedAt && <p className="text-xs text-muted-foreground">Joined {fmtDay(member.joinedAt)}</p>}
          </div>
        </li>)}
      </ul> : <p className="mt-2 text-sm text-muted-foreground">No members on this page.</p>}
      {(offset > 0 || data.nextOffset != null) && <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => setOffset(Math.max(0, offset - data.pageSize))} disabled={!offset}>Previous members</Button>
        <Button type="button" size="sm" onClick={() => data.nextOffset != null && setOffset(data.nextOffset)} disabled={data.nextOffset == null}>Next members</Button>
      </div>}
    </div>
    <p className="mt-3 text-xs text-muted-foreground">Org-level revenue, OpenRouter cost, and margin are not available yet. Test activity is not revenue.</p>
  </section>;
}
