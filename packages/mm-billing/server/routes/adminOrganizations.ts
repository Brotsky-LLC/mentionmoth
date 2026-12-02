import { clerkClient } from '@clerk/nextjs/server';
import type { RouteContext } from './context';
import { assertAdmin, listOrganizations, setOrganizationMode } from '../orgBilling';
import { admin } from '../host';


const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const respond = async (fn: () => Promise<unknown>) => {
  try {
    return json(await fn());
  } catch (e: unknown) {
    if (e instanceof admin.AdminError) return json({ error: e.message }, e.status);
    return json({ error: 'Could not manage organization billing modes.' }, 500);
  }
};

export async function GET(req: Request, { currentAccess }: RouteContext) {
  return respond(async () => {
    const access = await currentAccess();
    assertAdmin(access);
    return listOrganizations(access, (await clerkClient()).organizations, new URL(req.url));
  });
}

export async function PUT(req: Request, { currentAccess }: RouteContext) {
  return respond(async () => {
    const access = await currentAccess();
    assertAdmin(access);
    if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      throw new admin.AdminError(415, 'Send a JSON request.');
    }
    const body = await req.json().catch(() => null);
    return setOrganizationMode(access, (await clerkClient()).organizations, body);
  });
}
