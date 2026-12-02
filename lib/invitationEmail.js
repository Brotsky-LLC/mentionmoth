// Emails a team invitation link through Resend. Opt-in: without MM_RESEND_INVITES_ENABLED=true,
// a valid RESEND_API_KEY and a verified mentionmoth.com sender, nothing is sent and the Team page
// falls back to a link the inviter copies and sends themselves (self-hosted installs keep working).
const EMAIL = /^[A-Za-z0-9][A-Za-z0-9._+%-]{0,63}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,249}[A-Za-z0-9])?\.[A-Za-z]{2,63}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function appOrigin(env) {
  try {
    const url = new URL(env.MM_APP_ORIGIN || env.NEXT_PUBLIC_APP_URL || 'https://app.mentionmoth.com');
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    if (url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) return null;
    return url.origin;
  } catch { return null; }
}

function invitationEmailConfig(env = process.env) {
  if (env.MM_RESEND_INVITES_ENABLED !== 'true') return null;
  const key = env.RESEND_API_KEY || '';
  const from = (env.MM_RESEND_FROM || '').trim();
  const origin = appOrigin(env);
  if (!/^re_[A-Za-z0-9_]{8,}$/.test(key) || !EMAIL.test(from) || from.length > 254 || from.includes('..')) return null;
  if (!/(?:@|\.)mentionmoth\.com$/i.test(from) || !origin) return null;
  return { key, from, origin };
}

// Organization names are user-written: keep them on one line and out of HTML markup.
const oneLine = (text) => String(text ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
const html = (text) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function invitationMessage({ organizationName, link }) {
  const org = oneLine(organizationName) || 'a team';
  const text = [
    `You've been invited to join ${org} on MentionMoth.`,
    '',
    'Accept the invitation:',
    link,
    '',
    'Sign in with this email address to accept. The link works once and expires in 7 days.',
    "If you weren't expecting this, you can ignore this email.",
  ].join('\n');
  const body = `<p>You've been invited to join <strong>${html(org)}</strong> on MentionMoth.</p>
<p><a href="${html(link)}">Accept the invitation</a></p>
<p>Sign in with this email address to accept. The link works once and expires in 7 days.</p>
<p style="color:#666">If you weren't expecting this, you can ignore this email.</p>`;
  return { subject: `Join ${org} on MentionMoth`, text, html: body };
}

/** @returns {Promise<'disabled' | 'sent' | 'failed'>} */
async function sendInvitationEmail({ to, organizationName, invitationId, secret, sendNumber = 0 }, { env = process.env, send = fetch } = {}) {
  const cfg = invitationEmailConfig(env);
  if (!cfg) return 'disabled';
  if (typeof to !== 'string' || !EMAIL.test(to) || !SECRET.test(secret ?? '') || !UUID.test(invitationId ?? '')
    || !Number.isSafeInteger(sendNumber) || sendNumber < 0) return 'failed';
  const message = invitationMessage({ organizationName, link: `${cfg.origin}/sign-in/organization-invite#${secret}` });
  // Each resend is a new message with a new link, so it gets its own key.
  return deliver(cfg, { to: [to], ...message }, `mentionmoth-invitation/${invitationId}${sendNumber ? `/resend-${sendNumber}` : ''}`, send);
}

/** One Resend request. Never surfaces provider bodies or the key. @returns {Promise<'sent' | 'failed'>} */
async function deliver(cfg, message, idempotencyKey, send = fetch) {
  try {
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
      body: JSON.stringify({ from: `MentionMoth <${cfg.from}>`, ...message }),
    });
    if (response.body) await response.body.cancel().catch(() => {});
    return response.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

module.exports = { EMAIL, deliver, html, oneLine, invitationEmailConfig, invitationMessage, sendInvitationEmail };
