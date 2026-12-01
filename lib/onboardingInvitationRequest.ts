import { auth, currentUser } from '@clerk/nextjs/server';
import { clerkEnabled, decide, verifiedEmails } from './access';
import { rowsFor } from './members';

export const privateResponse = (value: unknown, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
});
const invalid = (status: number, message: string) => Object.assign(new Error(message), { name: 'InvitationError', status });

export async function verifiedInviteActor() {
  if (!clerkEnabled()) throw invalid(503, 'Team invitations require sign-in and aren’t available here.');
  const session = await auth();
  if (!session.userId) throw invalid(401, 'Sign in with the invited email and return to this page.');
  const user = await currentUser();
  if (!user || session.userId !== user.id) throw invalid(401, 'Sign in with the invited email and return to this page.');
  const emails: string[] = verifiedEmails(user);
  if (!emails.length) throw invalid(403, 'Verify your account email, then return here.');
  if (!decide(emails, await rowsFor(emails)).ok) {
    throw invalid(403, 'This account isn’t approved for MentionMoth yet. Ask a platform admin for access, then return to this link.');
  }
  return { userId: session.userId, verifiedEmails: emails };
}

export async function readInviteRequest(req: Request, keys: string[]) {
  if (req.headers.get('origin') !== new URL(req.url).origin) throw invalid(403, 'Use MentionMoth to manage or accept invitations.');
  if (req.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') throw invalid(415, 'Send a JSON invitation request.');
  if (!req.body) throw invalid(400, 'Invitation request is incomplete.');
  const reader = req.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let content = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2048) {
        await reader.cancel().catch(() => {});
        throw invalid(413, 'Invitation request is too large.');
      }
      content += decoder.decode(value, { stream: true });
    }
    const parsed = JSON.parse(content + decoder.decode());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).length !== keys.length ||
      keys.some(key => !Object.hasOwn(parsed, key) || typeof parsed[key] !== 'string')) throw invalid(400, 'Invitation request is incomplete.');
    return parsed as Record<string, string>;
  } catch (error) {
    if ((error as { name?: string }).name === 'InvitationError') throw error;
    throw invalid(400, 'Invitation request is invalid.');
  } finally { reader.releaseLock(); }
}

export async function invitationResponse(work: () => Promise<unknown>, status = 200) {
  try { return privateResponse(await work(), status); }
  catch (error) {
    const e = error as { status?: number; message?: string; name?: string };
    if (e.name === 'InvitationError' && [400, 401, 403, 404, 409, 410, 413, 415, 429, 503].includes(e.status ?? 0)) return privateResponse({ error: e.message }, e.status);
    return privateResponse({ error: 'Team invitations are temporarily unavailable. Try again shortly.' }, 503);
  }
}
