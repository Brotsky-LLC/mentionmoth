import { useState } from 'react';
import { api, qs, useApi } from '../lib/api';
import { Button, Input, useToast } from '../components/ui';
import { projectPlanNames, type ProjectPlan } from '../lib/projectPlan';
import { OrphanedProjectsAdmin } from './OrphanedProjectsAdmin';

type Directory = {
  organizations: { id: string; name: string; slug: string; member_count: number; project_plan: ProjectPlan }[];
  nextOffset: number | null;
  pageSize: number;
};
const endpoint = '/admin/owned-organizations';

export function OwnedOrganizationsAdmin() {
  const [offset, setOffset] = useState(0);
  const { data, loading, error, reload } = useApi<Directory>(endpoint + qs({ offset }));
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const toast = useToast();
  const [assignTo, setAssignTo] = useState<string | null>(null);

  async function create() {
    if (busy) return;
    setBusy(true);
    setSaveError('');
    try {
      const org = await api<{ name: string }>(endpoint, { body: { name, slug } });
      setName('');
      setSlug('');
      if (offset) setOffset(0);
      else await reload();
      toast({ title: `${org.name} created` });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not create the organization.');
    } finally {
      setBusy(false);
    }
  }

  return <section aria-labelledby="owned-organizations-title" className="mb-6 rounded-xl border bg-card p-4 sm:p-6">
    <h2 id="owned-organizations-title" className="text-lg font-semibold">MentionMoth organizations</h2>
    <p className="mt-1 text-sm text-muted-foreground">MentionMoth stores these organizations and memberships. Creating one does not move existing projects, switch billing, or send invitations.</p>
    {loading ? <p className="mt-3 text-sm" role="status">Loading organizations…</p>
      : error ? <p className="mt-3 text-sm text-muted-foreground">{error}</p>
        : data && <>
          <form className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(event) => { event.preventDefault(); void create(); }}>
            <label className="grid gap-1 text-sm">Organization name<Input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label className="grid gap-1 text-sm">Organization slug<Input required minLength={2} maxLength={63} value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="e.g. brotsky" /></label>
            <Button type="submit" loading={busy}>Create organization</Button>
          </form>
          {saveError && <p className="mt-2 text-sm text-destructive" role="alert">{saveError}</p>}
          {data.organizations.length ? <ul className="mt-4 divide-y">
            {data.organizations.map((org) => <li className="py-3 text-sm" key={org.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words"><strong>{org.name}</strong> <span className="text-muted-foreground">· {org.slug}</span></span>
              <span className="text-muted-foreground">{org.member_count} {org.member_count === 1 ? 'member' : 'members'}</span>
              <Button type="button" size="sm" aria-expanded={assignTo === org.id}
                aria-label={`Assign unassigned projects to ${org.name}`}
                onClick={() => setAssignTo(assignTo === org.id ? null : org.id)}>Assign projects</Button>
              </div>
              <ProjectPlanPicker key={org.project_plan} organization={org} onSaved={reload} />
              {assignTo === org.id && <OrphanedProjectsAdmin organization={org} />}
            </li>)}
          </ul> : <p className="mt-4 text-sm text-muted-foreground">No MentionMoth organizations yet.</p>}
          {(offset > 0 || data.nextOffset != null) && <div className="mt-3 flex gap-2">
            <Button type="button" size="sm" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - data.pageSize))}>Previous organizations</Button>
            <Button type="button" size="sm" disabled={data.nextOffset == null} onClick={() => { if (data.nextOffset != null) setOffset(data.nextOffset); }}>Next organizations</Button>
          </div>}
        </>}
  </section>;
}


function ProjectPlanPicker({ organization, onSaved }: { organization: Directory['organizations'][number]; onSaved: () => Promise<void> }) {
  const [plan, setPlan] = useState(organization.project_plan);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  async function save() {
    setBusy(true);
    setError('');
    try {
      await api(endpoint, { method: 'PATCH', body: { organizationId: organization.id, plan } });
      await onSaved();
      toast({ title: `Project plan updated for ${organization.name}` });
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); void save(); }}>
    <label className="flex flex-wrap items-center gap-2">Project plan
      <select className="rounded-md border bg-background px-2 py-1 text-foreground" aria-label={`Project plan for ${organization.name}`} value={plan} disabled={busy}
        onChange={event => setPlan(event.target.value as ProjectPlan)}>
        {Object.entries(projectPlanNames).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select>
    </label>
    <Button type="submit" size="sm" disabled={plan === organization.project_plan || busy} loading={busy}>Save project plan</Button>
    <span className="text-xs text-muted-foreground">Changes project capacity only. No billing changes.</span>
    {error && <p className="text-destructive" role="alert">{error}</p>}
  </form>;
}
