// Every /api/* request goes to the shared route table in lib/api.js.
import { dispatch } from '../../../lib/api';
import { currentAccess } from '../../../lib/currentAccess';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Runs keep working after the response through waitUntil (lib/background.js), up to this limit.
export const maxDuration = 800;

const handle = async (req: Request) => {
  if (new URL(req.url).pathname !== '/api/health') {
    const access = await currentAccess();
    if (!access.ok) {
      return Response.json(
        { error: access.reason === 'signed-out' ? 'Sign in to use MentionMoth.' : "This account doesn't have access to MentionMoth." },
        { status: access.reason === 'signed-out' ? 401 : 403 },
      );
    }
  }
  return dispatch(req);
};
export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
