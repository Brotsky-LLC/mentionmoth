// Server-side access check for the signed-in Clerk user (cached briefly per user; /admin edits clear this server's cache).
import { auth, currentUser } from '@clerk/nextjs/server';
const free = require('./freeQuota');
const { clerkEnabled, decide, verifiedEmails } = require('./access');
const members = require('./members');

type Access =
  | { ok: true; admin: boolean; owner: boolean; orgId?: string; orgAdmin?: boolean; local?: boolean; email?: string }
  | { ok: false; reason: 'signed-out' | 'not-allowed'; email?: string };
const cache: Map<string, { at: number; access: Access }> = ((globalThis as any).__mmAccess ||= new Map());

export async function currentAccess({ includeOrganization = false } = {}): Promise<Access> {
  const enforceOrg = !!free.configuredOrg();
  if (!clerkEnabled()) return enforceOrg
    ? { ok: false, reason: 'not-allowed' }
    : { ok: true, admin: true, owner: true, local: true }; // legacy localhost only
  const needsSession = enforceOrg || includeOrganization;
  const session = needsSession ? await auth() : null;
  if (needsSession && !session?.userId) return { ok: false, reason: 'signed-out' };
  if (enforceOrg && !free.matchingOrg(session?.orgId)) return { ok: false, reason: 'not-allowed' };
  const membership = session?.orgId ? { orgId: session.orgId, orgAdmin: session.orgRole === 'org:admin' } : {};
  const scoped = async (access: Access): Promise<Access> => {
    if (!access.ok || !needsSession) return access;
    if (enforceOrg) {
      try { await free.bindConfiguredOrg(); } catch { return { ok: false, reason: 'not-allowed', email: access.email }; }
    }
    return { ...access, ...membership };
  };
  const user = await currentUser();
  if (!user) return { ok: false, reason: 'signed-out' };
  if (needsSession && session?.userId !== user.id) return { ok: false, reason: 'not-allowed' };
  const hit = cache.get(user.id);
  if (hit && Date.now() - hit.at < 60_000) return scoped(hit.access);
  const emails: string[] = verifiedEmails(user);
  const primary = user.primaryEmailAddress?.emailAddress && emails.includes(user.primaryEmailAddress.emailAddress)
    ? user.primaryEmailAddress.emailAddress : emails[0];
  const d = decide(emails, await members.rowsFor(emails));
  const access: Access = d.ok ? { ok: true, admin: d.admin, owner: d.owner, email: primary } : { ok: false, reason: 'not-allowed', email: primary };
  cache.set(user.id, { at: Date.now(), access });
  // Shows up at /admin (refused people too, so an admin can let them in). At most once a minute per person.
  if (primary) members.recordSignIn({ email: primary, name: user.fullName || [user.firstName, user.lastName].filter(Boolean).join(' '), imageUrl: user.imageUrl, clerkUserId: user.id })
    .catch((e: any) => console.warn('members:', e.message));
  return scoped(access);
}
