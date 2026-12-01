'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { href } from '../lib/router';
import { cn } from '../lib/cn';
import { onboardingProgress } from '../lib/onboardingProgress';
import { Button } from './ui';
import { currentBg } from './OrganizationDashboard';

type Inputs = Parameters<typeof onboardingProgress>;
type Step = { key: string; title: string; done: boolean; body: ReactNode };

const linkClass = 'font-medium text-primary underline underline-offset-4';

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

  const runStep = progress.running ? <a className={linkClass} href={href('p', id, 'runs', progress.running.id)}>Follow your first run</a>
    : progress.failed ? <a className={linkClass} href={href('p', id, 'runs', progress.failed.id)}>Review and retry the failed run</a>
    : <span className="flex flex-wrap items-center gap-2"><Button size="sm" variant={progress.hasQuestions && progress.hasModels ? 'primary' : 'default'} onClick={onPreview}
      disabled={!progress.hasQuestions || !progress.hasModels}>Preview first run</Button><span>See the estimated check credits before anything starts.</span></span>;
  const steps: Step[] = [
    { key: 'project', title: 'Project created', done: true, body: 'Keep one brand or website per project.' },
    { key: 'questions', title: 'Buyer questions', done: progress.hasQuestions, body: <><a className={linkClass} href={href('p', id, 'questions')}>{progress.hasQuestions ? 'Review buyer questions' : 'Add buyer questions'}</a>. A few real questions a buyer might ask AI.</> },
    { key: 'models', title: 'Models', done: progress.hasModels, body: <><a className={linkClass} href="#/models">{progress.hasModels ? 'Review your model selection' : 'Choose models'}</a>. Two or three make a small baseline.</> },
    { key: 'run', title: 'First run', done: !!progress.report, body: runStep },
    { key: 'report', title: 'Read the report', done: !!progress.report, body: progress.report ? <a className={linkClass} href={href('p', id, 'reports')}>Open your report</a> : 'Mentions, citations and competitors, once answers arrive.' },
  ];
  const next = steps.find(s => !s.done);

  return <section className="my-4 overflow-hidden rounded-2xl border bg-card" aria-labelledby="first-project-title">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-primary/5 px-4 py-3 sm:px-5">
      <h2 id="first-project-title" className="font-semibold">{progress.report ? 'Your first report is ready' : 'Get to your first report'}</h2>
      <p className="text-sm tabular-nums text-muted-foreground">{progress.completed} of 5 setup steps complete</p>
    </div>
    <progress className="block h-1 w-full accent-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary" aria-label="Project setup progress" max={5} value={progress.completed} />
    {progress.report ? <div className="flex flex-wrap items-center gap-3 p-4 text-sm sm:px-5">
      <a className={linkClass} href={href('p', id, 'reports')}>Open your report</a>
      <Button size="sm" onClick={() => { try { window.localStorage.setItem(key, '1'); } catch {} setDismissed(true); }}>Dismiss setup guide</Button>
    </div> : <>
      <ol className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-5">
        {steps.map((step, i) => {
          const current = next?.key === step.key;
          return <li key={step.key} data-state={step.done ? 'done' : current ? 'current' : 'todo'}
            className={cn('flex items-start gap-3 p-4 text-sm', current ? currentBg : 'bg-card')}>
            <span aria-hidden="true" className={cn('grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular-nums',
              step.done ? 'border-primary bg-primary text-primary-foreground' : current ? 'border-primary text-primary' : 'text-muted-foreground')}>
              {step.done ? <Check className="size-3.5" /> : i + 1}
            </span>
            <span className="min-w-0">
              <strong className="block">{step.title}<span className="sr-only">{step.done ? ' (done)' : current ? ' (next step)' : ''}</span></strong>
              <span className="mt-1 block text-muted-foreground">{step.body}</span>
            </span>
          </li>;
        })}
      </ol>
      <p className="border-t px-4 py-2.5 text-xs text-muted-foreground sm:px-5">This guide never starts a run. In the preview you can compare answers with and without web search. Differences do not prove what a model saw during training.</p>
    </>}
  </section>;
}
