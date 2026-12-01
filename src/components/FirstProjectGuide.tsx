'use client';

import { useEffect, useState } from 'react';
import { href } from '../lib/router';
import { onboardingProgress } from '../lib/onboardingProgress';
import { Button } from './ui';

type Inputs = Parameters<typeof onboardingProgress>;

export function FirstProjectGuide({ id, questions, models, runs, onPreview }: {
  id: string; questions: Inputs[0]; models: Inputs[1]; runs: Inputs[2]; onPreview: () => void;
}) {
  const progress = onboardingProgress(questions, models, runs);
  const key = `mm-first-project-complete:${id}`;
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    try { setDismissed(window.localStorage.getItem(key) === '1'); } catch { /* storage is optional */ }
  }, [key]);

  if (progress.report && (dismissed || runs.filter(run => run.status === 'done' && run.completed > run.failed).length > 1)) return null;

  return <section className="my-4 space-y-3 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="first-project-title">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="first-project-title" className="font-semibold">{progress.report ? 'Your first report is ready' : 'Get to your first report'}</h2>
      <p className="text-sm tabular-nums text-muted-foreground">{progress.completed} of 5 setup steps complete</p>
    </div>
    <progress className="block h-2 w-full accent-primary" aria-label="Project setup progress" max={5} value={progress.completed} />
    {progress.report ? <div className="flex flex-wrap items-center gap-3 text-sm">
      <a className="font-medium underline" href={href('p', id, 'reports')}>Open your report</a>
      <Button size="sm" onClick={() => { try { window.localStorage.setItem(key, '1'); } catch {} setDismissed(true); }}>Dismiss setup guide</Button>
    </div> : <>
      <ol className="grid gap-2 text-sm sm:grid-cols-2">
        <li><strong>Project created.</strong> Keep one brand or website per project.</li>
        <li><a className="font-medium underline" href={href('p', id, 'questions')}>{progress.hasQuestions ? 'Review buyer questions' : 'Add buyer questions'}</a>. Start with a few real questions a buyer might ask AI.</li>
        <li><a className="font-medium underline" href="#/models">{progress.hasModels ? 'Review your model selection' : 'Choose models'}</a>. Start with two or three for a small baseline.</li>
        <li>{progress.running ? <a className="font-medium underline" href={href('p', id, 'runs', progress.running.id)}>Follow your first run</a>
          : progress.failed ? <a className="font-medium underline" href={href('p', id, 'runs', progress.failed.id)}>Review and retry the failed run</a>
          : <><Button size="sm" onClick={onPreview} disabled={!progress.hasQuestions || !progress.hasModels}>Preview first run</Button>{' '}Review the estimated check credits or usage before starting.</>}</li>
        <li><strong>Read the report.</strong> Once answers arrive, browse your mentions, citations, and competitors.</li>
      </ol>
      <p className="text-xs text-muted-foreground">This guide never starts a run. In the preview you can compare answers with and without web search. Differences do not prove what a model saw during training.</p>
    </>}
  </section>;
}
