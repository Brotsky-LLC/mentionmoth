// Someone signed in but not approved can ask the MentionMoth admins (MM_ADMIN_EMAILS) again by email.
// Uses the same Resend settings as invitation email; without them there is no button and nothing is sent.
const { adminList } = require('./access');
const { EMAIL, deliver, html, oneLine, invitationEmailConfig } = require('./invitationEmail');

const COOLDOWN_MINUTES = 10;
const HOURLY_LIMIT = 20; // across everyone, so new sign-ups can't flood the admins
const fail = (status, message) => Object.assign(new Error(message), { status });

function approvalRequestConfig(env = process.env) {
  const cfg = invitationEmailConfig(env);
  const admins = adminList(env.MM_ADMIN_EMAILS).filter((e) => EMAIL.test(e)).slice(0, 10);
  return cfg && admins.length ? { ...cfg, admins } : null;
}

function approvalMessage({ email, name, origin }) {
  const who = oneLine(name) ? `${oneLine(name)} (${email})` : email;
  const link = `${origin}/admin`;
  return {
    subject: `${email} is waiting for MentionMoth approval`,
    text: `${who} signed in to MentionMoth and is waiting for approval.\n\nReview access:\n${link}\n\nIf you don't recognize this person, you can ignore this email.`,
    html: `<p><strong>${html(who)}</strong> signed in to MentionMoth and is waiting for approval.</p>
<p><a href="${html(link)}">Review access</a></p>
<p style="color:#666">If you don't recognize this person, you can ignore this email.</p>`,
  };
}

/** @returns {Promise<{ sent: true }>} or throws { status, message } */
async function requestApproval(db, { email, name }, { env = process.env, send = fetch } = {}) {
  const cfg = approvalRequestConfig(env);
  if (!cfg) throw fail(503, 'Approval requests aren’t available here. Contact your MentionMoth admin directly.');
  const address = String(email || '').trim().toLowerCase();
  if (!EMAIL.test(address) || address.length > 254) throw fail(403, 'Verify your account email, then try again.');
  const { recent } = await db.prepare(`SELECT count(*) AS recent FROM members WHERE approval_requested_at > now() - interval '1 hour'`).get();
  if (Number(recent) >= HOURLY_LIMIT) throw fail(429, 'Too many approval requests right now. Try again in an hour.');
  // Claim the cooldown durably before sending, so double clicks and parallel tabs send once.
  const claim = await db.prepare(`INSERT INTO members (email, approval_requested_at) VALUES (?, now())
    ON CONFLICT (email) DO UPDATE SET approval_requested_at = now()
    WHERE members.approval_requested_at IS NULL OR members.approval_requested_at <= now() - make_interval(mins => ?)
    RETURNING id, extract(epoch FROM approval_requested_at)::bigint AS at`).get(address, COOLDOWN_MINUTES);
  if (!claim) throw fail(429, `You asked less than ${COOLDOWN_MINUTES} minutes ago. Try again shortly.`);
  const result = await deliver(cfg, { to: cfg.admins, ...approvalMessage({ email: address, name, origin: cfg.origin }) },
    `mentionmoth-approval-request/${claim.id}/${claim.at}`, send);
  if (result !== 'sent') {
    // Let them retry right away; nothing reached the admins.
    await db.prepare('UPDATE members SET approval_requested_at = NULL WHERE id = ?').run(claim.id);
    throw fail(502, 'Couldn’t send your request. Try again in a moment.');
  }
  return { sent: true };
}

module.exports = { approvalRequestConfig, approvalMessage, requestApproval };
