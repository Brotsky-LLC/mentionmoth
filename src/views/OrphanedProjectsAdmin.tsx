import { useState } from 'react';
import { api, qs, useApi } from '../lib/api';
import { Button } from '../components/ui';

type Organization = { id: string; name: string };
type OrphanPage = { projects: { id: string; name: string; target_domain: string; archived_at: string | null }[]; nextAfter: number | null };
const endpoint = '/admin/orphaned-projects';

export function OrphanedProjectsAdmin({ organization }: { organization: Organization }) {
  const [after, setAfter] = useState(0);
  const { data, loading, error, reload } = useApi<OrphanPage>(endpoint + qs({ after }));
  const [chosen, select] = useState<string[]>([]);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [saveError, setSaveError] = useState('');

  const showPage = (cursor: number) => {
    select([]);
    setReview(false);
    setSaveError('');
    if (cursor === after) void reload();
    else setAfter(cursor);
  };

  async function assign() {
    if (!review || !chosen.length || busy) return;
    setBusy(true);
    setSaveError('');
    setMessage('');
    try {
      const result = await api<{ assigned: number; organization: Organization }>(endpoint, {
        body: { organizationId: organization.id, projectIds: chosen },
      });
      setMessage(`Assigned ${result.assigned} ${result.assigned === 1 ? 'project' : 'projects'} to ${result.organization.name}.`);
      showPage(0);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Could not assign projects.');
      setReview(false);
      select([]);
      await reload();
    } finally {
      setBusy(false);
    }
  }

  return <section className="mt-3 rounded-lg border p-3" aria-label={`Assign unassigned projects to ${organization.name}`}>
    <h3 className="font-medium">Assign projects to {organization.name}</h3>
    <p className="my-2 text-sm text-muted-foreground">Only unassigned projects are listed, including archived projects. Their history and settings are preserved.</p>
    {message && <p className="my-2 text-sm" role="status">{message}</p>}
    {saveError && <p className="my-2 text-sm text-destructive" role="alert">{saveError}</p>}
    {loading ? <p role="status" className="text-sm">Loading unassigned projects…</p>
      : error ? <p role="alert" className="text-sm text-destructive">{error}</p>
        : data && <>
          {data.projects.length === 0 ? <p className="text-sm text-muted-foreground">No unassigned projects on this page.</p>
            : <fieldset className="mb-3 grid gap-1" disabled={busy || review}>
              <legend className="sr-only">Unassigned projects</legend>
              {data.projects.map((project) => <label className="flex min-w-0 items-start gap-2 rounded px-1 py-1 text-sm hover:bg-muted" key={project.id}>
                <input className="mt-0.5" type="checkbox" checked={chosen.includes(project.id)}
                  onChange={(event) => select((ids) => event.target.checked ? [...ids, project.id] : ids.filter((id) => id !== project.id))} />
                <span className="break-words">{project.name}{project.target_domain && <span className="text-muted-foreground"> · {project.target_domain}</span>}
                  {project.archived_at && <span className="text-muted-foreground"> · Archived</span>}</span>
              </label>)}
            </fieldset>}
          {review ? <div className="flex flex-wrap items-center gap-2">
            <p className="w-full text-sm">Assign {chosen.length} {chosen.length === 1 ? 'project' : 'projects'} to <strong>{organization.name}</strong>?</p>
            <Button size="sm" type="button" loading={busy} onClick={() => void assign()}>Confirm assignment</Button>
            <Button size="sm" type="button" disabled={busy} onClick={() => setReview(false)}>Cancel</Button>
          </div> : <div className="flex flex-wrap gap-2">
            {!!data.projects.length && <Button size="sm" type="button" disabled={!chosen.length || busy} onClick={() => setReview(true)}>Review assignment</Button>}
            {after > 0 && <Button size="sm" type="button" disabled={busy} onClick={() => showPage(0)}>First projects</Button>}
            {data.nextAfter !== null && <Button size="sm" type="button" disabled={busy} onClick={() => showPage(data.nextAfter!)}>Next projects</Button>}
          </div>}
        </>}
  </section>;
}
