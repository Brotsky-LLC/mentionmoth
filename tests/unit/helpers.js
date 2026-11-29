// Small fixtures shared by unit tests. All of them write to the temp DB from setup.js.
const db = require('../../lib/db');

function makeProject(fields = {}) {
  const id = db.prepare(`INSERT INTO projects (name, brand_terms) VALUES (?, ?)`).run(fields.name || 'Test project', JSON.stringify(fields.brand_terms || ['Acme'])).lastInsertRowid;
  const rest = { ...fields }; delete rest.name; delete rest.brand_terms;
  for (const [k, v] of Object.entries(rest)) db.prepare(`UPDATE projects SET ${k}=? WHERE id=?`).run(v, id);
  return Number(id);
}
function makeQuestion(projectId, text = 'What is the best tool?', fields = {}) {
  const id = Number(db.prepare('INSERT INTO questions (project_id, text) VALUES (?,?)').run(projectId, text).lastInsertRowid);
  for (const [k, v] of Object.entries(fields)) db.prepare(`UPDATE questions SET ${k}=? WHERE id=?`).run(v, id);
  return id;
}

module.exports = { db, makeProject, makeQuestion };
