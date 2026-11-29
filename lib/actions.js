// Action items (#34): statuses, edits, notes thread. Kept separate from server.js so it can be unit-tested.
const db = require('./db');

const STATUSES = ['open', 'in_progress', 'blocked', 'done', 'dismissed'];
const CLOSED = new Set(['done', 'dismissed']);
const IMPACTS = ['high', 'medium', 'low'];

db.exec(`CREATE TABLE IF NOT EXISTS action_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action_id INTEGER NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  kind TEXT DEFAULT 'note',          -- note | status (automatic log of status changes)
  created_at TEXT DEFAULT (datetime('now'))
)`);
(function migrate() {
  const have = new Set(db.prepare('PRAGMA table_info(actions)').all().map((c) => c.name));
  if (!have.has('updated_at')) db.exec('ALTER TABLE actions ADD COLUMN updated_at TEXT');
  if (!have.has('closed_at')) db.exec('ALTER TABLE actions ADD COLUMN closed_at TEXT');
})();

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

function list(projectId) { return db.prepare(`${withCounts} WHERE a.project_id=? ${ORDER}`).all(projectId); }

function get(id) {
  const a = db.prepare(`${withCounts} WHERE a.id=?`).get(id);
  if (!a) throw Object.assign(new Error('Action not found'), { status: 404 });
  const question = a.question_id ? db.prepare('SELECT id, text FROM questions WHERE id=?').get(a.question_id) : null;
  return { ...a, question: question || null, notes: notes(id) };
}

function create(projectId, b) {
  const title = String(b.title || '').trim();
  if (!title) throw bad('Title required');
  const id = db.prepare(`INSERT INTO actions (project_id, title, detail, kind, impact, question_id, status, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'))`)
    .run(projectId, title, b.detail || '', b.kind || 'manual', b.impact ? normalizeImpact(b.impact) : 'medium', b.question_id || null,
      b.status ? normalizeStatus(b.status) : 'open').lastInsertRowid;
  return get(Number(id));
}

/** Patch title/detail/impact/kind/question/status. Status changes are logged in the notes thread. */
function update(id, patch) {
  const a = db.prepare('SELECT * FROM actions WHERE id=?').get(id);
  if (!a) throw Object.assign(new Error('Action not found'), { status: 404 });
  const next = { ...a };
  if ('title' in patch) { next.title = String(patch.title || '').trim(); if (!next.title) throw bad('Title required'); }
  if ('detail' in patch) next.detail = String(patch.detail ?? '');
  if ('kind' in patch) next.kind = String(patch.kind ?? '');
  if ('impact' in patch) next.impact = normalizeImpact(patch.impact);
  if ('question_id' in patch) next.question_id = patch.question_id ? Number(patch.question_id) : null;
  if ('status' in patch) next.status = normalizeStatus(patch.status);
  const statusChanged = next.status !== a.status;
  const closedAt = statusChanged ? (isClosed(next.status) ? new Date().toISOString() : null) : a.closed_at;
  db.prepare(`UPDATE actions SET title=?, detail=?, kind=?, impact=?, question_id=?, status=?, closed_at=?, updated_at=datetime('now') WHERE id=?`)
    .run(next.title, next.detail, next.kind, next.impact, next.question_id, next.status, closedAt, id);
  if (statusChanged) addNote(id, `Status: ${label(a.status)} → ${label(next.status)}`, 'status');
  return get(id);
}

function remove(id) { db.prepare('DELETE FROM actions WHERE id=?').run(id); }

function notes(actionId) { return db.prepare('SELECT * FROM action_notes WHERE action_id=? ORDER BY id').all(actionId); }
function addNote(actionId, body, kind = 'note') {
  const text = String(body || '').trim();
  if (!text) throw bad('Note is empty');
  if (!db.prepare('SELECT 1 FROM actions WHERE id=?').get(actionId)) throw Object.assign(new Error('Action not found'), { status: 404 });
  const id = db.prepare('INSERT INTO action_notes (action_id, body, kind) VALUES (?,?,?)').run(actionId, text, kind).lastInsertRowid;
  db.prepare(`UPDATE actions SET updated_at=datetime('now') WHERE id=?`).run(actionId);
  return db.prepare('SELECT * FROM action_notes WHERE id=?').get(id);
}
function deleteNote(noteId) { db.prepare(`DELETE FROM action_notes WHERE id=? AND kind='note'`).run(noteId); }

/**
 * Regenerating the AI plan replaces only untouched AI suggestions:
 * still "open", not manual, and no notes. Anything you've worked on is kept.
 */
function clearUntouchedSuggestions(projectId) {
  return db.prepare(`DELETE FROM actions WHERE project_id=? AND status='open' AND COALESCE(kind,'')<>'manual'
    AND NOT EXISTS (SELECT 1 FROM action_notes n WHERE n.action_id=actions.id)`).run(projectId).changes;
}

function label(s) { return ({ open: 'Open', in_progress: 'In progress', blocked: 'Blocked', done: 'Done', dismissed: "Won't do" })[s] || s; }

module.exports = { STATUSES, IMPACTS, normalizeStatus, normalizeImpact, isClosed, list, get, create, update, remove, notes, addNote, deleteNote, clearUntouchedSuggestions, label };
