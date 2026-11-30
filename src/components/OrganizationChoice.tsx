'use client';

import { useOrganizationList } from '@clerk/nextjs';
import { useState } from 'react';

export function OrganizationChoice({ current }: { current?: string | null }) {
  const { isLoaded, userMemberships, setActive } = useOrganizationList({ userMemberships: { infinite: true } });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!isLoaded) return <p className="text-sm text-muted-foreground" role="status">Loading your organizations…</p>;
  const memberships = userMemberships.data || [];
  return <div className="my-4">
    {memberships.length === 0 ? <p className="text-sm text-muted-foreground">You don’t belong to a Clerk organization yet.</p> : <>
      <label htmlFor="active-organization" className="block text-sm font-medium">Active organization</label>
      <select id="active-organization" className="mt-1 max-w-full rounded-md border bg-background px-3 py-1.5 text-sm"
        value={current || ''} disabled={busy} onChange={async (e) => {
          const organization = e.currentTarget.value;
          if (!organization) return;
          setBusy(true); setError('');
          try { await setActive({ organization }); window.location.assign('/app/organization'); }
          catch { setError('Could not switch organizations. Try again.'); setBusy(false); }
        }}>
        <option value="" disabled>Choose your organization</option>
        {memberships.map(({ organization }) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
      </select>
      {userMemberships.hasNextPage && <button type="button" className="ml-3 text-sm underline" disabled={busy || userMemberships.isFetching}
        onClick={() => { void userMemberships.fetchNext(); }}>Load more organizations</button>}
    </>}
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
  </div>;
}
