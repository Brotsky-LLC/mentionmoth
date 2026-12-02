import db from '../../../../lib/db';
import { createOnboardingInvitation, listOnboardingInvitations, revokeOnboardingInvitation } from '../../../../lib/onboardingInvitations';
import { invitationEmailConfig, sendInvitationEmail } from '../../../../lib/invitationEmail';
import { invitationResponse, readInviteRequest, verifiedInviteActor } from '../../../../lib/onboardingInvitationRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return invitationResponse(async () => {
    const actor = await verifiedInviteActor();
    const query = new URL(req.url).searchParams;
    const directory = await listOnboardingInvitations(db, actor, query.get('org'), Number(query.get('offset') ?? 0));
    return { ...directory, emailEnabled: !!invitationEmailConfig() };
  });
}
export function POST(req: Request) {
  return invitationResponse(async () => {
    const body = await readInviteRequest(req, ['organizationSlug', 'email']);
    const { organizationName, ...created } = await createOnboardingInvitation(db, await verifiedInviteActor(), body.organizationSlug, body.email);
    // The invitation is committed before sending. A failed send still returns the link to copy.
    const email = await sendInvitationEmail({
      to: created.invitation.email, organizationName, invitationId: created.invitation.id, secret: created.secret,
    });
    return { ...created, emailed: email === 'sent' };
  }, 201);
}
export function DELETE(req: Request) {
  return invitationResponse(async () => {
    const body = await readInviteRequest(req, ['organizationSlug', 'invitationId']);
    return revokeOnboardingInvitation(db, await verifiedInviteActor(), body.organizationSlug, body.invitationId);
  });
}
