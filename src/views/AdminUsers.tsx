// /admin: people who use MentionMoth. Admins edit names, grant or block access, and flag admins.
// Data: /api/admin/users (lib/members.js). Rows appear on first sign-in, or when an admin adds someone ahead of time.
import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { Switch } from '@coss/ui/components/switch';
import { api, useApi } from '../lib/api';
import { useLive } from '../lib/realtime';
import { fmtDate } from '../lib/format';
import { Table, type Col } from '../components/Table';
import { AccessPolicyAdmin } from './AccessPolicyAdmin';
import { Button, Check, ErrorBox, Field, Input, Loading, Modal, Pill, Select, useAction } from '../components/ui';

export type Member = {
  email: string; name: string | null; image_url: string | null; admin: boolean; owner: boolean;
  access: 'allowed' | 'blocked' | null; can_sign_in: boolean; by_domain: boolean;
  created_at: string | null; last_seen_at: string | null; added_by: string | null; signed_in: boolean;
  organizations?: { name: string; slug: string; role: 'owner' | 'admin' | 'member' }[];
};
type Row = Member & { id: string };

export const accessLabel = { rule: 'Default access', allowed: 'Allowed', blocked: 'Blocked' } as const;
const enc = encodeURIComponent;
export const personHref = (email: string) => `#/people/${enc(email)}`;

export function AdminUsers({ me }: { me: string }) {
  const { data, error, reload, setData } = useApi<Member[]>('/admin/users');
  useLive('members', null, () => reload(true)); // sign-ins and other admins' edits show up live
  const { busy, run } = useAction();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);

  const rows = useMemo<Row[]>(() => {
    const term = q.trim().toLowerCase();
    return (data || []).filter((m) => !term || m.email.includes(term) || (m.name || '').toLowerCase().includes(term)).map((m) => ({ ...m, id: m.email }));
  }, [data, q]);

  const save = (m: Member, patch: Partial<{ name: string; admin: boolean; access: Member['access'] }>, done: string) =>
    run(`row-${m.email}`, () => api<Member>(`/admin/users/${enc(m.email)}`, { method: 'PUT', body: patch }), done).then((updated) => {
      if (updated) setData((list) => (list || []).map((x) => (x.email === updated.email ? updated : x)));
    });

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;

  const locked = (m: Member) => m.owner || m.email === me;
  const columns: Col<Row>[] = [
    { key: 'name', header: 'Person', sortable: true, render: (_v, m) => (
      <div className="flex min-w-0 items-center gap-3">
        {m.image_url
          ? <img src={m.image_url} alt="" className="size-8 shrink-0 rounded-full" />
          : <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary font-medium text-muted-foreground text-xs" aria-hidden>{(m.name || m.email).slice(0, 1).toUpperCase()}</span>}
        <div className="min-w-0">
          <a href={personHref(m.email)} aria-label={`Open ${m.email}`} onClick={(e) => e.stopPropagation()} className="block truncate font-medium text-foreground no-underline hover:underline">{m.name || <span className="text-muted-foreground">No name</span>}{m.email === me && <span className="text-muted-foreground"> (you)</span>}</a>
          <div className="truncate text-muted-foreground text-xs">{m.email}</div>
        </div>
      </div>
    ) },
    { key: 'can_sign_in', header: 'Access', sortable: true, width: 220, render: (_v, m) => (
      <div className="flex flex-col items-start gap-1" onClick={(e) => e.stopPropagation()}>
        {m.owner ? <Pill tone="ok">Always (owner)</Pill> : (
          <Select size="sm" aria-label={`Access for ${m.email}`} value={m.access || 'rule'}
            onChange={({ target: { value: v } }) => save(m, { access: v === 'rule' ? null : (v as Member['access']) }, v === 'blocked' ? `Blocked ${m.email}` : `Access updated for ${m.email}`)}>
            {(['rule', 'allowed', 'blocked'] as const).map((k) => (
              <option key={k} value={k} disabled={m.email === me && k === 'blocked'}>{accessLabel[k]}</option>
            ))}
          </Select>
        )}
        <span className={m.can_sign_in ? 'text-success-foreground text-xs' : 'text-destructive-foreground text-xs'}>
          {m.can_sign_in ? 'Can use MentionMoth' : m.access === 'blocked' ? 'Blocked' : 'No access (not covered by default access)'}
        </span>
      </div>
    ) },
    { key: 'admin', header: 'Admin', sortable: true, width: 110, render: (_v, m) => (
      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
        <Switch checked={m.admin} disabled={locked(m) || !m.can_sign_in || busy === `row-${m.email}`} aria-label={`Admin: ${m.email}`}
          onCheckedChange={(v: boolean) => save(m, { admin: v }, v ? `${m.email} is now an admin` : `${m.email} is no longer an admin`)} />
        {m.owner && <Pill tone="ai" title="Set in MM_ADMIN_EMAILS on Vercel"><ShieldCheck className="size-3" />Owner</Pill>}
      </div>
    ) },
    { key: 'organizations', header: 'Organizations', width: 200, render: (_v, m) => (
      m.organizations?.length
        ? <div className="flex flex-wrap gap-1">{m.organizations.map((o) => <Pill key={o.slug} title={`${o.role} in ${o.name}`}>{o.name}</Pill>)}</div>
        : <span className="text-muted-foreground">—</span>
    ) },
    { key: 'last_seen_at', header: 'Last seen', sortable: true, width: 150, render: (v) => (v ? fmtDate(v) : <span className="text-muted-foreground">Never signed in</span>) },
    { key: 'created_at', header: 'Added', sortable: true, width: 150, render: (v, m) => (
      v ? <span title={m.added_by ? `Added by ${m.added_by}` : 'First sign-in'}>{fmtDate(v)}{m.added_by ? <span className="block text-muted-foreground text-xs">by {m.added_by}</span> : null}</span> : '—'
    ) },
    { key: 'email', header: '', width: 96, render: (_v, m) => (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <Button size="sm" variant="ghost" aria-label={`Edit ${m.email}`} disabled={m.owner && !m.signed_in} onClick={() => setEditing(m)}><Pencil className="size-3.5" /></Button>
        <Button size="sm" variant="ghost" aria-label={`Remove ${m.email}`} disabled={locked(m)} onClick={() => setRemoving(m)}><Trash2 className="size-3.5" /></Button>
      </div>
    ) },
  ];

  const admins = data.filter((m) => m.admin).length;
  return (
    <>
      <AccessPolicyAdmin onSaved={() => reload(true)} />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-semibold text-xl tracking-tight">People</h1>
          <p className="text-muted-foreground text-sm">{data.length} {data.length === 1 ? 'person' : 'people'} · {admins} {admins === 1 ? 'admin' : 'admins'}. Admins can open this page and use Prompt this spot.</p>
        </div>
        <div className="flex gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search people" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} className="w-64 ps-8" />
          </div>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add person</Button>
        </div>
      </div>

      <Table label="People" rows={rows} columns={columns} onRowClick={(m) => { location.hash = personHref(m.email); }} initialSort={{ field: 'last_seen_at', order: 'desc' }}
        empty={<div className="py-8 text-center text-muted-foreground">{q ? 'Nobody matches that search.' : 'Nobody yet.'}</div>} />
      <p className="mt-3 text-muted-foreground text-xs">
        Default access (above) decides who gets in by default; Allowed and Blocked override it for one person.
        Owners come from MM_ADMIN_EMAILS on Vercel and can't be changed here. Changes apply within a minute.
      </p>

      {adding && <AddPerson onClose={() => setAdding(false)} onAdded={(m) => { setData((l) => [m, ...(l || [])]); setAdding(false); }} />}
      {editing && <EditPerson m={editing} me={me} onClose={() => setEditing(null)} onSaved={(m) => { setData((l) => (l || []).map((x) => (x.email === m.email ? m : x))); setEditing(null); }} />}
      {removing && (
        <Modal open onClose={() => setRemoving(null)} title={`Remove ${removing.email}?`}
          footer={<>
            <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="danger" loading={busy === 'remove'} onClick={() => run('remove', () => api(`/admin/users/${enc(removing.email)}`, { method: 'DELETE' }), `Removed ${removing.email}`)
              .then((ok) => { if (ok) { setData((l) => (l || []).filter((x) => x.email !== removing.email)); setRemoving(null); } })}>Remove</Button>
          </>}>
          <p className="text-sm">Their admin flag and any Allowed or Blocked setting are deleted. {removing.by_domain
            ? 'They can still sign in through the domain rule, and will show up here again when they do.'
            : "They won't be able to sign in unless you add them again."}</p>
        </Modal>
      )}
    </>
  );
}

function AddPerson({ onClose, onAdded }: { onClose: () => void; onAdded: (m: Member) => void }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [admin, setAdmin] = useState(false);
  const { busy, run } = useAction();
  const submit = () => run('add', () => api<Member>('/admin/users', { body: { email, name, admin, access: 'allowed' } }), `Added ${email.trim().toLowerCase()}`).then((m) => m && onAdded(m));
  return (
    <Modal open onClose={onClose} title="Add person"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy === 'add'} disabled={!email.trim()} onClick={submit}>Add person</Button></>}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Email" hint="They sign in with Google or email using this address. Access: Allowed."><Input aria-label="Email" type="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></Field>
        <Field label="Name"><Input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" /></Field>
        <Check label="Admin" checked={admin} onChange={(e) => setAdmin(e.target.checked)} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function EditPerson({ m, me, onClose, onSaved }: { m: Member; me: string; onClose: () => void; onSaved: (m: Member) => void }) {
  const [name, setName] = useState(m.name || '');
  const [admin, setAdmin] = useState(m.admin);
  const [access, setAccess] = useState<string>(m.access || 'rule');
  const { busy, run } = useAction();
  const self = m.email === me;
  const submit = () => run('save', () => api<Member>(`/admin/users/${enc(m.email)}`, {
    method: 'PUT', body: m.owner ? { name } : { name, admin, access: access === 'rule' ? null : access },
  }), 'Saved').then((x) => x && onSaved(x));
  return (
    <Modal open onClose={onClose} title={`Edit ${m.email}`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy === 'save'} onClick={submit}>Save</Button></>}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Name"><Input aria-label="Name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="No name" /></Field>
        {m.owner ? <p className="text-muted-foreground text-sm">Owners always have access and admin rights (MM_ADMIN_EMAILS on Vercel).</p> : (
          <>
            <Field label="Access" hint={self ? "You can't block yourself." : 'Default access follows the setting at the top of People.'}>
              <Select value={access} onChange={(e) => setAccess(e.target.value)} aria-label="Access">
                <option value="rule">{accessLabel.rule}</option>
                <option value="allowed">{accessLabel.allowed}</option>
                <option value="blocked" disabled={self}>{accessLabel.blocked}</option>
              </Select>
            </Field>
            <Check label="Admin" checked={admin} disabled={self} onChange={(e) => setAdmin(e.target.checked)} />
          </>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
