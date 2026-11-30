import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button, LinkButton, Modal } from './ui';

export function AnalysisExportButton({ projectId }: { projectId?: string }) {
  const [open, setOpen] = useState(false);
  const title = projectId ? 'Export project for AI' : 'Export all projects for AI';
  const url = '/api/analysis-export' + (projectId ? `?project=${encodeURIComponent(projectId)}` : '?scope=all');
  return (
    <>
      <Button icon={<Download className="size-4" />} onClick={() => setOpen(true)}>{title}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} footer={<>
        <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        <LinkButton variant="primary" href={url} download><Download className="size-4" /> Download ZIP</LinkButton>
      </>}>
        <p className="text-sm">Download {projectId ? 'this project’s' : 'all projects’ (including archived projects)'} saved questions, runs, answers, citations, cost data, insights and actions. The ZIP includes a file guide and a starting prompt.</p>
        <p className="mt-3 text-sm text-muted-foreground">API keys and account settings are not included. Prompts, answers and notes can still contain private information. Review the files before sharing them. Nothing is sent to an AI service automatically.</p>
      </Modal>
    </>
  );
}
