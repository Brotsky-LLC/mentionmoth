import { useState } from 'react';
import { api, qs, useApi } from '@mentionmoth/host';
import { Button, Input, Select, useToast } from '@mentionmoth/host';
import { OrganizationDetails } from './OrganizationDetails';

type Mode = 'disabled' | 'sandbox' | 'live';
type Org = { id: string; name: string; slug?: string | null; mode: Mode };
type Setup = { apiKey: boolean; webhookSecret: boolean; prices: boolean };
type Directory = { organizations: Org[]; nextOffset: number | null; configuration: Record<'sandbox' | 'live', Setup> };
const modes = { disabled: 'Off', sandbox: 'Sandbox', live: 'Live' };
const apiPath = '/admin/billing/organizations';
const itemCount = 25;

function OrgRow({ org, expanded, onToggle, onSaved }: { org: Org; expanded: boolean; onToggle: () => void; onSaved: (id: string, mode: Mode) => void }) {
  const toast = useToast();
  const [choice, setChoice] = useState<Mode | null>(null);
  const [saving, setSaving] = useState(false);
  const selected = choice ?? org.mode;

  async function save() {
    setSaving(true);
    try {
      const saved = await api<Pick<Org, 'id' | 'mode'>>(apiPath, { method: 'PUT', body: { orgId: org.id, mode: selected } });
      onSaved(saved.id, saved.mode);
      setChoice(null);
      toast({ title: `${org.name}: ${modes[saved.mode]} billing mode saved` });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Could not save billing mode.', variant: 'destructive' });
    } finally { setSaving(false); }
  }

  return (
    <li className="flex flex-wrap items-center gap-3 border-b py-3 last:border-b-0">
      <div className="min-w-48 flex-1">
        <div className="font-medium">{org.name}</div>
        <div className="break-all text-xs text-muted-foreground">{org.slug ? `${org.slug} · ` : ''}{org.id}</div>
      </div>
      <Select aria-label={`Billing mode for ${org.name}`} value={selected} onChange={(e) => setChoice(e.target.value as Mode)}>
        <option value="disabled">Off</option>
        <option value="sandbox">Sandbox</option>
        <option value="live">Live</option>
      </Select>
      <Button size="sm" aria-label={`Save billing mode for ${org.name}`} onClick={save} loading={saving} disabled={org.mode === selected || saving}>Save</Button>
      <Button type="button" size="sm" variant="ghost" onClick={onToggle} aria-expanded={expanded} aria-label={`${expanded ? 'Hide' : 'View'} details for ${org.name}`}>{expanded ? 'Hide details' : 'Details'}</Button>
      {expanded && <div className="basis-full min-w-0"><OrganizationDetails id={org.id} mode={org.mode} /></div>}
    </li>
  );
}

export function OrgBillingAdmin() {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const { data, loading, error, setData } = useApi<Directory>(apiPath + qs({ q: search, offset }));

  return (
    <section id="organizations" aria-label="Organization billing" className="mb-6 rounded-xl border p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Organizations</h2>
      <p className="mt-1 text-sm text-muted-foreground">Choose a Stripe mode for each Clerk organization. Sandbox allows test checkout for that organization when the sandbox is configured. It never grants spendable credits. Live mode is a saved preference only; live payments aren’t active.</p>
      {data && !error && <div className="my-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
        {(['sandbox', 'live'] as const).map((mode) => {
          const setup = data.configuration[mode];
          if (mode === 'live' && !setup.prices) return <span key={mode}>Live billing unavailable: no live price catalog configured</span>;
          const missing = [!setup.apiKey && 'API key', !setup.webhookSecret && 'webhook secret', !setup.prices && 'versioned subscription price catalog'].filter(Boolean);
          return <span key={mode}>{modes[mode]} config: {missing.length ? `missing or invalid ${missing.join(', ')}` : 'present; not verified with Stripe'}</span>;
        })}
      </div>}
      <form className="my-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); setOffset(0); setSearch(query.trim()); }}>
        <Input aria-label="Search organizations" value={query} maxLength={120} onChange={(e) => setQuery(e.target.value)} placeholder="Organization name, slug, or ID" />
        <Button type="submit" size="sm">Search</Button>
      </form>
      {loading ? <p role="status">Loading organizations…</p>
        : error ? <p role="status" className="text-sm text-muted-foreground">{error}</p>
        : data && <>
          {data.organizations.length ? <ul>{data.organizations.map((org) => <OrgRow key={org.id} org={org} expanded={expanded === org.id} onToggle={() => setExpanded(expanded === org.id ? null : org.id)} onSaved={(id, mode) =>
            setData((current) => current && { ...current, organizations: current.organizations.map((entry) => entry.id === id ? { ...entry, mode } : entry) })
          } />)}</ul> : <p className="text-sm text-muted-foreground">No organizations found.</p>}
          {(offset > 0 || data.nextOffset != null) && <div className="mt-3 flex gap-2">
            <Button size="sm" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - itemCount))}>Previous</Button>
            <Button size="sm" disabled={data.nextOffset == null} onClick={() => { if (data.nextOffset != null) setOffset(data.nextOffset); }}>Next</Button>
          </div>}
        </>}
    </section>
  );
}
