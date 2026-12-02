import { expect, test } from 'bun:test';
import { invitationEmailConfig, invitationMessage, sendInvitationEmail } from '../../lib/invitationEmail';

const env = {
  MM_RESEND_INVITES_ENABLED: 'true',
  RESEND_API_KEY: 're_fixture_not_a_real_key',
  MM_RESEND_FROM: 'invites@mail.mentionmoth.com',
};
const invite = {
  to: 'teammate@example.test', organizationName: 'Aegis', invitationId: '0f5e7a4c-1b2d-4c3e-8f9a-0b1c2d3e4f5a', secret: 'S'.repeat(43),
};
const ok = (outgoing) => async (...args) => { outgoing.push(args); return new Response('{}', { status: 200 }); };
const never = () => { throw new Error('Unexpected request'); };

test('invite email is off unless explicitly enabled with a valid key, a mentionmoth.com sender, and a safe app origin', async () => {
  expect(invitationEmailConfig(env)).toEqual({ key: env.RESEND_API_KEY, from: env.MM_RESEND_FROM, origin: 'https://app.mentionmoth.com' });
  for (const changes of [
    { MM_RESEND_INVITES_ENABLED: undefined }, { MM_RESEND_INVITES_ENABLED: 'false' }, { RESEND_API_KEY: '' }, { RESEND_API_KEY: 'sk_live_123456789' },
    { MM_RESEND_FROM: '' }, { MM_RESEND_FROM: 'invites@aliasmentionmoth.com' }, { MM_RESEND_FROM: 'invites@mentionmoth.com\nCC: x@example.test' },
    { MM_APP_ORIGIN: 'http://app.example.test' }, { MM_APP_ORIGIN: 'https://app.mentionmoth.com/path' }, { MM_APP_ORIGIN: 'not a url' },
  ]) {
    expect(invitationEmailConfig({ ...env, ...changes })).toBeNull();
    expect(await sendInvitationEmail(invite, { env: { ...env, ...changes }, send: never })).toBe('disabled');
  }
  expect(invitationEmailConfig({ ...env, MM_APP_ORIGIN: 'http://localhost:3737' })?.origin).toBe('http://localhost:3737');
});

test('sends one idempotent Resend request with the fixed-origin accept link to the invited address only', async () => {
  const outgoing = [];
  expect(await sendInvitationEmail(invite, { env, send: ok(outgoing) })).toBe('sent');
  expect(outgoing).toHaveLength(1);
  const [url, request] = outgoing[0];
  expect(url).toBe('https://api.resend.com/emails');
  expect(request.redirect).toBe('error');
  expect(request.headers.Authorization).toBe(`Bearer ${env.RESEND_API_KEY}`);
  expect(request.headers['Idempotency-Key']).toBe(`mentionmoth-invitation/${invite.invitationId}`);
  const body = JSON.parse(request.body);
  expect(body.from).toBe(`MentionMoth <${env.MM_RESEND_FROM}>`);
  expect(body.to).toEqual([invite.to]);
  expect(body.subject).toBe('Join Aegis on MentionMoth');
  const link = `https://app.mentionmoth.com/sign-in/organization-invite#${invite.secret}`;
  expect(body.text).toInclude(link);
  expect(body.html).toInclude(`href="${link}"`);
  expect(request.body).not.toInclude(env.RESEND_API_KEY);
});

test('organization names cannot break the subject line or inject markup', () => {
  const message = invitationMessage({ organizationName: 'Evil\r\nBcc: x@example.test <script>alert(1)</script>', link: 'https://app.mentionmoth.com/x' });
  expect(message.subject).not.toMatch(/[\r\n]/);
  expect(message.html).not.toInclude('<script>');
  expect(message.html).toInclude('&lt;script&gt;');
  expect(invitationMessage({ organizationName: '', link: 'https://x.test' }).subject).toBe('Join a team on MentionMoth');
});

test('reports failure without throwing for provider errors, timeouts, or malformed input', async () => {
  expect(await sendInvitationEmail(invite, { env, send: async () => new Response('{"message":"private"}', { status: 422 }) })).toBe('failed');
  expect(await sendInvitationEmail(invite, { env, send: async () => { throw new Error('network'); } })).toBe('failed');
  for (const changes of [{ to: 'a@b.test, c@d.test' }, { secret: 'short' }, { invitationId: 'not-a-uuid' }])
    expect(await sendInvitationEmail({ ...invite, ...changes }, { env, send: never })).toBe('failed');
});

test('each resend gets its own idempotency key so Resend does not drop it as a duplicate', async () => {
  const outgoing = [];
  expect(await sendInvitationEmail({ ...invite, sendNumber: 2 }, { env, send: ok(outgoing) })).toBe('sent');
  expect(outgoing[0][1].headers['Idempotency-Key']).toBe(`mentionmoth-invitation/${invite.invitationId}/resend-2`);
  expect(await sendInvitationEmail({ ...invite, sendNumber: -1 }, { env, send: never })).toBe('failed');
});
