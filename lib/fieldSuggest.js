// AI suggestions for individual project settings fields.
// Each suggestion is drafted from the project's own data (its current form values, tracked questions,
// and what stored answers say) and comes back as the field's full new text, ready to preview and apply.
// Pure helpers are exported for tests.
const db = require('./db');
const { normalizeDomain } = require('./autofill');
const { mergeCompetitors } = require('./competitors');

const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const str = (x, n = 300) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const J = (s, f) => { if (s == null || s === '') return f; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return f; } };

/** What each field asks the model for, and the shape of `value` in its JSON reply. */
const FIELDS = {
  name: { label: 'Project name', shape: '"value": string', ask: 'Suggest the product or brand name exactly as the company writes it. Keep it short (max 6 words).' },
  description: { label: 'Description', shape: '"value": string', ask: 'Write one plain sentence saying what the product is and who it is for (max 30 words). No marketing fluff.' },
  target_domain: { label: 'Your domain', shape: '"value": string', ask: "Suggest the product's own website domain (bare hostname like example.com, no scheme or path). Leave it empty if you are not sure." },
  brand_terms: { label: 'Brand terms', shape: '"value": [string]', ask: 'List the names, spellings, domains and product names people use for this brand, so answers that mention it are counted. Include the current terms plus any missing ones. Max 10. Never include competitor names or generic words.' },
  exclude_terms: { label: 'Exclude phrases', shape: '"value": [string]', ask: 'List phrases that contain a brand term but do NOT refer to this brand (common words, other companies or idioms with the same name), so they are not counted as mentions. Max 8. Return an empty list if the brand name is unambiguous.' },
  competitors: { label: 'Competitors', shape: '"value": [{"name": string, "aliases": [string]}]', ask: 'List the real, direct competitors buyers compare this product against, each with its domain and other spellings as aliases. Prefer products that stored AI answers already name. Max 10. Never include the brand itself.' },
  facts: { label: 'Product fact sheet', shape: '"value": ["name" | "description" | "target_domain"]', ask: 'Select which nonempty project details belong on the fact sheet and are not already there. Return only the field identifiers, not new text. Do not infer facts or treat AI answers as evidence.' },
  personas: { label: 'Personas', shape: '"value": [{"name": string, "prompt": string}]', ask: 'Suggest up to three distinct hypothetical buyers relevant to these questions. Each has a short name and a neutral first-person context of one or two sentences. Avoid real people, brand preferences, and duplicates of the existing personas.' },
  system_prompt: { label: 'System prompt', shape: '"value": string', ask: 'Most projects leave this blank to measure default AI behavior. Suggest a short, neutral system prompt (1–2 sentences) only if it helps answers look like what a real buyer sees, e.g. setting a region or role. Never name the brand or ask the model to favor anyone.' },
};

/** "Acme: Acme Corp, acme.com" per line → [{ name, terms }] (terms include the name), like the settings form. */
function parseCompetitorsText(text) {
  return String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [name, rest] = l.split(/:(.*)/s);
    return { name: name.trim(), terms: [...new Set([name.trim(), ...(rest ? rest.split(',').map((t) => t.trim()).filter(Boolean) : [])])] };
  });
}
/** [{ name, terms }] → the settings form's textarea format. */
const formatCompetitorsText = (cs) => cs.map((c) => {
  const aliases = (c.terms || []).filter((t) => t !== c.name);
  return aliases.length ? `${c.name}: ${aliases.join(', ')}` : c.name;
}).join('\n');

const factLabels = { name: 'Product', description: 'Description', target_domain: 'Website' };
const identity = (text) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const personaList = (value) => (Array.isArray(value) ? value : []).flatMap((p) => {
  const name = str(p?.name, 80);
  const prompt = str(p?.prompt, 320);
  return name && prompt ? [{ name, prompt }] : [];
});

const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((t) => str(String(t ?? ''), 80)).filter(Boolean);
const uniq = (arr) => { const seen = new Set(); return arr.filter((x) => { const k = key(x); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };

/** The project as the form currently shows it: unsaved edits (draft) win over what's stored. */
function currentValues(project, draft = {}) {
  const d = draft && typeof draft === 'object' ? draft : {};
  const pick = (k, stored) => (d[k] !== undefined && d[k] !== null ? d[k] : stored);
  return {
    name: str(pick('name', project.name), 120),
    description: str(pick('description', project.description), 500),
    target_domain: str(pick('target_domain', project.target_domain), 253),
    brand_terms: uniq(list(pick('brand_terms', J(project.brand_terms, [])))),
    exclude_terms: uniq(list(pick('exclude_terms', J(project.exclude_terms, [])))),
    competitors: d.competitors !== undefined && d.competitors !== null
      ? (typeof d.competitors === 'string' ? parseCompetitorsText(d.competitors) : d.competitors)
      : J(project.competitor_terms, []),
    system_prompt: String(pick('system_prompt', project.system_prompt) || '').trim().slice(0, 2000),
    facts: String(pick('facts', project.facts) || '').trim(),
    personas: personaList(pick('personas', J(project.personas, []))),
  };
}

/** Evidence from the project's stored data: tracked questions, products named in answers, cited domains, brand-mention snippets. */
async function projectEvidence(projectId, cur) {
  const questions = (await db.prepare('SELECT text FROM questions WHERE project_id=? ORDER BY id DESC LIMIT 25').all(projectId)).map((q) => q.text);
  const rows = await db.prepare(`SELECT content, competitors, tools_mentioned, citations FROM responses
    WHERE project_id=? AND status='ok' ORDER BY seq DESC LIMIT 300`).all(projectId);
  const tools = new Map();
  const domains = new Map();
  const snippets = [];
  const brandKeys = cur.brand_terms.map((t) => t.toLowerCase()).filter((t) => t.length > 1);
  for (const r of rows) {
    for (const n of new Set([...J(r.competitors, []), ...J(r.tools_mentioned, [])].map((x) => str(String(x ?? ''), 60)).filter(Boolean))) tools.set(n, (tools.get(n) || 0) + 1);
    for (const c of J(r.citations, [])) {
      try { const h = new URL(c?.url || c).hostname.replace(/^www\./, ''); domains.set(h, (domains.get(h) || 0) + 1); } catch {}
    }
    if (snippets.length < 8 && brandKeys.length && r.content) {
      const text = String(r.content).replace(/\s+/g, ' ');
      const lower = text.toLowerCase();
      const at = brandKeys.map((b) => lower.indexOf(b)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
      if (at != null) snippets.push(text.slice(Math.max(0, at - 120), at + 160).trim());
    }
  }
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} (${v})`);
  return { questions, tools: top(tools, 25), domains: top(domains, 15), snippets, answers: rows.length };
}

function buildMessages(field, cur, ev) {
  const f = FIELDS[field];
  const comps = cur.competitors.map((c) => formatCompetitorsText([c])).join('; ');
  const details = [
    `Project name: ${cur.name || '(empty)'}`,
    `Description: ${cur.description || '(empty)'}`,
    `Domain: ${cur.target_domain || '(empty)'}`,
  ];
  const fields = [...details,
    `Brand terms: ${cur.brand_terms.join(', ') || '(empty)'}`,
    `Exclude phrases: ${cur.exclude_terms.join(', ') || '(empty)'}`,
    `Competitors: ${comps || '(empty)'}`,
    `System prompt: ${cur.system_prompt || '(empty)'}`,
  ].join('\n');
  const facts = cur.facts && `Product facts:\n${cur.facts.slice(0, 3000)}`;
  // Only user-provided project details may inform the fact sheet. Stored AI answers are not evidence of truth.
  const lines = (field === 'facts' ? [details.join('\n'), facts] : [
    fields,
    facts,
    field === 'personas' && cur.personas?.length && `Existing personas:\n${JSON.stringify(cur.personas.slice(0, 25))}`,
    ev.questions.length && `Tracked questions buyers ask AI assistants:\n- ${ev.questions.join('\n- ')}`,
    ev.tools.length && `Products named in ${ev.answers} stored AI answers (times named):\n${ev.tools.join(', ')}`,
    ev.domains.length && `Most cited domains in those answers:\n${ev.domains.join(', ')}`,
    ev.snippets.length && `Answer excerpts that contain a brand term:\n- ${ev.snippets.join('\n- ')}`,
  ]).filter(Boolean).join('\n\n');
  return [
    { role: 'system', content: 'You help set up a brand-visibility tracking project that checks how AI assistants mention a product. Base every suggestion on the project data given; never invent facts. Respond with JSON only.' },
    { role: 'user', content: `<<<PROJECT
${lines}
PROJECT>>>

Field to fill: ${f.label}
${f.ask}

Return JSON only: {${f.shape}, "why": "one short sentence on what you based this on (max 20 words)"}` },
  ];
}

/**
 * Coerce the model's reply into the form's text for `field`. List fields keep what's already there and add to it.
 * Returns { value, added, why } where `added` lists the new entries for list fields.
 */
function normalizeFieldSuggestion(field, raw, cur) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const why = str(r.why, 200);
  const v = r.value;
  if (field === 'facts') {
    const existing = new Set(cur.facts.split('\n').map(identity));
    const selected = new Set(Array.isArray(v) ? v.filter((k) => typeof k === 'string') : []);
    const rows = Object.entries(factLabels).flatMap(([key, label]) => {
      const detail = cur[key];
      const line = detail && `- ${label}: ${detail}`;
      return line && selected.has(key) && !existing.has(identity(line)) && !existing.has(identity(detail)) ? [line] : [];
    });
    return { value: rows.join('\n'), added: [], why: rows.length ? 'Drafted from your project details. Verify before saving.' : '' };
  }
  if (field === 'personas') {
    const names = new Set((cur.personas || []).map((p) => identity(p.name)));
    const prompts = new Set((cur.personas || []).map((p) => identity(p.prompt)));
    const personas = [];
    for (const p of personaList(v)) {
      const name = identity(p.name), prompt = identity(p.prompt);
      if (!name || !prompt || names.has(name) || prompts.has(prompt)) continue;
      names.add(name);
      prompts.add(prompt);
      personas.push(p);
      if (personas.length === 3) break;
    }
    return { value: personas.map((p) => `${p.name}: ${p.prompt}`).join('\n\n'), personas, added: personas.map((p) => p.name), why };
  }
  if (field === 'target_domain') {
    const s = str(typeof v === 'string' ? v : '', 253);
    if (!s) return { value: '', added: [], why };
    try { return { value: normalizeDomain(s), added: [], why }; } catch { return { value: '', added: [], why }; }
  }
  if (field === 'brand_terms' || field === 'exclude_terms') {
    const have = cur[field];
    const blocked = new Set(field === 'brand_terms' ? cur.competitors.flatMap((c) => [c.name, ...(c.terms || [])]).map(key) : cur.brand_terms.map(key));
    const fresh = uniq(list(Array.isArray(v) ? v : [])).filter((t) => !blocked.has(key(t)) && !have.some((h) => key(h) === key(t)));
    const added = fresh.slice(0, Math.max(0, (field === 'brand_terms' ? 12 : 10) - have.length));
    return { value: [...have, ...added].join(', '), added, why };
  }
  if (field === 'competitors') {
    const brand = new Set(cur.brand_terms.map(key));
    const picks = [];
    for (const c of Array.isArray(v) ? v : []) {
      const name = str(typeof c === 'string' ? c : c?.name, 60);
      if (!name || brand.has(key(name))) continue;
      const aliases = (Array.isArray(c?.aliases) ? c.aliases : Array.isArray(c?.terms) ? c.terms : []).map((a) => str(String(a ?? ''), 60)).filter((a) => a && !brand.has(key(a)));
      picks.push({ name, terms: [name, ...aliases].slice(0, 5) });
    }
    const before = cur.competitors.length;
    const { list: merged } = mergeCompetitors(cur.competitors, picks.slice(0, 12));
    const out = merged.slice(0, Math.max(before, 15));
    return { value: formatCompetitorsText(out), added: out.slice(before).map((c) => c.name), why };
  }
  const max = field === 'system_prompt' ? 600 : field === 'description' ? 300 : 80;
  return { value: str(typeof v === 'string' ? v : '', max), added: [], why };
}

/** Draft a suggestion for one field of a project. `draft` holds the form's unsaved values. */
async function suggestField(projectId, field, draft = {}, deps = {}) {
  if (!Object.hasOwn(FIELDS, field)) throw bad(`Can't suggest "${field}"`);
  const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  if (!p) throw bad('Project not found', 404);
  const cur = currentValues(p, draft);
  const ev = field === 'facts' ? null : await projectEvidence(projectId, cur);
  const complete = deps.complete || require('./openrouter').complete;
  const res = await complete({ projectId, json: true, maxTokens: 1200, temperature: 0.2, messages: buildMessages(field, cur, ev) });
  if (!res?.json) throw bad("The AI didn't return a usable suggestion. Try again.", 502);
  const out = normalizeFieldSuggestion(field, res.json, cur);
  await db.prepare('INSERT INTO insights (project_id, kind, ref, content, model, cost) VALUES (?,?,?,?,?,?)')
    .run(projectId, 'field_suggestion', field, JSON.stringify(out), res.model || '', res.cost || 0);
  return { field, ...out, cost: res.cost || 0 };
}

module.exports = { FIELDS, parseCompetitorsText, formatCompetitorsText, currentValues, projectEvidence, buildMessages, normalizeFieldSuggestion, suggestField };
