import db from '../../../../lib/db';
import { listOrganizationMembers } from '../../../../lib/onboardingInvitations';
import { setOrganizationMemberRole } from '../../../../lib/organizationRoles';
import { invitationResponse, readInviteRequest, verifiedInviteActor } from '../../../../lib/onboardingInvitationRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Settings → Team: everyone who belongs to the organization. Any member may read it. */
export function GET(req: Request) {
  return invitationResponse(async () => {
    const actor = await verifiedInviteActor();
    return listOrganizationMembers(db, actor, new URL(req.url).searchParams.get('org'));
  });
}

/** Settings → Team: an owner makes another member an admin or a member. */
export function PATCH(req: Request) {
  return invitationResponse(async () => {
    const body = await readInviteRequest(req, ['org', 'userId', 'role']);
    const actor = await verifiedInviteActor();
    return setOrganizationMemberRole(db, actor, body.org, body.userId, body.role);
  });
}
