import { useId, useRef, useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import { orgProjectHref, type SidebarOrganization } from '../lib/organizationNavigation';
import { ProjectLimitNotice } from './ProjectLimitNotice';
import { projectLimitReached, type ProjectLimit } from '../lib/projectPlan';
import { Button, Card, CardHead, Check, Modal } from './ui';

export function ProjectTransferCard({ projectId, projectName, source, destinations }: {
  projectId: string;
  projectName: string;
  source: SidebarOrganization;
  destinations: SidebarOrganization[];
}) {
  const labelId = useId();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState<ProjectLimit>();
  const destination = destinations.find(org => org.slug === selected);

  const usage = blocked?.organizationSlug === destination?.slug && blocked ? blocked : destination?.usage;
  const atLimit = projectLimitReached(usage);

  function close() {
    if (submitting.current) return;
    setOpen(false);
    setSelected('');
    setBlocked(undefined);
    setConfirmed(false);
    setError('');
  }

  async function submit() {
    if (!destination || atLimit || !confirmed || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const moved = await api<{ projectId: string; organizationSlug: string }>(`/projects/${encodeURIComponent(projectId)}/transfer`, {
        body: { sourceSlug: source.slug, destinationSlug: destination.slug, confirmed: true },
      });
      if (moved.projectId !== projectId || moved.organizationSlug !== destination.slug) throw new Error('Could not verify the transfer. Reload to check the project’s organization.');
      window.location.assign(orgProjectHref(moved.organizationSlug, moved.projectId, 'settings'));
    } catch (cause) {
      if (cause instanceof ApiError && cause.projectLimit) setBlocked(cause.projectLimit);
      else setError(cause instanceof Error ? cause.message : 'Could not transfer the project. Try again.');
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }

  return <Card className="xl:col-span-2">
    <CardHead title="Project ownership" sub={`Owned by ${source.name}`} />
    {destinations.length ? <>
      <p className="mb-3 text-sm text-muted-foreground">Move this project to another organization you own.</p>
      <Button type="button" icon={<ArrowRightLeft className="size-4" aria-hidden="true" />} onClick={() => setOpen(true)}>Transfer project</Button>
    </> : <p className="text-sm text-muted-foreground">You must own another organization before you can transfer this project.</p>}
    <Modal open={open} onClose={close} title="Transfer project ownership" footer={<>
      <Button type="button" disabled={busy} onClick={close}>Cancel</Button>
      <Button type="button" variant="primary" loading={busy} disabled={!destination || atLimit || !confirmed || busy}
        onClick={() => void submit()}>Confirm transfer</Button>
    </>}>
      <p className="mb-3 break-words text-sm">Move <strong>{projectName}</strong> from <strong>{source.name}</strong>. Its questions, runs, and reports move with it. Source-only members will lose access.</p>
      <label htmlFor={labelId} className="mb-1 block text-sm font-medium">Destination organization</label>
      <select id={labelId} value={selected} disabled={busy}
        className="w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground"
        onChange={event => { setSelected(event.target.value); setBlocked(undefined); setConfirmed(false); setError(''); }}>
        <option value="">Choose an organization</option>
        {destinations.map(org => <option key={org.slug} value={org.slug}>{org.name} ({org.slug})</option>)}
      </select>
      {destination && atLimit && usage && <ProjectLimitNotice className="mt-3" usage={usage} organizationSlug={destination.slug} role={destination.role} />}
      <p className="my-3 text-sm text-muted-foreground">Scheduled runs pause. Existing public links and AI tool access will be revoked, and project-specific API keys cleared. After the move, the destination team can turn its schedule back on and authorized admins can recreate links and AI tool grants and reconnect its own keys. Legacy shared webhooks stay off.</p>
      <Check label="I understand and want to move this project" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy} />
      {error && <p className="mt-3 break-words text-sm text-destructive" role="alert">{error}</p>}
    </Modal>
  </Card>;
}
