import { auth, currentUser } from '@clerk/nextjs/server';
import { currentAccess } from './currentAccess';
import { decide, verifiedEmails } from './access';
import { rowsFor } from './members';

export async function organizationSession({ fresh = false } = {}) {
  const access = await currentAccess();
  if (!access.ok) return { status: access.reason === 'signed-out' ? 401 : 403 } as const;
  if (access.local) return { status: 403, local: true } as const;
  const [session, user] = await Promise.all([auth(), currentUser()]);
  if (!session.userId || session.userId !== user?.id) return { status: 401 } as const;
  if (fresh) {
    const emails = verifiedEmails(user);
    if (!decide(emails, await rowsFor(emails)).ok) return { status: 403 } as const;
  }
  return { status: 200, userId: session.userId, orgId: session.orgId, boundOrg: access.orgId ?? null } as const;
}
