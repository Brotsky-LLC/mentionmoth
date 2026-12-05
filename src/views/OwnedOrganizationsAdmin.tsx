import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Ban, FolderInput, ShieldCheck } from 'lucide-react';
import { api, qs, useApi } from '../lib/api';
import { fmtDate } from '../lib/format';
import { Table, type Col } from '../components/Table';
import { Button, Field, Input, Modal, Pill, Select, useAction, useToast } from '../components/ui';
import { projectPlanNames, type ProjectPlan } from '../lib/projectPlan';
import { OrphanedProjectsAdmin } from './OrphanedProjectsAdmin';

type Status = 'active' | 'blocked' | 'archived' | 'all';
type Organization = {
  id: string; name: string; slug: string; created_at: string; member_count: number; project_count: number;
  project_plan: ProjectPlan; blocked_at: string | null; blocked_reason: string | null; archived_at: string | null;
};
type Directory = { organizations: Organization[]; nextOffset: number | null; pageSize: number; counts?: Record<Exclude<Status, 'all'>, number> };
type Action = 'block' | 'unblock' | 'archive' | 'unarchive';
const endpoint = '/admin/owned-organizations';
const statusLabel: Record<Status, string> = { active: 'Active', blocked: 'Blocked', archived: 'Archived', all: 'All' };

const orgStatus = (o: Organization) => (o.archived_at ? 'archived' : o.blocked_at ? 'blocked' : 'active');

export function OwnedOrganizationsAdmin() {
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState<Status>('active');
  const { data, loading, error, reload } = useApi<Directory>(endpoint + qs({ offset, status }));
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [saveError, setSaveError] = useState('');
  const [confirm, setConfirm] = useState<{ org: Organization; action: Action } | null>(null);
  const { busy, run } = useAction();
  const toast = useToast();

  async function create() {
    setSaveError('');
    try {
      const org = await api<{ name: string }>(endpoint, { body: { name, slug } });
      setName(''); setSlug('');
      if (offset || status !== 'active') { setOffset(0); setStatus('active'); } else await reload();
      toast({ title: `${org.name} created` });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not create the organization.');
    }
  }

  const rows = useMemo(() => data?.organizations ?? [], [data]);
  const columns: Col<Organization>[] = [
    { key: 'name', header: 'Organization', sortable: true, render: (_v, o) => <div className="min-w-0">
      <div className="truncate font-medium">{o.name}</div>
      <div className="truncate text-muted-foreground text-xs">{o.slug} · created {fmtDate(o.created_at)}</div>
    </div> },
    { key: 'status', header: 'Status', width: 150, render: (_v, o) => {
      const s = orgStatus(o);
      return <div className="flex flex-col items-start gap-0.5">
        <Pill tone={s === 'active' ? 'ok' : s === 'blocked' ? 'err' : 'default'}>{statusLabel[s]}</Pill>
        {s === 'blocked' && o.blocked_reason && <span className="line-clamp-2 text-muted-foreground text-xs" title={o.blocked_reason}>{o.blocked_reason}</span>}
      </div>;
    } },
    { key: 'member_count', header: 'Members', sortable: true, width: 100, render: (v) => <span className="tabular-nums">{Number(v)}</span> },
    { key: 'project_count', header: 'Projects', sortable: true, width: 100, render: (v) => <span className="tabular-nums">{Number(v ?? 0)}</span> },
    { key: 'project_plan', header: 'Project plan', sortable: true, width: 170, render: (_v, o) => <div onClick={(e) => e.stopPropagation()}>
      <Select size="sm" aria-label={`Project plan for ${o.name}`} value={o.project_plan} onChange={(e) => {
        const plan = e.target.value as ProjectPlan;
        void run(`plan-${o.id}`, () => api(endpoint, { method: 'PATCH', body: { organizationId: o.id, plan } }), `Project plan updated for ${o.name}`).then((r) => r && reload());
      }}>
        {Object.entries(projectPlanNames).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </Select>
    </div> },
    { key: 'id', header: '', width: 250, render: (_v, o) => {
      const s = orgStatus(o);
      return <div className="flex flex-wrap justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {s === 'active' && <Button size="sm" variant="ghost" icon={<Ban className="size-3.5" />} aria-label={`Block ${o.name}`} onClick={() => setConfirm({ org: o, action: 'block' })}>Block</Button>}
        {s === 'blocked' && <Button size="sm" variant="ghost" icon={<ShieldCheck className="size-3.5" />} aria-label={`Unblock ${o.name}`} onClick={() => setConfirm({ org: o, action: 'unblock' })}>Unblock</Button>}
        {s !== 'archived' && <Button size="sm" variant="ghost" icon={<Archive className="size-3.5" />} aria-label={`Archive ${o.name}`} onClick={() => setConfirm({ org: o, action: 'archive' })}>Archive</Button>}
        {s === 'archived' && <Button size="sm" variant="ghost" icon={<ArchiveRestore className="size-3.5" />} aria-label={`Unarchive ${o.name}`} onClick={() => setConfirm({ org: o, action: 'unarchive' })}>Unarchive</Button>}
      </div>;
    } },
  ];

  return <section aria-labelledby="owned-organizations-title" className="grid gap-4">
    <div>
      <h1 id="owned-organizations-title" className="font-semibold text-xl tracking-tight">MentionMoth organizations</h1>
      <p className="mt-1 text-sm text-muted-foreground">MentionMoth stores these organizations and memberships. Creating one does not move existing projects, switch billing, or send invitations.
        Blocking or archiving an organization takes away its members’ access and stops scheduled runs; nothing is deleted.</p>
    </div>
    <form className="grid items-end gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => { event.preventDefault(); void run('create', create); }}>
      <label className="grid gap-1 text-sm">Organization name<Input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label className="grid gap-1 text-sm">Organization slug<Input required minLength={2} maxLength={63} value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="e.g. brotsky" /></label>
      <Button type="submit" loading={busy === 'create'}>Create organization</Button>
      {saveError && <p className="text-sm text-destructive sm:col-span-3" role="alert">{saveError}</p>}
    </form>

    <div role="group" aria-label="Show organizations" className="flex flex-wrap gap-2">
      {(['active', 'blocked', 'archived', 'all'] as const).map((s) => (
        <Button key={s} size="sm" variant={status === s ? 'default' : 'ghost'} aria-pressed={status === s} onClick={() => { setStatus(s); setOffset(0); }}>
          {statusLabel[s]}{s !== 'all' && data?.counts ? ` (${data.counts[s]})` : ''}
        </Button>
      ))}
    </div>

    {error ? <p className="text-sm text-muted-foreground">{error}</p> : <>
      <Table label="Organizations" rows={rows} columns={columns} loading={loading && !data}
        expand={(o) => <div className="px-4 py-3"><OrphanedProjectsAdmin organization={o} /></div>}
        expandLabel={(o) => `Assign unassigned projects to ${o.name}`}
        empty={<div className="py-8 text-center text-muted-foreground">{status === 'active' ? 'No MentionMoth organizations yet.' : `No ${statusLabel[status].toLowerCase()} organizations.`}</div>} />
      <p className="flex items-center gap-1.5 text-muted-foreground text-xs"><FolderInput className="size-3.5" />Expand a row to assign unassigned projects to that organization. Project plans change capacity only; no billing changes.</p>
    </>}
    {data && (offset > 0 || data.nextOffset != null) && <div className="flex gap-2">
      <Button type="button" size="sm" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - data.pageSize))}>Previous organizations</Button>
      <Button type="button" size="sm" disabled={data.nextOffset == null} onClick={() => { if (data.nextOffset != null) setOffset(data.nextOffset); }}>Next organizations</Button>
    </div>}

    {confirm && <StatusDialog {...confirm} busy={busy === 'status'} onClose={() => setConfirm(null)} onConfirm={(reason) =>
      run('status', () => api(endpoint + '/status', { body: { organizationId: confirm.org.id, action: confirm.action, ...(reason ? { reason } : {}) } }),
        `${confirm.org.name} ${{ block: 'blocked', unblock: 'unblocked', archive: 'archived', unarchive: 'restored' }[confirm.action]}`)
        .then((r) => { if (r) { setConfirm(null); void reload(); } })} />}
  </section>;
}

function StatusDialog({ org, action, busy, onClose, onConfirm }: { org: Organization; action: Action; busy: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const copy = {
    block: { title: `Block ${org.name}?`, button: 'Block organization', danger: true,
      body: `Its ${org.member_count} ${org.member_count === 1 ? 'member loses' : 'members lose'} access to its projects and its scheduled runs stop. They still see the organization, marked as blocked. You can unblock it at any time; nothing is deleted.` },
    unblock: { title: `Unblock ${org.name}?`, button: 'Unblock organization', danger: false,
      body: 'Its members get their access back and scheduled runs resume on their next slot.' },
    archive: { title: `Archive ${org.name}?`, button: 'Archive organization', danger: true,
      body: `It disappears from its members’ organization lists, they lose access to its ${org.project_count} active ${org.project_count === 1 ? 'project' : 'projects'}, and scheduled runs stop. Projects, answers and billing records are kept, and you can unarchive it from the Archived filter.` },
    unarchive: { title: `Unarchive ${org.name}?`, button: 'Unarchive organization', danger: false,
      body: 'It reappears for its members and scheduled runs resume, unless it is also blocked.' },
  }[action];
  return <Modal open onClose={onClose} title={copy.title} footer={<>
    <Button variant="ghost" onClick={onClose}>Cancel</Button>
    <Button variant={copy.danger ? 'danger' : 'primary'} loading={busy} onClick={() => onConfirm(reason.trim())}>{copy.button}</Button>
  </>}>
    <div className="grid gap-3 text-sm">
      <p>{copy.body}</p>
      {action === 'block' && <Field label="Reason (optional)" hint="Shown to admins only.">
        <Input aria-label="Reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Unpaid invoice" />
      </Field>}
    </div>
  </Modal>;
}
