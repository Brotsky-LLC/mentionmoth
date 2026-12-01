import db from '../../../../../lib/db';
import { acceptOnboardingInvitation } from '../../../../../lib/onboardingInvitations';
import { invitationResponse, readInviteRequest, verifiedInviteActor } from '../../../../../lib/onboardingInvitationRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function POST(req: Request) {
  return invitationResponse(async () => {
    const body = await readInviteRequest(req, ['secret']);
    return acceptOnboardingInvitation(db, await verifiedInviteActor(), body.secret);
  });
}
