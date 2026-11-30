import { useState } from 'react';
import { ArrowLeft, Copy, Link2, Printer } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { href } from '../lib/router';
import { ago, copy, fmtDay } from '../lib/format';
import { ReportDocument, type ReportData } from '../components/ReportDocument';
import { Button, ErrorBox, Field, Input, Loading, Modal, Pill, Select, useAction, useToast } from '../components/ui';

type Share = { id: string; token: string; label: string; created_by: string | null; created_at: string; expires_at: string | null; revoked_at: string | null; last_viewed_at: string | null; views: number; active: boolean };
export const shareUrl = (token: string) => `${location.origin}/r/${token}`;

// Shareable / printable report (#15): print to PDF from the browser, or share a public read-only link.
export function ShareReport({ id }: { id: string }) {
  const r = useApi<ReportData>(`/projects/${id}/report`);
  const [sharing, setSharing] = useState(false);
  if (r.error) return <ErrorBox error={r.error} />;
  if (!r.data) return <Loading />;
  return (
    <div className="mx-auto max-w-[900px]">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <a href={href('p', id)} className="inline-flex items-center gap-1 no-underline"><ArrowLeft className="size-4" /> Back</a>
        <div className="flex gap-2">
          <Button icon={<Link2 className="size-4" />} onClick={() => setSharing(true)}>Share link</Button>
          <Button variant="primary" icon={<Printer className="size-4" />} onClick={() => window.print()}>Print / Save as PDF</Button>
        </div>
      </div>
      <p className="no-print mb-3 text-xs text-muted-foreground">Page one is the summary. After it come the answer matrix and one evidence page per AI answer, in this view, the PDF and share links.</p>
      <ReportDocument data={r.data} />
      <ShareLinks id={id} open={sharing} onClose={() => setSharing(false)} />
    </div>
  );
}

function ShareLinks({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const shares = useApi<Share[]>(open ? `/projects/${id}/shares` : null);
  const [label, setLabel] = useState('');
  const [days, setDays] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const { busy, run } = useAction();
  const toast = useToast();
  const copyLink = async (s: Share) => {
    try { await copy(shareUrl(s.token)); toast({ title: 'Link copied' }); } catch { toast({ title: 'Copy failed: select the link and copy it', variant: 'destructive' }); }
  };
  const create = () => run('create', async () => {
    const s = await api<Share>(`/projects/${id}/shares`, { body: { label, days: days ? Number(days) : null } });
    setLabel(''); setDays('');
    await shares.reload(true);
    await copyLink(s);
  });
  const revoke = (s: Share) => run(`revoke-${s.id}`, async () => {
    await api(`/projects/${id}/shares/${s.id}`, { method: 'DELETE' });
    setConfirming(null);
    await shares.reload(true);
  }, 'Link revoked');
  const list = shares.data || [];
  return (
    <Modal open={open} onClose={onClose} title="Share this report" wide>
      <p className="mb-4 text-sm text-muted-foreground">
        Anyone with a link can view this report, including its evidence pages with every AI answer and its sources, without signing in. The shared report updates as runs finish and never includes your prompts, facts, keys or settings. Revoke a link to turn it off.
      </p>
      <div className="mb-5 grid grid-cols-[1fr_160px_auto] items-end gap-2 max-sm:grid-cols-1">
        <Field label="Label (only you see this)"><Input value={label} maxLength={100} placeholder="e.g. Acme leadership team" onChange={(e) => setLabel(e.target.value)} /></Field>
        <Field label="Expires">
          <Select value={days} onChange={(e) => setDays(e.target.value)} aria-label="Expires">
            <option value="">Never</option>
            <option value="7">In 7 days</option>
            <option value="30">In 30 days</option>
            <option value="90">In 90 days</option>
          </Select>
        </Field>
        <Button variant="primary" icon={<Link2 className="size-4" />} loading={busy === 'create'} onClick={create}>Create link</Button>
      </div>
      {shares.error && <ErrorBox error={shares.error} />}
      {shares.loading && !shares.data ? <Loading /> : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">No links yet.</p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="share-links">
          {list.map((s) => (
            <li key={s.id} className={s.active ? 'rounded-lg border border-border p-3' : 'rounded-lg border border-border p-3 opacity-60'}>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{s.label || 'Untitled link'}</span>
                {!s.active && <Pill>{s.revoked_at ? 'revoked' : 'expired'}</Pill>}
                <span className="text-muted-foreground">
                  Created {fmtDay(s.created_at)}{s.created_by && s.created_by !== 'local' ? ` by ${s.created_by}` : ''}
                  {' · '}{s.views ? `${s.views} view${s.views === 1 ? '' : 's'}, last ${ago(s.last_viewed_at)}` : 'not opened yet'}
                  {s.active && s.expires_at ? ` · expires ${fmtDay(s.expires_at)}` : ''}
                </span>
              </div>
              {s.active && (
                <div className="flex flex-wrap gap-2">
                  <Input readOnly value={shareUrl(s.token)} className="min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} aria-label="Share link" />
                  <Button icon={<Copy className="size-4" />} onClick={() => copyLink(s)}>Copy</Button>
                  {confirming === s.id ? (
                    <>
                      <Button variant="danger" loading={busy === `revoke-${s.id}`} onClick={() => revoke(s)}>Revoke for everyone</Button>
                      <Button variant="ghost" onClick={() => setConfirming(null)}>Keep</Button>
                    </>
                  ) : <Button variant="ghost" onClick={() => setConfirming(s.id)}>Revoke</Button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
