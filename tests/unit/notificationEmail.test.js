import { afterEach, expect, test } from 'bun:test';
import db from '../../lib/db';
import { config, sendNotificationDigest } from '../../lib/notificationEmail';

const env = {
  VERCEL_ENV: 'production',
  MM_RESEND_NOTIFICATIONS_ENABLED: 'true',
  RESEND_API_KEY: 're_fixture_not_a_real_key',
  MM_RESEND_FROM: 'alerts@mail.mentionmoth.com',
  MM_RESEND_TO: 'authorized@example.test',
};
const now = () => Date.parse('2099-01-01T11:03:00Z');
const add = (createdAt) => db.prepare('INSERT INTO notifications(title,body,link,created_at) VALUES (?,?,?,?) RETURNING id')
  .get('Private project', 'Sensitive message', 'https://private.example.test', new Date(createdAt));

afterEach(async () => {
  await db.prepare("DELETE FROM notifications WHERE title='Private project'").run();
  await db.prepare("DELETE FROM settings WHERE key='notification_email_last_hour'").run();
});

test('Resend digest fails closed outside Production and without explicit valid settings', async () => {
  for (const changes of [
    { VERCEL_ENV: 'preview' }, { VERCEL_ENV: undefined }, { MM_RESEND_NOTIFICATIONS_ENABLED: 'false' },
    { RESEND_API_KEY: '' }, { MM_RESEND_TO: '' }, { MM_RESEND_FROM: 'alerts@aliasmentionmoth.com' },
    { MM_RESEND_TO: 'one@example.test,two@example.test' }, { MM_RESEND_FROM: 'alerts@mentionmoth.com\nCC: someone@example.test' },
  ]) {
    expect(config({ ...env, ...changes })).toBeNull();
    expect(await sendNotificationDigest({ env: { ...env, ...changes }, send: () => { throw new Error('Unexpected request'); } })).toBe('disabled');
  }
});

test('only one overlapping sender can submit a digest containing counts but no stored alert data', async () => {
  await add('2099-01-01T09:59:59Z');
  await add('2099-01-01T10:00:00Z');
  await add('2099-01-01T10:59:59Z');
  await add('2099-01-01T11:00:00Z');
  const outgoing = [];
  const send = async (...args) => { outgoing.push(args); return new Response('{}', { status: 200 }); };
  const out = await Promise.all(Array.from({ length: 4 }, () => sendNotificationDigest({ env, now, send })));
  expect(out.filter((result) => result === 'accepted')).toHaveLength(1);
  expect(outgoing).toHaveLength(1);
  const [url, request] = outgoing[0];
  expect(url).toBe('https://api.resend.com/emails');
  expect(request.redirect).toBe('error');
  expect(request.headers['Idempotency-Key']).toBe(`mentionmoth-notification-digest/${Math.floor(now() / 3600000)}`);
  const body = JSON.parse(request.body);
  expect(body.to).toEqual([env.MM_RESEND_TO]);
  expect(body.text).toInclude('2 new notifications');
  expect(body.text).toInclude('https://app.mentionmoth.com/app#/notifications');
  for (const privateValue of ['Private project', 'Sensitive message', 'private.example.test', env.RESEND_API_KEY]) {
    expect(request.body).not.toInclude(privateValue);
  }
});

test('ignores empty hours and does not retry ambiguous delivery', async () => {
  let calls = 0;
  const send = async () => { calls++; throw new Error('Possibly already accepted with a private provider response'); };
  expect(await sendNotificationDigest({ env, now, send })).toBe('empty');
  await add('2099-01-01T10:03:00Z');
  expect(await sendNotificationDigest({ env, now, send })).toBe('failed');
  expect(await sendNotificationDigest({ env, now, send })).toBe('already-claimed');
  expect(calls).toBe(1);
});
