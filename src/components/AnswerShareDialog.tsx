import { useState } from 'react';
import { Copy, ExternalLink, Globe, LockKeyhole } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { copy } from '../lib/format';
import { href } from '../lib/router';
import { Button, ErrorBox, LinkButton, Loading, Modal, useAction, useToast } from './ui';

type ShareState = {
  visibility: 'private' | 'anyone';
  canManage: boolean;
  canPublish: boolean;
  token?: string;
  includesProjectContext?: boolean;
};

export function AnswerShareDialog({ projectId, answerId, onClose }: { projectId: string; answerId: string; onClose: () => void }) {
  const endpoint = `/projects/${encodeURIComponent(projectId)}/answers/${encodeURIComponent(answerId)}/share`;
  const { data, setData, error, loading } = useApi<ShareState>(endpoint);
  const [confirm, setConfirm] = useState<'publish' | 'revoke' | 'context' | null>(null);
  const [includeProjectContext, setIncludeProjectContext] = useState(false);
  const { busy, run } = useAction();
  const toast = useToast();
  const privateUrl = `${location.origin}/app${href('p', projectId, 'a', answerId)}`;
  const publicUrl = data?.token ? `${location.origin}/s/answer/${data.token}` : null;
  const copyLink = async (url: string, title: string) => {
    try { await copy(url); toast({ title }); }
    catch { toast({ title: 'Could not copy automatically. Select and copy the URL.', variant: 'destructive' }); }
  };
  async function publish() {
    const updated = await run('publish', () => api<ShareState>(endpoint, { body: { visibility: 'anyone', confirmed: true, includeProjectContext } }), 'Public link created');
    if (updated) { setData(updated); setConfirm(null); }
  }
  async function updateProjectContext() {
    const next = !data?.includesProjectContext;
    const updated = await run('context', () => api<ShareState>(endpoint, {
      method: 'PATCH', body: { token: data?.token, confirmed: true, includeProjectContext: next },
    }), next ? 'Project context added' : 'Project context hidden');
    if (updated) { setData(updated); setConfirm(null); }
  }
  async function revoke() {
    const updated = await run('revoke', () => api<ShareState>(endpoint, { method: 'DELETE', body: { token: data?.token } }), 'Public link revoked');
    if (updated) { setData(updated); setConfirm(null); }
  }
  return (
    <Modal open onClose={onClose} title="Share this answer" wide>
      {loading && !data ? <Loading label="Loading sharing settings…" /> : error && !data ? <ErrorBox error={error} /> : data && (
        <div className="space-y-4">
          <div className="rounded-lg border p-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><LockKeyhole className="size-4" /> Private link</h3>
            <p className="mb-2 text-sm text-muted-foreground">For people who already have access to this project. Sign-in required.</p>
            <ShareUrl label="Private answer link" url={privateUrl} onCopy={() => copyLink(privateUrl, 'Private link copied')} />
          </div>

          <div className="rounded-lg border p-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Globe className="size-4" /> Anyone with the link</h3>
            {data.visibility === 'private' ? (
              <>
                <p className="mb-2 text-sm text-muted-foreground">Off. No public link exists for this answer.</p>
                {!data.canManage ? <p className="text-sm text-muted-foreground">An admin can turn on public sharing.</p>
                  : !data.canPublish ? <p className="text-sm text-muted-foreground">Only completed answers with text can be shared.</p>
                    : confirm !== 'publish' && <Button size="sm" onClick={() => setConfirm('publish')}>Create public link</Button>}
                {confirm === 'publish' && (
                  <div className="space-y-2" aria-live="polite">
                    <p className="text-sm">Anyone who gets this link can read a snapshot of the question, model name, and answer text without signing in. No other answers or internal scoring are included. Review the question and answer for anything sensitive before sharing. The link stays active until revoked or the answer is deleted.</p>
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={includeProjectContext} onChange={(event) => setIncludeProjectContext(event.target.checked)} />
                      Show the project name, website, and whether the answer mentions it. This also adds a copy-only Debug with AI button.
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="primary" loading={busy === 'publish'} onClick={publish}>Publish to anyone with the link</Button>
                      <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setConfirm(null)}>Cancel</Button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <p className="mb-2 text-sm text-muted-foreground">On. Anyone with this link can read the published snapshot without signing in.</p>
                {publicUrl ? <>
                  <ShareUrl label="Public answer link" url={publicUrl} onCopy={() => copyLink(publicUrl, 'Public link copied')} />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <LinkButton href={publicUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-3.5" /> Open public link</LinkButton>
                    {!confirm && <Button size="sm" onClick={() => setConfirm('context')}>{data.includesProjectContext ? 'Hide project context' : 'Add project context'}</Button>}
                    {!confirm && <Button size="sm" variant="danger" onClick={() => setConfirm('revoke')}>Revoke public link</Button>}
                  </div>
                </> : <p className="text-sm text-muted-foreground">Only admins can copy or revoke the public link.</p>}
                {confirm === 'context' && (
                  <div className="mt-2 space-y-2" aria-live="polite">
                    <p className="text-sm">{data.includesProjectContext
                      ? 'Remove the project name, website, mention status, and Debug with AI button from this public page. The link and original answer stay the same.'
                      : 'Anyone who has this link will see the project name, website, and whether the answer mentions it, with a copy-only Debug with AI button. The link and original answer stay the same.'}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="primary" loading={busy === 'context'} onClick={updateProjectContext}>{data.includesProjectContext ? 'Hide from this link' : 'Show on this public link'}</Button>
                      <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setConfirm(null)}>Cancel</Button>
                    </div>
                  </div>
                )}
                {confirm === 'revoke' && (
                  <div className="mt-2 space-y-2" aria-live="polite">
                    <p className="text-sm">The public URL will stop working for everyone. The private answer stays available to your team.</p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="danger" loading={busy === 'revoke'} onClick={revoke}>Revoke for everyone</Button>
                      <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setConfirm(null)}>Cancel</Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function ShareUrl({ label, url, onCopy }: { label: string; url: string; onCopy: () => void }) {
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    <input className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1.5 text-xs" aria-label={label} readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
    <Button size="sm" icon={<Copy className="size-3.5" />} onClick={onCopy} aria-label={`Copy ${label.toLowerCase()}`}>Copy</Button>
  </div>;
}
