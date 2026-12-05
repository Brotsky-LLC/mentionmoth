// Default access to MentionMoth: who may sign in without being added one by one at /admin → People.
//   'list'        anyone whose verified email or email domain is on the list (e.g. "@brotskydesigns.com")
//   'invite_only' only owners, people marked Allowed at /admin, and people who accept an organization invite
//   'anyone'      anyone who signs in with a verified email
// Blocked people are always refused and owners (MM_ADMIN_EMAILS) always get in, whatever the mode.
// Saved in the settings table; until an admin saves one, the list comes from MM_ALLOWED_EMAILS.
const db = require('./db');
const { allowList } = require('./access');

const KEY = 'access_policy';
const MODES = ['list', 'invite_only', 'anyone'];
const TTL_MS = 30_000;
const ENTRY = /^(?:[^\s@,]+@[^\s@,]+\.[^\s@,]+|@[^\s@,]+\.[^\s@,]+)$/;
const bad = (status, message) => Object.assign(new Error(message), { status });
const cache = (globalThis.__mmAccessPolicy ||= { value: null, at: 0 });

const fromEnvironment = () => ({ mode: 'list', entries: allowList(), source: 'environment' });

function parse(raw) {
  try {
    const v = JSON.parse(raw);
    if (MODES.includes(v?.mode) && Array.isArray(v.entries)) return { mode: v.mode, entries: v.entries.filter((e) => typeof e === 'string' && ENTRY.test(e)), source: 'admin' };
  } catch { /* fall through */ }
  return null;
}

/** The policy in force, read from the database at most every 30 seconds per server. */
async function load({ fresh = false } = {}) {
  if (!fresh && cache.value && Date.now() - cache.at < TTL_MS) return cache.value;
  let value = fromEnvironment();
  try { value = parse(await db.getSetting(KEY)) ?? value; } catch { /* keep the last good value or the environment */ if (cache.value) value = cache.value; }
  cache.value = value; cache.at = Date.now();
  return value;
}

/** The last loaded policy, for synchronous checks (decide()). */
const current = () => cache.value ?? fromEnvironment();

/** What decide() should treat as "on the allow list" under this policy. */
function allowFor(policy = current()) {
  if (policy.mode === 'anyone') return { anyone: true, list: [] };
  if (policy.mode === 'invite_only') return { anyone: false, list: [] };
  return { anyone: false, list: policy.entries };
}

/** Admin: change the default access. Entries are emails or "@domain" (lower-cased, deduplicated). */
async function save(input) {
  if (!input || !MODES.includes(input.mode)) throw bad(400, 'Choose who can sign in by default.');
  const raw = Array.isArray(input.entries) ? input.entries : String(input.entries ?? '').split(/[\s,]+/);
  const entries = [...new Set(raw.map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
  const invalid = entries.find((e) => !ENTRY.test(e));
  if (invalid) throw bad(400, `“${invalid}” isn’t an email or an @domain.`);
  if (entries.length > 200) throw bad(400, 'Keep the list to 200 emails or domains.');
  if (input.mode === 'list' && !entries.length) throw bad(400, 'Add at least one email or @domain, or choose Invite only.');
  await db.setSetting(KEY, JSON.stringify({ mode: input.mode, entries }));
  globalThis.__mmAccess?.clear?.();
  return load({ fresh: true });
}

module.exports = { MODES, load, current, allowFor, save };
