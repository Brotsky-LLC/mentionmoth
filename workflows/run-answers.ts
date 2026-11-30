// Durable run execution with Vercel Workflow. Models run in parallel lanes; each answer is its own step, so a run of any size never depends on one
// function staying alive (Vercel stops a function after its max duration). A step that crashes is retried by Workflow;
// executeResponse skips answers that are no longer pending, so a retry never asks or bills the same answer twice.
// Started from the route handlers (app/api/[...path]/route.ts, app/api/cron/route.ts) through lib/runner.launch().

/**
 * lanes: one list of answer ids per model (lib/runner.planLanes). Each lane asks `perLane` answers at a time, and all
 * lanes run side by side, so a slow model doesn't hold up the rest. (Runs started before lanes existed passed a
 * flat id list: that's treated as a single lane.)
 */
type RunId = string | number;

export async function runAnswers(runId: RunId | RunId[], lanes: number[][] | number[], perLane: number) {
  'use workflow';
  const size = Math.max(1, perLane || 4);
  const list: number[][] = Array.isArray(lanes[0]) ? (lanes as number[][]) : [lanes as number[]];
  await Promise.all(list.map(async (lane) => {
    for (let i = 0; i < lane.length; i += size) {
      await Promise.all(lane.slice(i, i + size).map((id) => answerStep(id)));
    }
  }));
  const closed = Array.isArray(runId) ? (await Promise.all(runId.map(finishStep))).every(Boolean) : await finishStep(runId);
  return { runId, answers: list.reduce((n, l) => n + l.length, 0), lanes: list.length, closed };
}

async function answerStep(responseId: number) {
  'use step';
  const runner = await import('../lib/runner');
  return runner.executeResponse(responseId);
}

async function finishStep(runId: RunId) {
  'use step';
  const runner = await import('../lib/runner');
  return runner.finishRunIfDone(runId);
}
