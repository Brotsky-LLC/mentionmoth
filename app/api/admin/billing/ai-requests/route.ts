import { currentAccess } from '../../../../../lib/currentAccess';
import { aiRequestEconomics } from '../../../../../lib/aiRequestEconomics';
import { BillingAdminError } from '../../../../../lib/orgBilling';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});

export async function GET(request: Request) {
  try {
    return json(await aiRequestEconomics(await currentAccess(), new URL(request.url).searchParams));
  } catch (error) {
    if (error instanceof BillingAdminError) return json({ error: error.message }, error.status);
    return json({ error: 'Could not load AI request history.' }, 500);
  }
}
