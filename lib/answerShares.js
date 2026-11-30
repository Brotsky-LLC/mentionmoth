// One deliberately published, read-only snapshot per answer. No project/report data is serialized.
const { randomBytes } = require('node:crypto');
const db = require('./db');
const free = require('./freeQuota');

const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const fail = (status, message) => Object.assign(new Error(message), { status });

function canManage(ctx) {
  if (free.configuredOrg()) free.requireOrg(ctx);
  return Boolean(ctx?.admin || (free.configuredOrg() && ctx?.orgAdmin));
}

async function status(projectId, answerId, ctx) {
  const manage = canManage(ctx);
  const row = await db.prepare(`SELECT r.status, r.content, s.token
    FROM responses r LEFT JOIN answer_shares s ON s.answer_id=r.id
    WHERE r.id=? AND r.project_id=?`).get(answerId, projectId);
  if (!row) throw fail(404, 'Answer not found in this project.');
  return {
    visibility: row.token ? 'anyone' : 'private',
    canManage: manage,
    canPublish: manage && row.status === 'ok' && Boolean(row.content?.trim()),
    ...(manage && row.token ? { token: row.token } : {}),
  };
}

async function publish(projectId, answerId, body, ctx) {
  if (!canManage(ctx)) throw fail(403, 'Only an admin can publish a public answer link.');
  if (body?.visibility !== 'anyone' || body?.confirmed !== true) {
    throw fail(400, 'Confirm you want anyone with the link to view this answer.');
  }
  return db.tx(async () => {
    const row = await db.prepare(`SELECT r.status, r.content, COALESCE(NULLIF(r.resolved_model,''), r.model_id) model, q.text question
      FROM responses r JOIN questions q ON q.id=r.question_id AND q.project_id=r.project_id
      WHERE r.id=? AND r.project_id=? FOR UPDATE OF r`).get(answerId, projectId);
    if (!row) throw fail(404, 'Answer not found in this project.');
    if (row.status !== 'ok' || !row.content?.trim()) throw fail(409, 'Only a completed answer with text can be shared.');
    // Repeat clicks return the existing token and never overwrite the originally shared text.
    await db.prepare(`INSERT INTO answer_shares (answer_id, token, question, model, content)
      VALUES (?,?,?,?,?) ON CONFLICT (answer_id) DO NOTHING`)
      .run(answerId, randomBytes(24).toString('base64url'), row.question, row.model, row.content);
    return status(projectId, answerId, ctx);
  });
}

async function revoke(projectId, answerId, token, ctx) {
  if (!canManage(ctx)) throw fail(403, 'Only an admin can revoke a public answer link.');
  if (typeof token !== 'string' || !TOKEN.test(token)) throw fail(400, 'Invalid share link.');
  const result = await db.prepare(`DELETE FROM answer_shares s USING responses r
    WHERE s.answer_id=r.id AND r.id=? AND r.project_id=? AND s.token=?`).run(answerId, projectId, token);
  const current = await status(projectId, answerId, ctx);
  if (!result.changes && current.visibility === 'anyone') throw fail(409, 'This link changed. Reopen sharing settings to manage the current link.');
  return current;
}

async function readPublic(token) {
  if (typeof token !== 'string' || !TOKEN.test(token)) return null;
  return (await db.prepare('SELECT question, model, content FROM answer_shares WHERE token=?').get(token)) || null;
}

module.exports = { status, publish, revoke, readPublic };
