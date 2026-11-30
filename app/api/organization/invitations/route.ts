import { clerkClient } from '@clerk/nextjs/server';
import { organizationSession } from '../../../../lib/organizationSession';
import { inviteTeamMember } from '../../../../lib/organizationTeam';
import { decide } from '../../../../lib/access';
import { rowsFor } from '../../../../lib/members';

export const runtime = 'nodejs';
const json = (value: unknown, status: number) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

async function readInvitation(req: Request) {
  const bad = (status: number, message: string) => Object.assign(new Error(message), { status });
  if (!req.body) throw bad(400, 'Enter one team member email.');
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, content = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2048) {
        await reader.cancel().catch(() => {});
        throw bad(413, 'Invitation request is too large.');
      }
      content += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(content + decoder.decode()); }
  catch { throw bad(400, 'Enter one team member email.'); }
}

export async function POST(req: Request) {
  try {
    const access = await organizationSession({ fresh: true });
    if (access.status !== 200) return json({ error: 'An approved sign-in is required.' }, access.status);
    if (req.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
      return json({ error: 'Send a JSON invitation request.' }, 415);
    }
    const result = await inviteTeamMember((await clerkClient()).organizations, access, await readInvitation(req), {
      origin: req.headers.get('origin'),
      boundOrg: access.boundOrg,
      isApproved: async (email: string) => (decide([email], await rowsFor([email]))).ok,
    });
    return json(result, 201);
  } catch (error) {
    const e = error as { status?: number; message?: string };
    const status = [400, 401, 403, 409, 413, 429, 502, 503].includes(e.status ?? 0) ? e.status! : 503;
    return json({ error: status === 503 ? 'Organization invitations are temporarily unavailable.' : e.message }, status);
  }
}
