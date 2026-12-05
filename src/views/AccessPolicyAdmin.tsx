// /admin → People: default access, i.e. who may use MentionMoth without being added one by one.
// Data: /api/admin/access-policy (lib/accessPolicy.js). Allowed and Blocked on a person override it.
import { useEffect, useState } from 'react';
import { Globe, Lock, Users } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { cn } from '../lib/cn';
import { Button, ErrorBox, Pill, useAction } from '../components/ui';

type Mode = 'list' | 'invite_only' | 'anyone';
type Policy = { mode: Mode; entries: string[]; source: 'admin' | 'environment'; environment: string[] };

const modes: { mode: Mode; title: string; body: string; icon: typeof Users }[] = [
  { mode: 'list', title: 'Approved emails and domains', body: 'Anyone whose verified email, or email domain, is on the list below.', icon: Users },
  { mode: 'invite_only', title: 'Invite only', body: 'Only people you add here as Allowed, and people who accept an organization invite.', icon: Lock },
  { mode: 'anyone', title: 'Anyone', body: 'Anyone who signs in with a verified email. Use with care: they can use MentionMoth right away.', icon: Globe },
];

export function AccessPolicyAdmin({ onSaved }: { onSaved?: () => void }) {
  const { data, error, setData } = useApi<Policy>('/admin/access-policy');
  const [mode, setMode] = useState<Mode>('list');
  const [entries, setEntries] = useState('');
  const { busy, run } = useAction();
  useEffect(() => { if (data) { setMode(data.mode); setEntries(data.entries.join('\n')); } }, [data]);

  if (error) return <ErrorBox error={error} />;
  if (!data) return null;
  const list = entries.split(/[\s,]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const dirty = mode !== data.mode || list.join(',') !== data.entries.join(',');
  const save = () => run('policy', () => api<Omit<Policy, 'environment'>>('/admin/access-policy', { method: 'PUT', body: { mode, entries: list } }), 'Default access saved')
    .then((p) => { if (p) { setData({ ...data, ...p }); onSaved?.(); } });

  return (
    <section aria-labelledby="default-access-title" className="mb-6 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="default-access-title" className="font-semibold text-base">Default access</h2>
        {data.source === 'environment' && <Pill title="Until you save here, the list comes from MM_ALLOWED_EMAILS on Vercel">From MM_ALLOWED_EMAILS</Pill>}
      </div>
      <p className="mt-1 text-muted-foreground text-sm">Who can use MentionMoth without being added one by one. Allowed and Blocked on a person below always win, and owners (MM_ADMIN_EMAILS) always get in.</p>
      <div role="radiogroup" aria-label="Default access" className="mt-3 grid gap-2 md:grid-cols-3">
        {modes.map(({ mode: m, title, body, icon: Icon }) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
            className={cn('rounded-lg border p-3 text-left transition-colors', mode === m ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-accent/40')}>
            <span className="flex items-center gap-2 font-medium text-sm"><Icon className="size-4" />{title}</span>
            <span className="mt-1 block text-muted-foreground text-xs">{body}</span>
          </button>
        ))}
      </div>
      {mode === 'list' && <label className="mt-3 grid gap-1 text-sm">
        <span className="font-medium">Emails and domains</span>
        <textarea aria-label="Approved emails and domains" rows={3} value={entries} onChange={(e) => setEntries(e.target.value)}
          placeholder={'@brotskydesigns.com\nfriend@example.com'}
          className="min-h-20 rounded-md border border-input bg-background px-3 py-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <span className="text-muted-foreground text-xs">One per line (or comma-separated). Start a domain with @, like @company.com.</span>
      </label>}
      {mode === 'anyone' && data.mode !== 'anyone' && <p className="mt-3 rounded-md bg-warning/10 px-3 py-2 text-sm" role="note">Anyone with a verified email will be able to sign in and create projects as soon as you save.</p>}
      <div className="mt-3 flex items-center gap-2">
        <Button variant="primary" size="sm" disabled={!dirty || (mode === 'list' && !list.length)} loading={busy === 'policy'} onClick={save}>Save default access</Button>
        {dirty && <Button variant="ghost" size="sm" onClick={() => { setMode(data.mode); setEntries(data.entries.join('\n')); }}>Discard changes</Button>}
        <span className="text-muted-foreground text-xs">Applies within a minute.</span>
      </div>
    </section>
  );
}
