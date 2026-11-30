import { runReference } from '../../lib/runLabels';
// Evidence pages: the report's page one is backed by one page per AI answer (src/components/ReportAnswers.tsx).

export type Citation = { url: string; title: string };
export type EvidenceAnswer = {
  id: string; content: string | null; resolved_model?: string | null; sample_idx?: number | null; created_at?: string | null;
  run_number?: number | null; web_search?: number | null;
  brand_mentioned?: boolean; brand_position?: number | null; recommended?: boolean | null; brand_cited?: boolean;
  inaccurate?: boolean; competitors?: string[]; citations?: Citation[];
};
export type Model = { id: string; name: string };
export type Cell = { mentions: number; samples: number; position: number | null; cited: boolean; inaccurate: boolean; competitors: string[]; answers: EvidenceAnswer[] };
export type ReportAppendix = { models: Model[]; questions: { id: string; text: string; cells: (Cell | null)[] }[] };

export type EvidencePage = { key: string; number: number; question: string; model: Model; answer: EvidenceAnswer };

/** Every answer in the report, in reading order (question, then assistant, then sample), numbered from 1. */
export function evidencePages({ models, questions }: ReportAppendix): EvidencePage[] {
  const pages: EvidencePage[] = [];
  for (const q of questions) {
    q.cells.forEach((c, i) => {
      const model = models[i];
      if (!c || !model) return;
      for (const answer of c.answers) pages.push({ key: `${q.id}|${model.id}|${answer.id}`, number: pages.length + 1, question: q.text, model, answer });
    });
  }
  return pages;
}

export type Tone = 'hit' | 'miss' | 'neutral';
export type Verdict = { label: string; value: string; tone: Tone };

/** The findings at the top of an evidence page: was the brand named, recommended, and cited as a source. */
export function answerVerdicts(a: EvidenceAnswer): Verdict[] {
  return [
    { label: 'Brand named', value: a.brand_mentioned ? (a.brand_position ? `Yes, #${a.brand_position} in the list` : 'Yes') : 'No', tone: a.brand_mentioned ? 'hit' : 'miss' },
    { label: 'Recommended', value: a.recommended == null ? 'Not judged' : a.recommended ? 'Yes' : 'No', tone: a.recommended == null ? 'neutral' : a.recommended ? 'hit' : 'miss' },
    { label: 'Cited as source', value: a.brand_cited ? 'Yes' : 'No', tone: a.brand_cited ? 'hit' : 'miss' },
  ];
}

/** The small print under an evidence page's question: which model answered, when, and how. */
export function answerMeta(a: EvidenceAnswer, model: Model, when: (iso: string) => string): string {
  return [
    a.resolved_model && a.resolved_model !== model.name ? a.resolved_model : null,
    a.run_number != null ? runReference(a.run_number) : null,
    a.sample_idx != null ? `Sample ${a.sample_idx + 1}` : null,
    a.created_at ? when(a.created_at) : null,
    a.web_search != null ? `Web search ${a.web_search ? 'on' : 'off'}` : null,
  ].filter(Boolean).join(' · ');
}

/** A followable link to the project's own site from its target domain ("prlane.com", "https://x.io/path"), or null. */
export function siteUrl(domain: string | null | undefined): string | null {
  const d = String(domain ?? '').trim();
  if (!d || /\s/.test(d)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(d) ? d : `https://${d}`);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    return u.href;
  } catch { return null; }
}
