// People who use the app, managed at /admin. See lib/access.js decide() for how rows affect access.
const db = require('./db');
const { adminList, decide, isAllowed } = require('./access');

const norm = (e) => String(e || '').trim().toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const bad = (status, message) => Object.assign(new Error(message), { status });
/** Whether the default access alone lets these emails in. */
const byDefault = (emails) => { const p = require('./accessPolicy').allowFor(); return p.anyone || isAllowed(emails, p.list); };

/** Rows for these emails (a person can have several verified emails). */
async function rowsFor(emails) {
  await require('./accessPolicy').load(); // decide() reads the default access right after this
  const list = (emails || []).map(norm).filter(Boolean);
  if (!list.length) return [];
  return db.prepare('SELECT * FROM members WHERE email = ANY(?::text[])').all(list);
}

/** Record a sign-in (also for people who were refused, so an admin can let them in). Never changes access or admin. */
async function recordSignIn({ email, name, imageUrl, clerkUserId }) {
  const e = norm(email);
  if (!e) return;
  await db.prepare(`INSERT INTO members (email, name, image_url, clerk_user_id, last_seen_at) VALUES (?,?,?,?, now())
    ON CONFLICT (email) DO UPDATE SET name = COALESCE(members.name, EXCLUDED.name), image_url = EXCLUDED.image_url,
      clerk_user_id = EXCLUDED.clerk_user_id, last_seen_at = now()`).run(e, name || null, imageUrl || null, clerkUserId || null);
}

/** Everyone for the /admin table, with what they effectively get (owner / admin / access). */
async function list() {
  await require('./accessPolicy').load();
  const owners = adminList();
  const rows = await db.prepare('SELECT * FROM members ORDER BY last_seen_at DESC NULLS LAST, created_at DESC').all();
  // Owners who never signed in still show, so it's clear who can't be removed.
  for (const o of owners) if (!rows.some((r) => r.email === o)) rows.push({ email: o, name: null, admin: 1, access: null, created_at: null, last_seen_at: null, virtual: true });
  return rows.map((r) => {
    const d = decide([r.email], r.virtual ? [] : [r]);
    return {
      email: r.email, name: r.name, image_url: r.image_url || null, admin: !!d.admin || Number(r.admin) === 1, owner: d.owner,
      access: r.access || null, // null = by domain rule
      can_sign_in: d.ok, by_domain: !r.access && byDefault([r.email]),
      created_at: r.created_at, last_seen_at: r.last_seen_at, added_by: r.added_by || null, signed_in: !!r.last_seen_at,
    };
  });
}

/** Add someone ahead of their first sign-in. */
async function add({ email, name, admin, access }, actor) {
  const e = norm(email);
  if (!EMAIL.test(e)) throw bad(400, 'Enter a valid email address');
  if ((await rowsFor([e])).length) throw bad(409, `${e} is already on the list`);
  await db.prepare('INSERT INTO members (email, name, admin, access, added_by) VALUES (?,?,?,?,?)')
    .run(e, String(name || '').trim() || null, admin ? 1 : 0, access === 'blocked' ? 'blocked' : 'allowed', norm(actor) || null);
  return (await list()).find((m) => m.email === e);
}

/** Change name / admin / access. Owners can't be changed here, and nobody can remove their own admin or access. */
async function update(email, patch, actor) {
  const e = norm(email);
  if (adminList().includes(e)) throw bad(400, `${e} is an owner (MM_ADMIN_EMAILS); change that in Vercel`);
  const self = e === norm(actor);
  if (self && (patch.admin === false || patch.access === 'blocked')) throw bad(400, "You can't remove your own admin rights or access");
  const [row] = await rowsFor([e]);
  if (!row) throw bad(404, 'No such person');
  const name = 'name' in patch ? (String(patch.name || '').trim() || null) : row.name;
  const admin = 'admin' in patch ? (patch.admin ? 1 : 0) : row.admin;
  const access = 'access' in patch ? (patch.access === 'allowed' || patch.access === 'blocked' ? patch.access : null) : row.access;
  await db.prepare('UPDATE members SET name=?, admin=?, access=? WHERE email=?').run(name, admin, access, e);
  forget();
  return (await list()).find((m) => m.email === e);
}

/** Remove a row: the person falls back to the domain rule (and reappears on their next sign-in). */
async function remove(email, actor) {
  const e = norm(email);
  if (adminList().includes(e)) throw bad(400, `${e} is an owner (MM_ADMIN_EMAILS); change that in Vercel`);
  if (e === norm(actor)) throw bad(400, "You can't remove yourself");
  const { changes } = await db.prepare('DELETE FROM members WHERE email=?').run(e);
  if (!changes) throw bad(404, 'No such person');
  forget();
  return { ok: true };
}

/** Drop this server's cached access decisions so edits apply on the next request (other instances: within a minute). */
function forget() { globalThis.__mmAccess?.clear?.(); }

module.exports = { rowsFor, recordSignIn, list, add, update, remove };
