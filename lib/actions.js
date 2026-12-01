// Action items (#34): statuses, edits, notes thread. Kept separate from server.js so it can be unit-tested.
const db = require('./db');

const STATUSES = ['open', 'in_progress', 'blocked', 'done', 'dismissed'];
const CLOSED = new Set(['done', 'dismissed']);
const IMPACTS = ['high', 'medium', 'low'];

// Tables: actions, action_notes (lib/schema.js).

const bad = (message) => Object.assign(new Error(message), { status: 400 });

function normalizeStatus(s) {
  const v = String(s ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!STATUSES.includes(v)) throw bad(`Unknown status "${s}". Use one of: ${STATUSES.join(', ')}`);
  return v;
}
function normalizeImpact(s) {
  const v = String(s ?? '').trim().toLowerCase();
  if (!IMPACTS.includes(v)) throw bad(`Unknown impact "${s}". Use one of: ${IMPACTS.join(', ')}`);
  return v;
}
const isClosed = (status) => CLOSED.has(status);

const withCounts = `SELECT a.*, (SELECT COUNT(*) FROM action_notes n WHERE n.action_id=a.id AND n.kind='note') note_count FROM actions a`;
const ORDER = `ORDER BY CASE a.status WHEN 'in_progress' THEN 0 WHEN 'blocked' THEN 1 WHEN 'open' THEN 2 WHEN 'done' THEN 3 ELSE 4 END,
  CASE a.impact WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, a.id`;

async function list(projectId) { return await db.prepare(`${withCounts} WHERE a.project_id=? ${ORDER}`).all(projectId); }

async function get(id) {
  const a = await db.prepare(`${withCounts} WHERE a.id=?`).get(id);
  if (!a) throw Object.assign(new Error('Action not found'), { status: 404 });
  const question = a.question_id ? await db.prepare('SELECT id, text FROM questions WHERE id=? AND project_id=?').get(a.question_id, a.project_id) : null;
  return { ...a, question: question || null, notes: await notes(id) };
}

async function create(projectId, b) {
  const title = String(b.title || '').trim();
  if (!title) throw bad('Title required');
  const id = (await db.prepare(`INSERT INTO actions (project_id, title, detail, kind, impact, question_id, status, updated_at) VALUES (?,?,?,?,?,?,?,now())`)
    .run(projectId, title, b.detail || '', b.kind || 'manual', b.impact ? normalizeImpact(b.impact) : 'medium', b.question_id || null,
      b.status ? normalizeStatus(b.status) : 'open')).lastInsertRowid;
  return await get(id);
}

/** Patch title/detail/impact/kind/question/status. Status changes are logged in the notes thread. */
async function update(id, patch) {
  const a = await db.prepare('SELECT * FROM actions WHERE id=?').get(id);
  if (!a) throw Object.assign(new Error('Action not found'), { status: 404 });
  const next = { ...a };
  if ('title' in patch) { next.title = String(patch.title || '').trim(); if (!next.title) throw bad('Title required'); }
  if ('detail' in patch) next.detail = String(patch.detail ?? '');
  if ('kind' in patch) next.kind = String(patch.kind ?? '');
  if ('impact' in patch) next.impact = normalizeImpact(patch.impact);
  if ('question_id' in patch) next.question_id = patch.question_id ? String(patch.question_id) : null;
  if ('status' in patch) next.status = normalizeStatus(patch.status);
  const statusChanged = next.status !== a.status;
  const closedAt = statusChanged ? (isClosed(next.status) ? new Date().toISOString() : null) : a.closed_at;
  await db.prepare(`UPDATE actions SET title=?, detail=?, kind=?, impact=?, question_id=?, status=?, closed_at=?, updated_at=now() WHERE id=?`)
    .run(next.title, next.detail, next.kind, next.impact, next.question_id, next.status, closedAt, id);
  if (statusChanged) await addNote(id, `Status: ${label(a.status)} → ${label(next.status)}`, 'status');
  return await get(id);
}

async function remove(id) { await db.prepare('DELETE FROM actions WHERE id=?').run(id); }

async function notes(actionId) { return await db.prepare('SELECT * FROM action_notes WHERE action_id=? ORDER BY seq').all(actionId); }
async function addNote(actionId, body, kind = 'note') {
  const text = String(body || '').trim();
  if (!text) throw bad('Note is empty');
  if (!(await db.prepare('SELECT 1 FROM actions WHERE id=?').get(actionId))) throw Object.assign(new Error('Action not found'), { status: 404 });
  const id = (await db.prepare('INSERT INTO action_notes (action_id, body, kind) VALUES (?,?,?)').run(actionId, text, kind)).lastInsertRowid;
  await db.prepare(`UPDATE actions SET updated_at=now() WHERE id=?`).run(actionId);
  return await db.prepare('SELECT * FROM action_notes WHERE id=?').get(id);
}
async function deleteNote(noteId) { await db.prepare(`DELETE FROM action_notes WHERE id=? AND kind='note'`).run(noteId); }

/**
 * Regenerating the AI plan replaces only untouched AI suggestions:
 * still "open", not manual, and no notes. Anything you've worked on is kept.
 */
async function clearUntouchedSuggestions(projectId) {
  return (await db.prepare(`DELETE FROM actions WHERE project_id=? AND status='open' AND COALESCE(kind,'')<>'manual'
    AND NOT EXISTS (SELECT 1 FROM action_notes n WHERE n.action_id=actions.id)`).run(projectId)).changes;
}

function label(s) { return ({ open: 'Open', in_progress: 'In progress', blocked: 'Blocked', done: 'Done', dismissed: "Won't do" })[s] || s; }

module.exports = { STATUSES, IMPACTS, normalizeStatus, normalizeImpact, isClosed, list, get, create, update, remove, notes, addNote, deleteNote, clearUntouchedSuggestions, label };
