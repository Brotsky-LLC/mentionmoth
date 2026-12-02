// Small fixtures shared by unit tests. All of them write to the temp DB from setup.js.
const db = require('../../lib/db');

async function makeProject(fields = {}) {
  const id = (await db.prepare(`INSERT INTO projects (name, brand_terms) VALUES (?, ?)`).run(fields.name || 'Test project', JSON.stringify(fields.brand_terms || ['Acme']))).lastInsertRowid;
  const rest = { ...fields }; delete rest.name; delete rest.brand_terms;
  for (const [k, v] of Object.entries(rest)) await db.prepare(`UPDATE projects SET ${k}=? WHERE id=?`).run(v, id);
  return id;
}
async function makeQuestion(projectId, text = 'What is the best tool?', fields = {}) {
  const id = (await db.prepare('INSERT INTO questions (project_id, text) VALUES (?,?)').run(projectId, text)).lastInsertRowid;
  for (const [k, v] of Object.entries(fields)) await db.prepare(`UPDATE questions SET ${k}=? WHERE id=?`).run(v, id);
  return id;
}

// Core tests must not depend on which billing provider is installed. This one gives the
// organization plans fixed project limits for the rest of the test file, then restores the original.
const testProjectLimits = Object.freeze({ free: 1, starter: 3, team: 10, agency: null });
function useTestBillingProvider(limits = testProjectLimits) {
  const { afterAll } = require('bun:test');
  const billing = require('../../lib/extensions/billing');
  const previous = billing.billingProvider();
  billing.setBillingProvider({ id: 'test-billing', entitlements: { projectLimit: (plan) => Object.hasOwn(limits, plan) ? limits[plan] : 0 } });
  afterAll(() => billing.setBillingProvider(previous));
}

module.exports = { db, makeProject, makeQuestion, useTestBillingProvider };
