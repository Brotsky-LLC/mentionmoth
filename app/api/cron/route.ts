// Vercel Cron (vercel.json, every 5 minutes): scheduled runs, resuming cut-off runs, scoring leftovers.
// Vercel sends `Authorization: Bearer $CRON_SECRET`; without CRON_SECRET configured this route does nothing.
import { cronTick } from '../../../lib/cron';
import { start } from 'workflow/api';
import { runAnswers } from '../../../workflows/run-answers';
// Runs go to Vercel Workflow when available (lib/runner.launch). start() lives here, in an entrypoint, so withWorkflow() finds it.
const g = globalThis as unknown as { __mmLaunchWorkflow?: (runId: string | number | (string | number)[], lanes: number[][], perLane: number) => Promise<string> };
g.__mmLaunchWorkflow ||= async (runId, lanes, perLane) => (await start(runAnswers, [runId, lanes, perLane])).runId;


export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 800; // resumed runs keep working through waitUntil up to this limit

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: 'CRON_SECRET is not configured.' }, { status: 503 });
  if (req.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  return Response.json(await cronTick());
}
