import { organizationSession } from '../../../../../lib/organizationSession';
import { admitsPaidProviderRequests } from '../../../../../lib/paidCreditAdmission';
import { liveConfiguration, pilotSlug } from '../../../../../lib/stripeLiveOrgConfig';
import { verifiedLiveBillingMembership } from '../../../../../lib/stripeLiveOwnedScope';
import { assertLiveCheckoutOrigin, startLiveOrganizationCheckout, stripeProvider } from '../../../../../lib/stripeLiveOrgCheckout';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get('org');
  if (slug !== pilotSlug) return reply({ enabled: false });
  try {
    const session = await organizationSession({ fresh: true });
    if (session.status !== 200) return reply({ enabled: false }, session.status);
    const cfg = liveConfiguration();
    if (!cfg) return reply({ enabled: false });
    const membership = await verifiedLiveBillingMembership(session, slug, cfg);
    if (!membership) return reply({ enabled: false });
    return reply({ enabled: admitsPaidProviderRequests(), canManage: membership.role === 'owner' });
  } catch {
    return reply({ enabled: false }, 503);
  }
}

export async function POST(req: Request) {
  if (!admitsPaidProviderRequests()) return reply({ error: 'Live subscriptions are not available yet.' }, 503);
  const cfg = liveConfiguration();
  const slug = new URL(req.url).searchParams.get('org');
  if (!cfg || slug !== pilotSlug) return reply({ error: 'Organization billing was not found.' }, 404);
  try {
    assertLiveCheckoutOrigin(req, cfg);
    const session = await organizationSession({ fresh: true });
    const body = await req.json().catch(() => null);
    if (!body || typeof body.plan !== 'string' || Object.keys(body).length !== 1) return reply({ error: 'Choose a paid plan.' }, 400);
    return reply(await startLiveOrganizationCheckout({ session, slug, plan: body.plan, cfg, stripe: stripeProvider(cfg), paidAdmissionReady: true }));
  } catch (e) {
    const err = e as Error & { status?: number };
    if (err.status && [400, 403, 404, 409].includes(err.status)) return reply({ error: err.message }, err.status);
    return reply({ error: 'Live checkout could not be confirmed. No payment was submitted.' }, 503);
  }
}
