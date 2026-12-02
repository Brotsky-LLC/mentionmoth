import { clerkClient } from '@clerk/nextjs/server';
import type { RouteContext } from './context';
import { assertAdmin } from '../orgBilling';
import { organizationDetails } from '../organizationAdmin';
import { admin } from '../host';


const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: Request, { currentAccess, params }: RouteContext) {
  try {
    const access = await currentAccess();
    assertAdmin(access);
    const { id } = params;
    return json(await organizationDetails(access, (await clerkClient()).organizations, id, new URL(req.url)));
  } catch (error) {
    if (error instanceof admin.AdminError) return json({ error: error.message }, error.status);
    return json({ error: 'Could not load organization details.' }, 500);
  }
}
