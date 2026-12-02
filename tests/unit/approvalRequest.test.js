import { afterEach, expect, test } from 'bun:test';
import db from '../../lib/db';
import { approvalMessage, approvalRequestConfig, requestApproval } from '../../lib/approvalRequest';

const env = {
  MM_RESEND_INVITES_ENABLED: 'true',
  RESEND_API_KEY: 're_fixture_not_a_real_key',
  MM_RESEND_FROM: 'invites@mail.mentionmoth.com',
  MM_ADMIN_EMAILS: 'owner@example.test, second@example.test, @domain.test',
};
const ok = (outgoing) => async (...args) => { outgoing.push(args); return new Response('{}', { status: 200 }); };
const never = () => { throw new Error('Unexpected request'); };
const who = (n) => `waiting${n}-${Date.now()}@example.test`;

afterEach(async () => { await db.prepare("DELETE FROM members WHERE email LIKE 'waiting%@example.test'").run(); });

test('off without Resend settings or admin emails', async () => {
  expect(approvalRequestConfig(env)?.admins).toEqual(['owner@example.test', 'second@example.test']);
  for (const changes of [{ MM_RESEND_INVITES_ENABLED: undefined }, { RESEND_API_KEY: '' }, { MM_ADMIN_EMAILS: '@only-a-domain.test' }]) {
    expect(approvalRequestConfig({ ...env, ...changes })).toBeNull();
    await expect(requestApproval(db, { email: who(0) }, { env: { ...env, ...changes }, send: never })).rejects.toMatchObject({ status: 503 });
  }
});

test('emails the admins once, then enforces a 10 minute cooldown even under double clicks', async () => {
  const email = who(1), outgoing = [];
  const results = await Promise.allSettled([1, 2, 3].map(() => requestApproval(db, { email, name: 'Dana Smith' }, { env, send: ok(outgoing) })));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((r) => r.status === 'rejected').map((r) => r.reason.status)).toEqual([429, 429]);
  expect(outgoing).toHaveLength(1);
  const [url, request] = outgoing[0];
  expect(url).toBe('https://api.resend.com/emails');
  expect(request.headers['Idempotency-Key']).toMatch(/^mentionmoth-approval-request\/mem_[A-Za-z0-9_-]+\/\d+$/);
  const body = JSON.parse(request.body);
  expect(body.to).toEqual(['owner@example.test', 'second@example.test']);
  expect(body.subject).toBe(`${email} is waiting for MentionMoth approval`);
  expect(body.text).toInclude('Dana Smith');
  expect(body.text).toInclude('https://app.mentionmoth.com/admin');
  // The request creates no access: the row has no access override, as on a normal sign-in.
  expect(await db.prepare('SELECT access, admin FROM members WHERE email=?').get(email)).toMatchObject({ access: null });
  await db.prepare("UPDATE members SET approval_requested_at = now() - interval '11 minutes' WHERE email=?").run(email);
  await expect(requestApproval(db, { email }, { env, send: ok(outgoing) })).resolves.toEqual({ sent: true });
});

test('a failed send can be retried immediately', async () => {
  const email = who(2);
  await expect(requestApproval(db, { email }, { env, send: async () => new Response('{}', { status: 500 }) })).rejects.toMatchObject({ status: 502 });
  const outgoing = [];
  await expect(requestApproval(db, { email }, { env, send: ok(outgoing) })).resolves.toEqual({ sent: true });
  expect(outgoing).toHaveLength(1);
});

test('caps requests across everyone per hour', async () => {
  for (let i = 0; i < 20; i++) await db.prepare('INSERT INTO members (email, approval_requested_at) VALUES (?, now())').run(`waiting-cap${i}@example.test`);
  await expect(requestApproval(db, { email: who(3) }, { env, send: never })).rejects.toMatchObject({ status: 429 });
});

test('names cannot inject markup or extra lines into the subject', () => {
  const message = approvalMessage({ email: 'a@example.test', name: '<img src=x>\r\nBcc: x@y.test', origin: 'https://app.mentionmoth.com' });
  expect(message.subject).not.toMatch(/[\r\n]/);
  expect(message.html).not.toInclude('<img');
});
