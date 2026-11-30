const db = require('./db');

const CLAIM_KEY = 'notification_email_last_hour';
const HOUR_MS = 60 * 60 * 1000;
const EMAIL = /^[A-Za-z0-9][A-Za-z0-9._+%-]{0,63}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,249}[A-Za-z0-9])?\.[A-Za-z]{2,63}$/;

function config(env = process.env) {
  if (env.VERCEL_ENV !== 'production' || env.MM_RESEND_NOTIFICATIONS_ENABLED !== 'true') return null;
  const key = env.RESEND_API_KEY || '';
  const from = (env.MM_RESEND_FROM || '').trim();
  const to = (env.MM_RESEND_TO || '').trim();
  if (!/^re_[A-Za-z0-9_]{8,}$/.test(key) || !EMAIL.test(from) || !EMAIL.test(to) || from.length > 254 || to.length > 254) return null;
  if (from.includes('..') || to.includes('..') || !/(?:@|\.)mentionmoth\.com$/i.test(from)) return null;
  return { key, from, to };
}

async function sendNotificationDigest({ env = process.env, now = Date.now, send = fetch } = {}) {
  const cfg = config(env);
  if (!cfg) return 'disabled';
  const hour = Math.floor(now() / HOUR_MS);
  const end = hour * HOUR_MS;
  // Never backfill: only the last complete UTC hour. No private content leaves the app.
  const { count } = await db.prepare('SELECT count(*) AS count FROM notifications WHERE created_at >= ? AND created_at < ?')
    .get(new Date(end - HOUR_MS), new Date(end));
  if (!count) return 'empty';
  // Claim durably before any network request. Deliberately do not retry ambiguous sends
  // automatically; the in-app alerts remain available. This also handles overlapping cron calls.
  const claim = await db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT (key) DO UPDATE SET value=excluded.value, updated_at=now()
    WHERE settings.value::bigint < excluded.value::bigint RETURNING value`).get(CLAIM_KEY, String(hour));
  if (!claim) return 'already-claimed';

  try {
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.key}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `mentionmoth-notification-digest/${hour}`,
      },
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
      body: JSON.stringify({
        from: `MentionMoth <${cfg.from}>`,
        to: [cfg.to],
        subject: 'MentionMoth notification digest',
        text: `You have ${count} new ${count === 1 ? 'notification' : 'notifications'} in MentionMoth. Sign in to view them:\n\nhttps://app.mentionmoth.com/app#/notifications`,
      }),
    });
    if (response.body) await response.body.cancel().catch(() => {});
    return response.ok ? 'accepted' : 'failed';
  } catch {
    return 'failed'; // Provider bodies, mailbox addresses, and credentials never reach cron output.
  }
}

module.exports = { config, sendNotificationDigest };
