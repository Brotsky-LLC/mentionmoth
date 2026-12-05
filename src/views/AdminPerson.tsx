// /admin#/people/<email>: one person — who they are, their access, and their MentionMoth organizations.
// Data: /api/admin/users/:email (lib/memberOrganizations.js). Admins add them to organizations and change their role there.
import { useMemo, useState } from 'react';
import { ArrowLeft, Building2, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { fmtDate } from '../lib/format';
import { Button, Card, CardHead, ErrorBox, Loading, Modal, Notice, Pill, Select, useAction } from '../components/ui';
import { accessLabel, EditPerson, type Member } from './AdminUsers';
import { Table, type Col } from '../components/Table';

type Role = 'owner' | 'admin' | 'member';
type Membership = { id: string; name: string; slug: string; role: Role; created_at: string };
type Person = Omit<Member, 'organizations'> & {
  can_join_organizations: boolean;
  memberships: Membership[];
  all_organizations: { id: string; name: string; slug: string }[];
};

const enc = encodeURIComponent;
const roleLabel: Record<Role, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };
const roleHint: Record<Role, string> = {
  owner: 'Full control, including the team and billing',
  admin: 'Manages projects and invites people',
  member: 'Uses the organization’s projects',
};

export function AdminPerson({ email, me }: { email: string; me: string }) {
  const { data: person, error, setData } = useApi<Person>(`/admin/users/${enc(email)}`);
  const { busy, run } = useAction();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState<Membership | null>(null);
  const [orgId, setOrgId] = useState('');
  const [role, setRole] = useState<Role>('member');

  const available = useMemo(() => (person?.all_organizations || []).filter((o) => !person?.memberships.some((m) => m.id === o.id)), [person]);

  if (error) return <><BackLink /><ErrorBox error={error} /></>;
  if (!person) return <Loading />;

  const setMembership = (organizationId: string, nextRole: Role, done: string) =>
    run(`org-${organizationId}`, () => api<Person>(`/admin/users/${enc(person.email)}/organizations/${organizationId}`, { method: 'PUT', body: { role: nextRole } }), done)
      .then((p) => { if (p) setData(p); return p; });

  const add = () => {
    const org = available.find((o) => o.id === orgId);
    if (!org) return;
    setMembership(org.id, role, `Added ${person.email} to ${org.name} as ${roleLabel[role].toLowerCase()}`).then((p) => { if (p) { setOrgId(''); setRole('member'); } });
  };

  return (
    <div className="grid gap-5">
      <BackLink />

      <header className="flex flex-wrap items-center gap-4">
        {person.image_url
          ? <img src={person.image_url} alt="" className="size-14 shrink-0 rounded-full" />
          : <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-secondary font-semibold text-lg text-muted-foreground">{(person.name || person.email).slice(0, 1).toUpperCase()}</span>}
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold text-xl tracking-tight">{person.name || person.email}{person.email === me && <span className="font-normal text-muted-foreground"> (you)</span>}</h1>
          <p className="truncate text-muted-foreground text-sm">{person.email}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {person.owner && <Pill tone="ai" title="Set in MM_ADMIN_EMAILS on Vercel"><ShieldCheck className="size-3" />Owner</Pill>}
            {person.admin && !person.owner && <Pill tone="info">Admin</Pill>}
            <Pill tone={person.can_sign_in ? 'ok' : 'err'}>{person.can_sign_in ? 'Can use MentionMoth' : person.access === 'blocked' ? 'Blocked' : 'No access'}</Pill>
          </div>
        </div>
        <Button icon={<Pencil className="size-4" />} disabled={person.owner && !person.signed_in} onClick={() => setEditing(true)}>Edit</Button>
      </header>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Fact label="Access">{person.owner ? 'Always (owner)' : accessLabel[person.access || 'rule']}</Fact>
        <Fact label="Admin">{person.admin ? 'Yes' : 'No'}</Fact>
        <Fact label="Last seen">{person.last_seen_at ? fmtDate(person.last_seen_at) : 'Never signed in'}</Fact>
        <Fact label="Added">{person.created_at ? <>{fmtDate(person.created_at)}<span className="block text-muted-foreground text-xs">{person.added_by ? `by ${person.added_by}` : 'on first sign-in'}</span></> : '—'}</Fact>
      </dl>

      <Card aria-labelledby="person-organizations" role="region">
        <CardHead title={<span id="person-organizations">Organizations</span>}
          sub={`${person.memberships.length} ${person.memberships.length === 1 ? 'organization' : 'organizations'}`} />

        <Table label={`Organizations for ${person.email}`} rows={person.memberships} columns={[
          { key: 'name', header: 'Organization', sortable: true, render: (_v, m) => <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-secondary text-muted-foreground"><Building2 className="size-4" /></span>
            <div className="min-w-0"><div className="truncate font-medium">{m.name}</div><div className="truncate text-muted-foreground text-xs">{m.slug}</div></div>
          </div> },
          { key: 'created_at', header: 'Joined', sortable: true, width: 130, render: (v) => fmtDate(String(v)) },
          { key: 'role', header: 'Role', sortable: true, width: 150, render: (_v, m) => <div onClick={(e) => e.stopPropagation()}>
            <Select size="sm" aria-label={`Role in ${m.name}`} value={m.role}
              onChange={(e) => setMembership(m.id, e.target.value as Role, `${person.email} is now ${roleLabel[e.target.value as Role].toLowerCase()} in ${m.name}`)}>
              {(Object.keys(roleLabel) as Role[]).map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
            </Select>
          </div> },
          { key: 'id', header: '', width: 60, render: (_v, m) => <Button size="sm" variant="ghost" aria-label={`Remove from ${m.name}`} loading={busy === `remove-${m.id}`} onClick={() => setRemoving(m)}><Trash2 className="size-3.5" /></Button> },
        ] satisfies Col<Membership>[]} empty={<div className="py-6 text-center text-muted-foreground text-sm">Not in any organization yet.</div>} />

        <div className="mt-4 border-t pt-4">
          <h3 className="mb-2 font-medium text-sm">Add to an organization</h3>
          {!person.can_join_organizations ? (
            <Notice tone="info">{person.email} needs to sign in to MentionMoth once before you can add them to an organization.</Notice>
          ) : !person.all_organizations.length ? (
            <p className="text-muted-foreground text-sm">No organizations exist yet. <a href="#/organizations">Create one under Organizations</a>.</p>
          ) : !available.length ? (
            <p className="text-muted-foreground text-sm">They’re already in every organization.</p>
          ) : (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
              <label className="grid gap-1 text-sm">
                <span className="text-muted-foreground text-xs">Organization</span>
                <Select aria-label="Organization" value={orgId} onChange={(e) => setOrgId(e.target.value)} className="min-w-56">
                  <option value="" disabled>Choose an organization…</option>
                  {available.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.slug})</option>)}
                </Select>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="text-muted-foreground text-xs">Role</span>
                <Select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                  {(Object.keys(roleLabel) as Role[]).map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
                </Select>
              </label>
              <Button type="submit" variant="primary" icon={<Plus className="size-4" />} disabled={!orgId} loading={!!orgId && busy === `org-${orgId}`}>Add to organization</Button>
              <p className="basis-full text-muted-foreground text-xs">{roleHint[role]}. They get access right away; no invitation email is sent.</p>
            </form>
          )}
        </div>
      </Card>

      {editing && <EditPerson m={person} me={me} onClose={() => setEditing(false)} onSaved={(m) => { setData((p) => (p ? { ...p, ...m, organizations: undefined } as Person : p)); setEditing(false); }} />}
      {removing && (
        <Modal open onClose={() => setRemoving(null)} title={`Remove from ${removing.name}?`}
          footer={<>
            <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="danger" loading={busy === `remove-${removing.id}`} onClick={() => run(`remove-${removing.id}`,
              () => api<Person>(`/admin/users/${enc(person.email)}/organizations/${removing.id}`, { method: 'DELETE' }), `Removed ${person.email} from ${removing.name}`)
              .then((p) => { if (p) { setData(p); setRemoving(null); } })}>Remove</Button>
          </>}>
          <p className="text-sm">{person.email} loses access to {removing.name}’s projects. The projects stay with the organization.</p>
        </Modal>
      )}
    </div>
  );
}

function BackLink() {
  return <a href="#/people" className="inline-flex w-fit items-center gap-1.5 text-muted-foreground text-sm no-underline hover:text-foreground"><ArrowLeft className="size-4" />All people</a>;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="mt-1 font-medium text-sm">{children}</dd>
    </div>
  );
}
