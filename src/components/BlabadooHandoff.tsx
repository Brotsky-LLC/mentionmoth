import { ExternalLink } from 'lucide-react';
import { Button } from './ui';
import { useApp } from '../lib/app';

interface Observation {
  status: string;
  created_at: string;
  model_id: string;
  brand_mentioned: number | boolean | null;
  brand_cited: number | boolean | null;
}

export function questionEvidence(question: string, rows: Observation[]) {
  const observations = rows.filter(row => row.status === 'ok').slice(0, 6);
  const flag = (value: Observation['brand_cited']) => value == null ? 'unknown' : value ? 'yes' : 'no';
  const lines = observations.map(row =>
    [String(row.created_at).slice(0, 40), String(row.model_id).slice(0, 120),
      'brand mentioned ' + flag(row.brand_mentioned), 'brand cited ' + flag(row.brand_cited)].join(' · '));
  return [question.slice(0, 1500), ...lines].join('\n\n');
}

export function BlabadooHandoff({ projectId, question, history }: {
  projectId: string; question: { id: string; text: string }; history: Observation[];
}) {
  const { projectOrganization } = useApp();
  return <form method="post" action="https://www.blabadoo.com/integrations/mentionmoth/receive" target="_blank" rel="noopener">
    {projectOrganization && <input type="hidden" name="organization" value={projectOrganization.slug} />}
    <input type="hidden" name="project" value={projectId} />
    <input type="hidden" name="question" value={question.id} />
    <input type="hidden" name="title" value={question.text.slice(0, 240)} />
    <input type="hidden" name="body" value={questionEvidence(question.text, history)} />
    <Button type="submit" icon={<ExternalLink className="size-4" />} title="Review this question and up to six successful observations in Blabadoo before saving to a brand.">Send to Blabadoo</Button>
  </form>;
}
