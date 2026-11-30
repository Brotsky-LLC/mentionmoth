// Competitors found in an answer (AI) and merged into a project's competitor list. Pure helpers are exported for tests.
const db = require('./db');

const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 80);

/** Does `name` (or any of `terms`) already match one of the project's competitors or the brand itself? */
function matchExisting(name, terms, existing, brandTerms) {
  const keys = new Set([name, ...(terms || [])].map(key).filter(Boolean));
  if ([...(brandTerms || [])].some((b) => keys.has(key(b)))) return { brand: true };
  const hit = (existing || []).find((c) => [c.name, ...(c.terms || [])].some((t) => keys.has(key(t))));
  return hit ? { existing: hit.name } : {};
}

/**
 * Normalise what the model returned: [{ name, aliases }] → [{ name, terms, existing?, brand? }], de-duplicated,
 * without the brand. `existing` marks ones already tracked so the UI can show them as already added.
 */
function normalizeSuggestions(raw, existing, brandTerms) {
  const out = [];
  const seen = new Set();
  for (const r of Array.isArray(raw) ? raw : []) {
    const name = clean(typeof r === 'string' ? r : r?.name);
    if (!name || seen.has(key(name))) continue;
    const terms = [...new Set([name, ...((r?.aliases || r?.terms || []).map(clean))].filter(Boolean))].slice(0, 6);
    const m = matchExisting(name, terms, existing, brandTerms);
    if (m.brand) continue;
    seen.add(key(name));
    out.push({ name, terms, ...(m.existing ? { existing: m.existing } : {}) });
  }
  return out.slice(0, 15);
}

/** Add picked competitors to the list; ones that match an existing competitor gain new terms instead of a duplicate. */
function mergeCompetitors(existing, picks) {
  const list = (existing || []).map((c) => ({ ...c, terms: [...(c.terms || [])] }));
  let added = 0;
  for (const p of picks || []) {
    const name = clean(p.name);
    if (!name) continue;
    const terms = [...new Set([name, ...(p.terms || []).map(clean)].filter(Boolean))];
    const hit = list.find((c) => [c.name, ...c.terms].some((t) => terms.some((x) => key(x) === key(t))));
    if (hit) { for (const t of terms) if (!hit.terms.some((x) => key(x) === key(t))) hit.terms.push(t); continue; }
    list.push({ name, terms });
    added++;
  }
  return { list, added };
}

/** Ask the assistant model which companies or products this answer recommends besides the brand. */
async function fromAnswer(responseId) {
  const or = require('./openrouter');
  const r = await db.prepare(`SELECT r.id, r.content, r.project_id, q.text question FROM responses r JOIN questions q ON q.id=r.question_id WHERE r.id=?`).get(responseId);
  if (!r) throw Object.assign(new Error('Answer not found'), { status: 404 });
  if (!r.content) throw Object.assign(new Error('This answer has no text to read'), { status: 400 });
  const p = await db.prepare('SELECT name, brand_terms, competitor_terms FROM projects WHERE id=?').get(r.project_id);
  const brand = db.json(p.brand_terms, []);
  const existing = db.json(p.competitor_terms, []);
  const res = await or.complete({
    json: true, projectId: r.project_id, maxTokens: 1200,
    messages: [
      { role: 'system', content: 'You find competitors in AI assistant answers. Reply with JSON only.' },
      { role: 'user', content: `Our product: ${p.name} (also written as: ${brand.join(', ') || p.name}).
Question asked: ${r.question}

List every company, product or tool this answer names as an option, recommendation or alternative, other than our product.
Skip generic categories ("spreadsheets", "in-house tools"), platforms only mentioned as integrations, and websites only cited as sources.
For each, give the name as people write it and up to 3 other spellings or domains it may appear as.
Return {"competitors":[{"name":"…","aliases":["…"]}]}.

Answer:
<<<
${r.content.slice(0, 12000)}
>>>` },
    ],
  });
  return { suggestions: normalizeSuggestions(res.json?.competitors, existing, brand), cost: res.cost || 0, model: res.model };
}

/** Add picked competitors to the answer's project and re-score stored answers. */
async function addToProject(projectId, picks) {
  const p = await db.prepare('SELECT competitor_terms FROM projects WHERE id=?').get(projectId);
  if (!p) throw Object.assign(new Error('Project not found'), { status: 404 });
  const { list, added } = mergeCompetitors(db.json(p.competitor_terms, []), picks);
  await db.prepare('UPDATE projects SET competitor_terms=? WHERE id=?').run(JSON.stringify(list), projectId);
  const rescored = await require('./runner').reanalyzeProject(projectId);
  return { added, competitors: list, rescored };
}

module.exports = { normalizeSuggestions, mergeCompetitors, matchExisting, fromAnswer, addToProject };
