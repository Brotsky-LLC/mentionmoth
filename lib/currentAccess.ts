// Server-side access check for the signed-in Clerk user (cached briefly per user).
import { currentUser } from '@clerk/nextjs/server';
const { clerkEnabled, isAllowed, isAdmin, verifiedEmails } = require('./access');

type Access = { ok: true; admin: boolean; local?: boolean; email?: string } | { ok: false; reason: 'signed-out' | 'not-allowed'; email?: string };
const cache: Map<string, { at: number; access: Access }> = ((globalThis as any).__mmAccess ||= new Map());

export async function currentAccess(): Promise<Access> {
  if (!clerkEnabled()) return { ok: true, admin: true, local: true }; // your localhost
  const user = await currentUser();
  if (!user) return { ok: false, reason: 'signed-out' };
  const hit = cache.get(user.id);
  if (hit && Date.now() - hit.at < 60_000) return hit.access;
  const emails = verifiedEmails(user);
  const access: Access = isAllowed(emails) ? { ok: true, admin: isAdmin(emails), email: emails[0] } : { ok: false, reason: 'not-allowed', email: emails[0] };
  cache.set(user.id, { at: Date.now(), access });
  return access;
}
