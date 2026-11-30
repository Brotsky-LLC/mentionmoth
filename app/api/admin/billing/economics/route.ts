import { currentAccess } from '../../../../../lib/currentAccess';
import { billingEconomics } from '../../../../../lib/billingEconomics';
import { BillingAdminError } from '../../../../../lib/orgBilling';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET() {
  try {
    return json(await billingEconomics(await currentAccess()));
  } catch (error) {
    if (error instanceof BillingAdminError) return json({ error: error.message }, error.status);
    return json({ error: 'Could not load billing analytics.' }, 500);
  }
}
