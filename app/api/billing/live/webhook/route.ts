import { Buffer } from 'node:buffer';
import { readSignedLiveEvent, recordLiveDelivery, signingSecret } from '../../../../../lib/stripeLiveWebhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const maxBytes = 512 * 1024;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  const secret = signingSecret();
  if (!secret) return json({ error: 'Not available.' }, 404);
  const signature = req.headers.get('stripe-signature');
  if (!signature || signature.length > 2048 || !req.body) return json({ error: 'Missing or invalid Stripe signature.' }, 400);

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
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

  const receipt = await readSignedLiveEvent(Buffer.concat(chunks), signature, secret);
  if (!receipt) return json({ error: 'Webhook rejected.' }, 400);
  try {
    await recordLiveDelivery(receipt);
    return json({ received: true });
  } catch {
    // Non-2xx when storage fails so Stripe can retry.
    return json({ error: 'Webhook could not be recorded.' }, 503);
  }
}
