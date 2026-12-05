import { auth } from '@clerk/nextjs/server';
import { currentAccess } from '../../../../lib/currentAccess';
import { assertAdmin, AdminError } from '../../../../lib/adminAccess';
import { createOwnedOrganization, listOwnedOrganizations, setOwnedOrganizationProjectPlan } from '../../../../lib/ownedOrganizations';

export const dynamic = 'force-dynamic';

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const respond = async (fn: () => Promise<unknown>, status = 200) => {
  try {
    return json(await fn(), status);
  } catch (error) {
    if (error instanceof AdminError) return json({ error: error.message }, error.status);
    return json({ error: 'Could not manage MentionMoth organizations.' }, 500);
  }
};

export function GET(req: Request) {
  return respond(async () => {
    const access = await currentAccess();
    const params = new URL(req.url).searchParams;
    const offset = params.get('offset') ?? '0';
    return listOwnedOrganizations(access, /^\d{1,6}$/.test(offset) ? Number(offset) : NaN, params.get('status') ?? 'active');
  });
}

export function POST(req: Request) {
  return respond(async () => {
    const access = await currentAccess();
    assertAdmin(access);
    const origin = req.headers.get('origin');
    if (origin !== new URL(req.url).origin) throw new AdminError(403, 'Use the MentionMoth Admin page to create an organization.');
    if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') throw new AdminError(415, 'Send a JSON request.');
    const { userId } = await auth();
    return createOwnedOrganization(access, userId, await req.json().catch(() => null));
  }, 201);
}


export function PATCH(req: Request) {
  return respond(async () => {
    const access = await currentAccess();
    assertAdmin(access);
    if (req.headers.get('origin') !== new URL(req.url).origin || req.headers.get('sec-fetch-site') === 'cross-site') {
      throw new AdminError(403, 'Use the MentionMoth Admin page to update a project plan.');
    }
    if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') throw new AdminError(415, 'Send a JSON request.');
    const { userId } = await auth();
    return setOwnedOrganizationProjectPlan(access, userId, await req.json().catch(() => null));
  });
}
