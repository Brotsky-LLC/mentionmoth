// Who may use the app. Sign-in is Clerk; access is decided here, so the database (and the OpenRouter key in it)
// stays private until organizations (with invites) replace this list.
//
// Default access (who gets in without being added one by one) is set at /admin → People (lib/accessPolicy.js).
// Until an admin saves it, it's MM_ALLOWED_EMAILS: comma-separated emails and/or "@domain" entries
// (default: anyone at brotskydesigns.com).
// MM_ADMIN_EMAILS: comma-separated emails of owners: always allowed and always admin (they can't be locked out from /admin).
//   Default: brandon@brotskydesigns.com.
// The members table (managed at /admin) adds people, blocks people and makes admins; see decide() below.
// Without Clerk keys the app runs in local mode: no sign-in, everything allowed (your localhost).

const clerkEnabled = () => Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);

function allowList(raw = process.env.MM_ALLOWED_EMAILS) {
  return String(raw ?? '@brotskydesigns.com').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/** True when any of the user's verified emails matches the allow list. */
function isAllowed(emails, list = allowList()) {
  return (emails || []).some((e) => {
    const email = String(e || '').toLowerCase();
    const domain = email.slice(email.lastIndexOf('@'));
    return list.includes(email) || list.includes(domain);
  });
}

function adminList(raw = process.env.MM_ADMIN_EMAILS) {
  return String(raw ?? 'brandon@brotskydesigns.com').split(',').map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@') && !s.startsWith('@'));
}

/** True when one of the user's verified emails is an admin email (exact match: whole domains can't be admins). */
function isAdmin(emails, list = adminList()) {
  return (emails || []).some((e) => list.includes(String(e || '').toLowerCase()));
}

/**
 * Who gets in, and who is an admin. `members` are this person's rows in the members table (one per verified email).
 * Owners (MM_ADMIN_EMAILS) always get in as admins. Otherwise a 'blocked' row refuses access; an 'allowed' row or the
 * MM_ALLOWED_EMAILS list lets them in; an admin flag only counts for people who get in.
 */
function decide(emails, members = [], options = {}) {
  const admins = options.admins ?? adminList();
  // Without an explicit list, follow the saved default access (loaded by members.rowsFor before each check).
  const policy = options.allow ? { list: options.allow, anyone: !!options.anyone } : require('./accessPolicy').allowFor();
  if (isAdmin(emails, admins)) return { ok: true, admin: true, owner: true };
  if (members.some((m) => m.access === 'blocked')) return { ok: false, admin: false, owner: false };
  const ok = members.some((m) => m.access === 'allowed') || (policy.anyone && (emails || []).length > 0) || isAllowed(emails, policy.list);
  return { ok, admin: ok && members.some((m) => Number(m.admin) === 1), owner: false };
}

/** Verified email addresses from a Clerk user object. */
const verifiedEmails = (user) => (user?.emailAddresses || [])
  .filter((a) => a.verification?.status === 'verified')
  .map((a) => a.emailAddress);

module.exports = { clerkEnabled, allowList, isAllowed, adminList, isAdmin, decide, verifiedEmails };
