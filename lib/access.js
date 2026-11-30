// Who may use the app. Sign-in is Clerk; access is decided here, so the database (and the OpenRouter key in it)
// stays private until organizations (with invites) replace this list.
//
// MM_ALLOWED_EMAILS: comma-separated emails and/or "@domain" entries. Default: anyone at brotskydesigns.com.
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

/** Verified email addresses from a Clerk user object. */
const verifiedEmails = (user) => (user?.emailAddresses || [])
  .filter((a) => a.verification?.status === 'verified')
  .map((a) => a.emailAddress);

module.exports = { clerkEnabled, allowList, isAllowed, verifiedEmails };
