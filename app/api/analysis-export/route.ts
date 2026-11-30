import { Readable } from 'node:stream';
import { currentAccess } from '../../../lib/currentAccess';
import { assertExportAccess, exportProjectId, openAnalysisExport } from '../../../lib/analysisExport';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export function HEAD() {
  // Avoid implicit HEAD handling starting a database snapshot that nobody can read.
  return new Response(null, { status: 405, headers: { ...privateHeaders, Allow: 'GET' } });
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    // The download is a deliberate action inside the app, not a cross-site prerender or embed.
    if (req.headers.get('sec-fetch-site') === 'cross-site') {
      return Response.json({ error: 'Open MentionMoth to download an export.' }, { status: 403, headers: privateHeaders });
    }
    if (req.headers.get('purpose') === 'prefetch' || req.headers.get('sec-purpose')?.includes('prefetch')) {
      return new Response(null, { status: 204, headers: privateHeaders });
    }
    const access = await currentAccess();
    assertExportAccess(access, { hostname: url.hostname });
    const { stream, filename } = await openAnalysisExport(exportProjectId(url.searchParams), req.signal);
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { headers: {
      ...privateHeaders,
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cross-Origin-Resource-Policy': 'same-origin',
    } });
  } catch (e) {
    const failure = e as { status?: number; message?: string };
    const status = [400, 401, 403, 404, 429].includes(failure.status ?? 0) ? failure.status : 500;
    return Response.json({ error: status === 500 ? 'Could not prepare the analysis export.' : failure.message },
      { status, headers: privateHeaders });
  }
}
