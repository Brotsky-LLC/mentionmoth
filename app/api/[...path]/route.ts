import { auth } from '@clerk/nextjs/server';
import db from '../../../lib/db';
// Every /api/* request goes to the shared route table in lib/api.js.
import { dispatch } from '../../../lib/api';
import { currentAccess } from '../../../lib/currentAccess';
import { start } from 'workflow/api';
import { runAnswers } from '../../../workflows/run-answers';
// Runs go to Vercel Workflow when available (lib/runner.launch). start() lives here, in an entrypoint, so withWorkflow() finds it.
const g = globalThis as unknown as { __mmLaunchWorkflow?: (runId: string | number | (string | number)[], lanes: number[][], perLane: number) => Promise<string> };
g.__mmLaunchWorkflow ||= async (runId, lanes, perLane) => (await start(runAnswers, [runId, lanes, perLane])).runId;


export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Runs keep working after the response through waitUntil (lib/background.js), up to this limit.
export const maxDuration = 800;

const handle = async (req: Request) => {
  let access: Awaited<ReturnType<typeof currentAccess>> | null = null;
  if (new URL(req.url).pathname !== '/api/health') {
    access = await currentAccess();
    if (!access.ok) {
      return Response.json(
        { error: access.reason === 'signed-out' ? 'Sign in to use MentionMoth.' : "This account doesn't have access to MentionMoth." },
        { status: access.reason === 'signed-out' ? 401 : 403 },
      );
    }
  }
  const ok = access && access.ok ? access : null;
  const loopback = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
  const localProjectAccess = !!ok?.local && process.env.NODE_ENV !== 'production' && !process.env.VERCEL
    && loopback(new URL(req.url).hostname) && loopback(new URL(db.url).hostname);
  return dispatch(req, {
    admin: !!ok?.admin, email: ok?.email || (ok?.local ? 'local' : ''), orgId: ok?.orgId, orgAdmin: ok?.orgAdmin,
    localProjectAccess, projectUserId: async () => ok && !ok.local ? (await auth()).userId : null,
  });
};
export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
