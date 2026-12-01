import db from '../../../../lib/db';
import { createOnboardingInvitation, listOnboardingInvitations, revokeOnboardingInvitation } from '../../../../lib/onboardingInvitations';
import { invitationResponse, readInviteRequest, verifiedInviteActor } from '../../../../lib/onboardingInvitationRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return invitationResponse(async () => {
    const actor = await verifiedInviteActor();
    const query = new URL(req.url).searchParams;
    return listOnboardingInvitations(db, actor, query.get('org'), Number(query.get('offset') ?? 0));
  });
}
export function POST(req: Request) {
  return invitationResponse(async () => {
    const body = await readInviteRequest(req, ['organizationSlug', 'email']);
    return createOnboardingInvitation(db, await verifiedInviteActor(), body.organizationSlug, body.email);
  }, 201);
}
export function DELETE(req: Request) {
  return invitationResponse(async () => {
    const body = await readInviteRequest(req, ['organizationSlug', 'invitationId']);
    return revokeOnboardingInvitation(db, await verifiedInviteActor(), body.organizationSlug, body.invitationId);
  });
}
