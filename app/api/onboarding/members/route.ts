import db from '../../../../lib/db';
import { listOrganizationMembers } from '../../../../lib/onboardingInvitations';
import { invitationResponse, verifiedInviteActor } from '../../../../lib/onboardingInvitationRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Settings → Team: everyone who belongs to the organization. Any member may read it. */
export function GET(req: Request) {
  return invitationResponse(async () => {
    const actor = await verifiedInviteActor();
    return listOrganizationMembers(db, actor, new URL(req.url).searchParams.get('org'));
  });
}
