import db from '../../../../../lib/db';
import { transferOrganizationOwnership } from '../../../../../lib/organizationRoles';
import { invitationResponse, readInviteRequest, verifiedInviteActor } from '../../../../../lib/onboardingInvitationRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Settings → Team: the owner hands ownership to another member and becomes an admin. */
export function POST(req: Request) {
  return invitationResponse(async () => {
    const body = await readInviteRequest(req, ['org', 'userId']);
    const actor = await verifiedInviteActor();
    return transferOrganizationOwnership(db, actor, body.org, body.userId);
  });
}
