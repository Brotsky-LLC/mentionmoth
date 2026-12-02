import { currentUser } from '@clerk/nextjs/server';
import db from '../../../lib/db';
import { clerkEnabled, decide, verifiedEmails } from '../../../lib/access';
import { rowsFor } from '../../../lib/members';
import { requestApproval } from '../../../lib/approvalRequest';
import { privateResponse } from '../../../lib/onboardingInvitationRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// "Re-send approval request" on the not-approved page: emails the MentionMoth admins, rate-limited.
export async function POST(req: Request) {
  try {
    if (req.headers.get('origin') !== new URL(req.url).origin) return privateResponse({ error: 'Use MentionMoth to send this request.' }, 403);
    if (!clerkEnabled()) return privateResponse({ error: 'Approval requests need sign-in.' }, 503);
    const user = await currentUser();
    if (!user) return privateResponse({ error: 'Sign in to MentionMoth first.' }, 401);
    const emails: string[] = verifiedEmails(user);
    const primary = user.primaryEmailAddress?.emailAddress && emails.includes(user.primaryEmailAddress.emailAddress)
      ? user.primaryEmailAddress.emailAddress : emails[0];
    if (!primary) return privateResponse({ error: 'Verify your account email, then try again.' }, 403);
    if (decide(emails, await rowsFor(emails)).ok) return privateResponse({ error: 'Your account is already approved. Reload the page.' }, 409);
    const name = user.fullName || [user.firstName, user.lastName].filter(Boolean).join(' ');
    return privateResponse(await requestApproval(db, { email: primary, name }));
  } catch (error) {
    const e = error as { status?: number; message?: string };
    if ([403, 429, 502, 503].includes(e.status ?? 0)) return privateResponse({ error: e.message }, e.status);
    return privateResponse({ error: 'Couldn’t send your request. Try again in a moment.' }, 503);
  }
}
