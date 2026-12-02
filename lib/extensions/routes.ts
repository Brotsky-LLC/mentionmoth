// Mounts the billing provider's HTTP handlers (lib/extensions/billing.js) on Next.js routes.
// Paths the provider does not define answer 404, so a self-hosted install has no billing API.
import { currentAccess } from '../currentAccess';
import { organizationSession } from '../organizationSession';
const { matchRoute } = require('./billing');

type Params = { params: Promise<{ path?: string[] }> };
const notFound = () => Response.json({ error: 'Not found.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });

export function extensionRoutes(scope: 'billing' | 'admin') {
  const handle = (method: string) => async (req: Request, { params }: Params) => {
    const segments = (await params).path ?? [];
    const route = matchRoute(scope, segments, method);
    if (!route) return notFound();
    if (!route.handler) return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: { allow: route.allowed.join(', ') } });
    return route.handler(req, { params: route.params, currentAccess, organizationSession });
  };
  return { GET: handle('GET'), POST: handle('POST'), PUT: handle('PUT'), PATCH: handle('PATCH'), DELETE: handle('DELETE') };
}
