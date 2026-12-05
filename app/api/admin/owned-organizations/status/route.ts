import { currentAccess } from '../../../../../lib/currentAccess';
import { assertAdmin, AdminError } from '../../../../../lib/adminAccess';
import { setOwnedOrganizationStatus } from '../../../../../lib/ownedOrganizations';

export const dynamic = 'force-dynamic';

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

/** /admin → Organizations: block, unblock, archive or unarchive an organization. Platform admins only. */
export async function POST(req: Request) {
  try {
    const access = await currentAccess();
    assertAdmin(access);
    if (req.headers.get('origin') !== new URL(req.url).origin || req.headers.get('sec-fetch-site') === 'cross-site') {
      throw new AdminError(403, 'Use the MentionMoth Admin page to change an organization.');
    }
    if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') throw new AdminError(415, 'Send a JSON request.');
    return json(await setOwnedOrganizationStatus(access, access.ok ? access.email : null, await req.json().catch(() => null)));
  } catch (error) {
    if (error instanceof AdminError) return json({ error: error.message }, error.status);
    return json({ error: 'Could not change the organization.' }, 500);
  }
}
