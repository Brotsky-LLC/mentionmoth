import { useState } from 'react';
import { useApi } from '../lib/api';
import { useApp } from '../lib/app';
import { RunModal } from '../views/RunModal';
import { Button, Field, Modal, Select } from './ui';

export function ModelWebComparison({ model, onClose }: { model: { id: string; name?: string }; onClose: () => void }) {
  const { projects } = useApp();
  const eligibleProjects = projects.filter((project) => !project.archived_at && project.question_count > 0);
  const [selected, setSelected] = useState(() => eligibleProjects.length === 1 ? eligibleProjects[0].id : '');
  const [requested, setRequested] = useState('');
  const summary = useApi(requested ? `/projects/${encodeURIComponent(requested)}/summary?persona=` : null);
  const requestedProject = summary.data?.project?.id === requested ? summary.data.project : undefined;
  if (requestedProject && !requestedProject.archived_at && eligibleProjects.some((project) => project.id === requested)) {
    return <RunModal open project={summary.data} comparisonModelId={model.id} onClose={onClose} onStarted={onClose} />;
  }

  return (
    <Modal open onClose={onClose} title="Choose a project for the A/B test"
      footer={<><Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!selected || !eligibleProjects.some((project) => project.id === selected) || !!requested}
          onClick={() => setRequested(selected)}>Review run estimate</Button></>}>
      <p className="mb-4 text-sm text-muted-foreground">
        Compare <strong>{model.name || model.id}</strong> with and without the web tool. Choose a project to see the call count and estimated costs before starting either run.
      </p>
      {eligibleProjects.length ? (
        <Field label="Project">
          {requested ? <p className="text-sm">{eligibleProjects.find((project) => project.id === requested)?.name}</p> : <Select aria-label="Project" value={selected} onChange={(event) => setSelected(event.target.value)}>
            <option value="" disabled>Choose a project…</option>
            {eligibleProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </Select>}
        </Field>
      ) : <p className="text-sm">Add a question to a non-archived project to run a comparison.</p>}
      {requested && !requestedProject && !summary.error && <p role="status" className="text-sm text-muted-foreground">Loading project…</p>}
      {requested && (summary.error || requestedProject?.archived_at) && <div role="alert" className="space-y-2 text-sm text-destructive">
        <p>{requestedProject?.archived_at ? 'This project is now archived.' : summary.error}</p>
        <Button size="sm" onClick={() => setRequested('')}>Choose another project or retry</Button>
      </div>}
    </Modal>
  );
}
