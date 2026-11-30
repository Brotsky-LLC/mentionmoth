// Server-side access check for the signed-in Clerk user (cached briefly per user; /admin edits clear this server's cache).
import { currentUser } from '@clerk/nextjs/server';
const { clerkEnabled, decide, verifiedEmails } = require('./access');
const members = require('./members');

type Access =
  | { ok: true; admin: boolean; owner: boolean; local?: boolean; email?: string }
  | { ok: false; reason: 'signed-out' | 'not-allowed'; email?: string };
const cache: Map<string, { at: number; access: Access }> = ((globalThis as any).__mmAccess ||= new Map());

export async function currentAccess(): Promise<Access> {
  if (!clerkEnabled()) return { ok: true, admin: true, owner: true, local: true }; // your localhost
  const user = await currentUser();
  if (!user) return { ok: false, reason: 'signed-out' };
  const hit = cache.get(user.id);
  if (hit && Date.now() - hit.at < 60_000) return hit.access;
  const emails: string[] = verifiedEmails(user);
  const primary = user.primaryEmailAddress?.emailAddress && emails.includes(user.primaryEmailAddress.emailAddress)
    ? user.primaryEmailAddress.emailAddress : emails[0];
  const d = decide(emails, await members.rowsFor(emails));
  const access: Access = d.ok ? { ok: true, admin: d.admin, owner: d.owner, email: primary } : { ok: false, reason: 'not-allowed', email: primary };
  cache.set(user.id, { at: Date.now(), access });
  // Shows up at /admin (refused people too, so an admin can let them in). At most once a minute per person.
  if (primary) members.recordSignIn({ email: primary, name: user.fullName || [user.firstName, user.lastName].filter(Boolean).join(' '), imageUrl: user.imageUrl, clerkUserId: user.id })
    .catch((e: any) => console.warn('members:', e.message));
  return access;
}
