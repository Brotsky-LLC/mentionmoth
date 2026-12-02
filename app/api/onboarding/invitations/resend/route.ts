import db from '../../../../../lib/db';
import { resendOnboardingInvitation } from '../../../../../lib/onboardingInvitations';
import { sendInvitationEmail } from '../../../../../lib/invitationEmail';
import { invitationResponse, readInviteRequest, verifiedInviteActor } from '../../../../../lib/onboardingInvitationRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Issues a fresh link for a pending invitation and emails it when Resend is set up.
export function POST(req: Request) {
  return invitationResponse(async () => {
    const body = await readInviteRequest(req, ['organizationSlug', 'invitationId']);
    const { organizationName, sendNumber, ...resent } = await resendOnboardingInvitation(db, await verifiedInviteActor(), body.organizationSlug, body.invitationId);
    const email = await sendInvitationEmail({
      to: resent.invitation.email, organizationName, invitationId: resent.invitation.id, secret: resent.secret, sendNumber,
    });
    return { ...resent, emailed: email === 'sent' };
  });
}
