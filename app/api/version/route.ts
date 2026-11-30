import { getAppVersion } from '../../../lib/appVersion';

export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ version: getAppVersion() }, { headers: { 'Cache-Control': 'no-store' } });
}
