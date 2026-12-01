import { organizationSession } from '../../../../../lib/organizationSession';
import { SandboxBillingError, ownedConfig, ownedAccess, provider, assertOrigin, status, checkout, portal } from '../../../../../lib/stripeSandbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

function readScope(req: Request) {
  const slugs = new URL(req.url).searchParams.getAll('org');
  return slugs.length === 1 ? slugs[0] : null;
}

export async function GET(req: Request) {
  try {
    const cfg = ownedConfig();
    if (!cfg) return json({ enabled: false });
    const access = await ownedAccess(await organizationSession({ fresh: true }), cfg, readScope(req));
    return json(await status(access, cfg, provider(cfg)));
  } catch (error) {
    if (error instanceof SandboxBillingError && (error.status === 404 || error.status === 403)) return json({ enabled: false });
    if (error instanceof SandboxBillingError) return json({ error: error.message }, error.status);
    return json({ error: 'Could not read Stripe sandbox status.' }, 503);
  }
}

async function readAction(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, raw = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1024) {
        await reader.cancel().catch(() => {});
        throw new SandboxBillingError(413, 'Sandbox billing action is too large.');
      }
      raw += decoder.decode(value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode());
  } catch (error) {
    if (error instanceof SandboxBillingError) throw error;
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(req: Request) {
  try {
    const cfg = ownedConfig();
    if (!cfg) return json({ error: 'Stripe sandbox billing is not enabled.' }, 404);
    assertOrigin(req, cfg);
    const access = await ownedAccess(await organizationSession({ fresh: true }), cfg, readScope(req));
    const body = await readAction(req);
    if (body && typeof body === 'object') {
      const keys = Object.keys(body);
      if (keys.length === 2 && keys.includes('plan') && body.action === 'checkout') {
        return json(await checkout(access, cfg, provider(cfg), body.plan));
      }
      if (body.action === 'portal' && keys.every((k) => k === 'action' || k === 'plan')) {
        return json(await portal(access, cfg, provider(cfg), typeof body.plan === 'string' ? body.plan : null));
      }
    }
    return json({ error: 'Choose a sandbox billing action.' }, 400);
  } catch (error) {
    if (error instanceof SandboxBillingError) return json({ error: error.message }, error.status);
    return json({ error: 'Stripe sandbox is unavailable. Retry to resume the same test checkout.' }, 502);
  }
}
