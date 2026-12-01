import { organizationSession } from '../../../../../lib/organizationSession';
import { liveCheckoutOpen, liveConfiguration, pilotSlug } from '../../../../../lib/stripeLiveOrgConfig';
import { assertLiveCheckoutOrigin, startLiveOrganizationCheckout, stripeProvider } from '../../../../../lib/stripeLiveOrgCheckout';
import { liveBillingStatus, openLivePortal } from '../../../../../lib/stripeLiveSubscriptions';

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
    // Lets the page tell an owner that online upgrades are off rather than showing nothing.
    if (!cfg) return reply({ enabled: false, configured: false });
    const status = await liveBillingStatus({ session, slug, cfg, stripe: stripeProvider(cfg) });
    if (!status) return reply({ enabled: false });
    return reply({ enabled: liveCheckoutOpen(), configured: true, ...status });
  } catch {
    return reply({ enabled: false }, 503);
  }
}

export async function POST(req: Request) {
  const cfg = liveConfiguration();
  const slug = new URL(req.url).searchParams.get('org');
  if (!cfg || slug !== pilotSlug) {
    return liveCheckoutOpen() ? reply({ error: 'Organization billing was not found.' }, 404)
      : reply({ error: 'Live subscriptions are not available yet.' }, 503);
  }
  try {
    assertLiveCheckoutOrigin(req, cfg);
    const body = await req.json().catch(() => null);
    const keys = body && typeof body === 'object' ? Object.keys(body) : [];
    // Managing an existing subscription (cancel, card, plan change) stays available even
    // while new checkouts are switched off.
    if (body?.action === 'portal' && keys.every((k) => k === 'action' || k === 'plan')) {
      return reply(await openLivePortal({ session: await organizationSession({ fresh: true }), slug, cfg, stripe: stripeProvider(cfg),
        plan: typeof body.plan === 'string' ? body.plan : null }));
    }
    if (!liveCheckoutOpen()) return reply({ error: 'Live subscriptions are not available yet.' }, 503);
    if (keys.length !== 1 || typeof body.plan !== 'string') return reply({ error: 'Choose a paid plan.' }, 400);
    const session = await organizationSession({ fresh: true });
    return reply(await startLiveOrganizationCheckout({ session, slug, plan: body.plan, cfg, stripe: stripeProvider(cfg), paidAdmissionReady: true }));
  } catch (e) {
    const err = e as Error & { status?: number };
    if (err.status && [400, 403, 404, 409].includes(err.status)) return reply({ error: err.message }, err.status);
    return reply({ error: 'Live checkout could not be confirmed. No payment was submitted.' }, 503);
  }
}
