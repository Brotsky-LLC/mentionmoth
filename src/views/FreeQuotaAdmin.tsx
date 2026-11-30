import { useEffect, useState } from 'react';
import { api, useApi } from '../lib/api';
import type { FreeQuota } from '../lib/app';
import { Button, Card, CardHead, Field, Input, useAction } from '../components/ui';

export function FreeQuotaAdmin() {
  const { data, error, reload } = useApi<FreeQuota>('/admin/free-quota');
  return (
    <section id="free-run-allowance" aria-label="Free run allowance" className="mb-6 scroll-mt-20">
      {data ? <QuotaForm policy={data} reload={() => reload(true)} />
        : <Card><CardHead title="Free run allowance" /><p role="status" className="text-sm text-muted-foreground">{error || 'Loading allowance…'}</p></Card>}
    </section>
  );
}

function QuotaForm({ policy, reload }: { policy: FreeQuota; reload: () => void }) {
  const [draft, setDraft] = useState({ defaultLimit: String(policy.defaultLimit), overrideLimit: String(policy.overrideLimit ?? '') });
  const { busy, run } = useAction();
  useEffect(() => setDraft({ defaultLimit: String(policy.defaultLimit), overrideLimit: String(policy.overrideLimit ?? '') }), [policy.defaultLimit, policy.overrideLimit]);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run('quota', () => api('/admin/free-quota', { method: 'PUT', body: {
      defaultLimit: Number(draft.defaultLimit), overrideLimit: draft.overrideLimit === '' ? null : Number(draft.overrideLimit),
    } }), 'Free run allowance saved').then((r) => { if (r) reload(); });
  };
  return (
    <Card>
      <CardHead title="Free run allowance" sub="Platform admins only" />
      <p className="mb-3 text-sm text-muted-foreground">{policy.used} total runs used, {policy.remaining} remaining in this organization. Lifetime usage does not reset.</p>
      <form onSubmit={save}>
        <Field label="Global default, total runs">
          <Input aria-label="Global default, total runs" type="number" min={0} max={1000000} required value={draft.defaultLimit} onChange={(e) => setDraft({ ...draft, defaultLimit: e.target.value })} />
        </Field>
        <Field label="This organization’s override" hint="Blank uses the global default">
          <Input aria-label="Organization override, total runs" type="number" min={0} max={1000000} value={draft.overrideLimit} onChange={(e) => setDraft({ ...draft, overrideLimit: e.target.value })} />
        </Field>
        <Button type="submit" loading={busy === 'quota'}>Save allowance</Button>
      </form>
    </Card>
  );
}

