import { Buffer } from 'node:buffer';
import { SandboxBillingError, webhookConfig, provider, verifiedEvent, handleRoutedEvent } from '../../../../../lib/stripeSandbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const maxBytes = 512 * 1024;

export async function POST(req: Request) {
  const cfg = webhookConfig();
  if (!cfg) return json({ error: 'Not available.' }, 404);
  const signature = req.headers.get('stripe-signature');
  if (!signature || signature.length > 2048 || !req.body) return json({ error: 'Missing or invalid Stripe signature.' }, 400);
  const reader = req.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        return json({ error: 'Webhook body too large.' }, 413);
      }
      chunks.push(value);
    }
  } catch {
    return json({ error: 'Invalid webhook body.' }, 400);
  } finally {
    reader.releaseLock();
  }
  try {
    const stripe = provider(cfg.carrier);
    await handleRoutedEvent(stripe, cfg, await verifiedEvent(stripe, cfg.carrier, Buffer.concat(chunks), signature));
    return json({ received: true });
  } catch (e: unknown) {
    const code = e instanceof SandboxBillingError ? e.status : 503;
    return json({ error: code === 400 || code === 409 ? 'Webhook rejected.' : 'Webhook could not be processed.' }, code === 400 || code === 409 ? code : 503);
  }
}
