import { currentAccess } from '../../../../lib/currentAccess';
import { SandboxBillingError, config, provider, assertOrigin, assertExpectedOrg, status, checkout, portal } from '../../../../lib/stripeSandbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET() {
  try {
    const cfg = config();
    return json(cfg ? await status(await currentAccess({ includeOrganization: true }), cfg, provider(cfg)) : { enabled: false });
  } catch {
    return json({ error: 'Could not read sandbox billing status.' }, 503);
  }
}

export async function POST(req: Request) {
  try {
    const cfg = config();
    if (!cfg) return json({ error: 'Stripe sandbox billing is not enabled.' }, 404);
    assertOrigin(req, cfg);
    const access = await currentAccess({ includeOrganization: true });
    const body = await req.json().catch(() => null);
    assertExpectedOrg(access, body?.orgId);
    if (body?.action === 'checkout') return json(await checkout(access, cfg, provider(cfg), body.plan));
    if (body?.action === 'portal') return json(await portal(access, cfg, provider(cfg), typeof body.plan === 'string' ? body.plan : null));
    return json({ error: 'Choose a sandbox billing action.' }, 400);
  } catch (e: unknown) {
    if (e instanceof SandboxBillingError) return json({ error: e.message }, e.status);
    return json({ error: 'Stripe sandbox is unavailable. Retry to resume the same checkout.' }, 502);
  }
}
