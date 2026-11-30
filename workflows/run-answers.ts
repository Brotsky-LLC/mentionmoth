// Durable run execution with Vercel Workflow. Each answer is its own step, so a run of any size never depends on one
// function staying alive (Vercel stops a function after its max duration). A step that crashes is retried by Workflow;
// executeResponse skips answers that are no longer pending, so a retry never asks or bills the same answer twice.
// Started from the route handlers (app/api/[...path]/route.ts, app/api/cron/route.ts) through lib/runner.launch().

export async function runAnswers(runId: number, ids: number[], concurrency: number) {
  'use workflow';
  const size = Math.max(1, concurrency || 4);
  for (let i = 0; i < ids.length; i += size) {
    await Promise.all(ids.slice(i, i + size).map((id) => answerStep(id)));
  }
  const closed = await finishStep(runId);
  return { runId, answers: ids.length, closed };
}

async function answerStep(responseId: number) {
  'use step';
  const runner = await import('../lib/runner');
  return runner.executeResponse(responseId);
}

async function finishStep(runId: number) {
  'use step';
  const runner = await import('../lib/runner');
  return runner.finishRunIfDone(runId);
}
