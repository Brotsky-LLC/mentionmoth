// Screenshots saved by Prompt this spot (kept 30 days).
import fs from 'node:fs/promises';
import spot from '../../../../lib/spot';
import { currentAccess } from '../../../../lib/currentAccess';

export const runtime = 'nodejs';

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  if (!(await currentAccess()).ok) return new Response('Not found', { status: 404 });
  const p = spot.screenshotPath((await params).name);
  if (!p) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(await fs.readFile(p)), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' },
  });
}
