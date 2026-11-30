import { clerkClient } from '@clerk/nextjs/server';
import { currentAccess } from '../../../../../../lib/currentAccess';
import { BillingAdminError, assertAdmin } from '../../../../../../lib/orgBilling';
import { organizationDetails } from '../../../../../../lib/organizationAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const access = await currentAccess();
    assertAdmin(access);
    const { id } = await params;
    return json(await organizationDetails(access, (await clerkClient()).organizations, id, new URL(req.url)));
  } catch (error) {
    if (error instanceof BillingAdminError) return json({ error: error.message }, error.status);
    return json({ error: 'Could not load organization details.' }, 500);
  }
}
