import { auth } from '@clerk/nextjs/server';
import { requireProjectResource } from '../../../../../../lib/projectAccess';
import { currentAccess } from '../../../../../../lib/currentAccess';
import { competitorImage, researchCompetitorLogo } from '../../../../../../lib/competitorLogos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Params = { params: Promise<{ projectId: string; competitorId: string }> };
const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const fail = (message: string, status: number) => Response.json({ error: message }, { status, headers });

export async function GET(_request: Request, context: Params) {
  const access = await currentAccess();
  if (!access.ok) return fail('Sign in to view competitor logos.', access.reason === 'signed-out' ? 401 : 403);
  const { projectId, competitorId } = await context.params;
  try {
    await requireProjectResource({ localProjectAccess: !!access.local, projectUserId: async () => (await auth()).userId }, 'projects', projectId);
    const image = await competitorImage(projectId, competitorId);
    if (!image) return fail('Logo unavailable.', 404);
    return new Response(new Uint8Array(image.body), { headers: {
      ...headers, 'content-type': image.type, 'cache-control': 'private, no-store',
      'content-security-policy': "default-src 'none'; sandbox", 'cross-origin-resource-policy': 'same-origin',
    } });
  } catch (e: unknown) {
    if ((e as { status?: number }).status === 404) return fail('Logo unavailable.', 404);
    return fail('Could not load the logo.', 500);
  }
}

function sameOrigin(request: Request, local: boolean) {
  const origin = request.headers.get('origin');
  if (!origin || (request.headers.get('sec-fetch-site') || 'same-origin') !== 'same-origin') return false;
  const target = new URL(request.url);
  if (origin === target.origin) return true;
  // Next dev may canonicalize localhost and 127.0.0.1, even though Chrome sent
  // the exact origin of the open local page. Never accept this aliasing in prod.
  if (!local || process.env.NODE_ENV !== 'development') return false;
  try {
    const from = new URL(origin);
    return from.origin === origin && ['127.0.0.1', 'localhost', '[::1]'].includes(from.hostname)
      && ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) && from.protocol === target.protocol && from.port === target.port;
  } catch { return false; }
}

export async function POST(request: Request, context: Params) {
  const access = await currentAccess();
  if (!access.ok) return fail('Sign in to find competitor logos.', access.reason === 'signed-out' ? 401 : 403);
  if (!(access.admin || access.orgAdmin)) return fail('Only project administrators can run AI logo discovery.', 403);
  if (!sameOrigin(request, !!access.local)) {
    return fail('Use the MentionMoth page to request logo discovery.', 403);
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return fail('Send a JSON request.', 415);
  const body = await request.json().catch(() => null);
  if (body?.confirmed !== true) return fail('Confirm the OpenRouter charge before searching for a logo.', 400);
  const { projectId, competitorId } = await context.params;
  try {
    await requireProjectResource({ localProjectAccess: !!access.local, projectUserId: async () => (await auth()).userId }, 'projects', projectId);
    return Response.json(await researchCompetitorLogo(projectId, competitorId), { headers });
  } catch (e: unknown) {
    const { status, message } = e as { status?: number; message?: string };
    // Provider details may contain input or key material. Keep the response generic for provider failures.
    if (status === 404) return fail('Competitor not found.', 404);
    if (status === 409 && message === 'This logo is already being researched.') return fail(message, 409);
    if (status === 400 && message === 'This project has reached its monthly AI budget.') return fail(message, 400);
    return fail('Logo discovery failed. Check that your OpenRouter key and scoring model are configured.', 502);
  }
}
