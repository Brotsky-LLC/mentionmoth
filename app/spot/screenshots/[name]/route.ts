// Screenshots saved by Prompt this spot (kept 30 days).
import fs from 'node:fs/promises';
import spot from '../../../../lib/spot';

export const runtime = 'nodejs';

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const p = spot.screenshotPath((await params).name);
  if (!p) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(await fs.readFile(p)), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*' },
  });
}
