// Who may use the app. Sign-in is Clerk; access is decided here, so the database (and the OpenRouter key in it)
// stays private until organizations (with invites) replace this list.
//
// MM_ALLOWED_EMAILS: comma-separated emails and/or "@domain" entries. Default: anyone at brotskydesigns.com.
// MM_ADMIN_EMAILS: comma-separated emails of admins (internal tools such as Prompt this spot). Default: brandon@brotskydesigns.com.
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

/** Verified email addresses from a Clerk user object. */
const verifiedEmails = (user) => (user?.emailAddresses || [])
  .filter((a) => a.verification?.status === 'verified')
  .map((a) => a.emailAddress);

module.exports = { clerkEnabled, allowList, isAllowed, adminList, isAdmin, verifiedEmails };
