import { auth } from '@clerk/nextjs/server';
import { currentAccess } from '../../../../lib/currentAccess';
import { assertAdmin, BillingAdminError } from '../../../../lib/orgBilling';
import { ProjectCapacityError } from '../../../../lib/projectPlan';
import { assignOrphanedProjects, listOrphanedProjects } from '../../../../lib/projectOwnership';

export const dynamic = 'force-dynamic';
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

async function respond(fn: () => Promise<unknown>) {
  try {
    return json(await fn());
  } catch (error) {
    if (error instanceof ProjectCapacityError) return json({ error: error.message, projectLimit: error.projectLimit }, error.status);
    if (error instanceof BillingAdminError) return json({ error: error.message }, error.status);
    return json({ error: 'Could not manage unassigned projects.' }, 500);
  }
}

export function GET(req: Request) {
  return respond(async () => {
    const access = await currentAccess();
    const after = new URL(req.url).searchParams.get('after') ?? '0';
    return listOrphanedProjects(access, /^\d{1,10}$/.test(after) ? Number(after) : NaN);
  });
}

export function POST(req: Request) {
  return respond(async () => {
    const access = await currentAccess();
    assertAdmin(access);
    if (req.headers.get('origin') !== new URL(req.url).origin) throw new BillingAdminError(403, 'Use the MentionMoth Admin page to assign projects.');
    if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') throw new BillingAdminError(415, 'Send a JSON request.');
    const { userId } = await auth();
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Object.keys(body).length !== 2) throw new BillingAdminError(400, 'Choose an organization and unassigned projects.');
    return assignOrphanedProjects(access, userId, body.organizationId, body.projectIds);
  });
}
