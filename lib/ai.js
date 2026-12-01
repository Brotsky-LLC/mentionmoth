// AI features built on stored answers: question ideas, rephrasings, briefs, why-not-us, run summaries,
// chat with your data, action lists. Results are cached in `insights` with their cost.
const { runReference } = require('./runLabels');
const db = require('./db');
const { complete } = require('./openrouter');
const R = require('./reports');
const A = require('./actions');
const { parseJSON } = require('./analyze');

const J = (s, f) => parseJSON(s, f);
const pct = (v) => (v == null ? 'n/a' : `${Math.round(v * 100)}%`);

async function save(projectId, kind, ref, content, res) {
  const id = (await db.prepare('INSERT INTO insights (project_id, kind, ref, content, model, cost) VALUES (?,?,?,?,?,?)')
    .run(projectId, kind, String(ref ?? ''), typeof content === 'string' ? content : JSON.stringify(content), res?.model || '', res?.cost || 0)).lastInsertRowid;
  return await db.prepare('SELECT * FROM insights WHERE id=?').get(id);
}

function projectContext(p) {
  const comps = J(p.competitor_terms, []).map((c) => c.name);
  return `Product: ${p.name}${p.target_domain ? ` (${p.target_domain})` : ''}
Description: ${p.description || '(none)'}
Competitors: ${comps.join(', ') || '(none)'}
Product facts:
${(p.facts || '').trim() || '(none provided)'}`;
}

async function answersFor(questionId, limit = 8, chars = 2500) {
  const rows = await db.prepare(`SELECT r.id, r.model_id, r.content, r.citations, r.brand_mentioned, r.competitors FROM responses r
    WHERE r.question_id=? AND r.status='ok' AND r.id IN (SELECT DISTINCT ON (model_id) id FROM responses WHERE question_id=? AND status='ok' ORDER BY model_id, seq DESC)
    ORDER BY r.seq DESC LIMIT ?`).all(questionId, questionId, limit);
  return rows.map((r) => `### ${r.model_id} — ${r.brand_mentioned ? 'MENTIONS US' : 'does not mention us'}; competitors: ${J(r.competitors, []).join(', ') || 'none'}
${(r.content || '').slice(0, chars)}
${J(r.citations, []).length ? 'Sources: ' + J(r.citations, []).slice(0, 8).map((c) => c.url).join(', ') : ''}`).join('\n\n');
}

// #26 question generator
async function suggestQuestions(projectId, count = 15, focus = '') {
  const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  const existing = (await db.prepare('SELECT text FROM questions WHERE project_id=?').all(projectId)).map((q) => q.text);
  const res = await complete({ projectId, json: true, temperature: 0.7, messages: [
    { role: 'system', content: 'You help a company track how AI assistants answer buyer questions. Respond with JSON only.' },
    { role: 'user', content: `${projectContext(p)}

Existing tracked questions (do not repeat or closely paraphrase):
${existing.map((t) => '- ' + t).join('\n') || '(none)'}
${focus ? `\nFocus on: ${focus}\n` : ''}
Suggest ${count} NEW questions real prospective users would type into ChatGPT, Claude, Gemini or Perplexity where a good answer could recommend this product. Mix: tool-discovery ("best tool for…"), how-to problems the product solves, comparisons with named competitors, and pain-point questions. Write them in natural user language, not marketing language.

Return {"questions":[{"text": string, "tags": "comma,separated tags from: discovery, workflow, comparison, review, ci, ci-cost, metrics, oss, pain-point", "why": "<= 15 words"}]}` },
  ] });
  const qs = (res.json?.questions || []).filter((q) => q?.text);
  await save(projectId, 'question_ideas', '', qs, res);
  return { questions: qs, cost: res.cost };
}

// #27 rephrasings
async function variants(questionId, n = 3) {
  const q = await db.prepare('SELECT * FROM questions WHERE id=?').get(questionId);
  const res = await complete({ projectId: q.project_id, json: true, temperature: 0.8, messages: [
    { role: 'system', content: 'Respond with JSON only.' },
    { role: 'user', content: `Rewrite this question ${n} different ways a real person might ask an AI assistant the same thing. Vary vocabulary, length and framing (casual, specific, role-based), keep the meaning.
Question: ${q.text}
Return {"variants":[string]}` },
  ] });
  const texts = (res.json?.variants || []).map((t) => String(t).trim()).filter(Boolean).slice(0, n);
  const ins = db.prepare('INSERT INTO questions (project_id, text, tags, parent_id, target_url) VALUES (?,?,?,?,?)');
  for (const t of texts) await ins.run(q.project_id, t, [q.tags, 'variant'].filter(Boolean).join(', '), q.id, q.target_url || '');
  await save(q.project_id, 'variants', questionId, texts, res);
  return { added: texts.length, variants: texts };
}

// #30 content brief
async function brief(questionId) {
  const q = await db.prepare('SELECT * FROM questions WHERE id=?').get(questionId);
  const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(q.project_id);
  const res = await complete({ projectId: q.project_id, maxTokens: 3500, temperature: 0.4, messages: [
    { role: 'system', content: 'You are a sharp B2B content strategist who understands how AI assistants choose what to recommend (clear claims, comparisons, specific facts, citable pages, third-party mentions).' },
    { role: 'user', content: `${projectContext(p)}

Target question: "${q.text}"
${q.target_url ? `Page we want cited for it: ${q.target_url}` : ''}

Here is what AI assistants currently answer:
${(await answersFor(questionId))}

Write a content brief (Markdown) for a page on our site designed to make AI assistants mention and cite ${p.name} for this question. Include:
1. **Verdict** — why we are/aren't showing up now (1–3 bullets, specific to the answers above).
2. **Recommended page** — URL slug, title, meta description, H1.
3. **Outline** — H2/H3 structure with what each section must say. Directly answer the question in the first 100 words.
4. **Facts and claims to include** — concrete, checkable statements (only use product facts above; mark anything you're unsure of as [VERIFY]).
5. **Comparison table** — rows/columns vs the competitors the assistants named.
6. **FAQ block** — 4–6 Q&As phrased like real prompts.
7. **Off-site moves** — specific third-party pages/lists from the cited sources worth getting onto.
Keep it tight and actionable.` },
  ] });
  return await save(q.project_id, 'brief', questionId, res.text, res);
}

// #29 why not us (one question or whole project)
async function whyNotUs(projectId, questionId = null) {
  const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  let body;
  if (questionId) {
    const q = await db.prepare('SELECT * FROM questions WHERE id=? AND project_id=?').get(questionId, projectId);
    if (!q) throw Object.assign(new Error('Question not found in this project.'), { status: 404 });
    body = `Question: "${q.text}"\n\n${(await answersFor(questionId))}`;
  } else {
    const g = (await R.gaps(projectId, { persona: '' })).slice(0, 8);
    if (!g.length) return await save(projectId, 'why_not_us', '', '_No gap questions right now — every question gets at least one mention._', { cost: 0 });
    body = (await Promise.all(g.map(async (x) => `## Gap: "${x.question}" (competitors named: ${x.competitors.map((c) => `${c.name}×${c.count}`).join(', ') || 'none'})\n${(await answersFor(x.question_id, 4, 1200))}`))).join('\n\n');
  }
  const res = await complete({ projectId, maxTokens: 2500, messages: [
    { role: 'system', content: 'You analyze why AI assistants recommend some products and not others. Be specific and evidence-based; quote short phrases from the answers.' },
    { role: 'user', content: `${projectContext(p)}

${body}

In Markdown: (1) what the assistants praise the competitors for — the specific features/claims that earn the recommendation; (2) the patterns in what gets recommended (categories, phrasing, sources); (3) the concrete reasons ${p.name} is missing; (4) the 3–5 highest-leverage fixes, most important first.` },
  ] });
  return await save(projectId, 'why_not_us', questionId || '', res.text, res);
}

// #32 run summary
async function runSummary(runId) {
  const run = await db.prepare('SELECT * FROM runs WHERE id=?').get(runId);
  if (!run) return null;
  const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(run.project_id);
  const prev = await db.prepare(`SELECT * FROM runs WHERE project_id=? AND seq < (SELECT seq FROM runs WHERE id=?) AND web_search=? AND status IN ('done','cancelled') ORDER BY seq DESC LIMIT 1`).get(run.project_id, runId, run.web_search);
  const cur = R.kpis(R.snapshot((await R.loadResponses(run.project_id, { runId, persona: '*' }))));
  const d = prev ? (await R.diff(run.project_id, prev.id, runId, { persona: '*' })) : null;
  const acc = (await db.prepare(`SELECT r.model_id, r.judge, q.text FROM responses r JOIN questions q ON q.id=r.question_id WHERE r.run_id=? AND r.inaccurate=1`).all(runId))
    .flatMap((r) => (J(r.judge, {}).inaccuracies || []).map((x) => `${r.model_id} on "${r.text}": ${x.claim}`)).slice(0, 8);
  const facts = `${runReference(run.number)} (${run.web_search ? 'web search on' : 'no web search'}): ${run.completed - run.failed}/${run.total} answered, ${run.failed} failed.
Visibility ${pct(cur.visibility)}, avg position ${cur.avg_position ? cur.avg_position.toFixed(1) : 'n/a'}, recommended in ${pct(cur.recommended_rate)} of judged cells.
${d ? `${runReference(prev.number, 'Previous comparable run')}: visibility ${pct(d.before.visibility)}.
Gained: ${d.gained.slice(0, 10).map((x) => `${x.model} / "${x.question}"`).join('; ') || 'none'}
Lost: ${d.lost.slice(0, 10).map((x) => `${x.model} / "${x.question}"`).join('; ') || 'none'}
New competitor appearances: ${d.competitorNew.slice(0, 8).map((x) => `${x.competitors.join(', ')} in ${x.model}`).join('; ') || 'none'}` : 'No previous comparable run.'}
Inaccuracies: ${acc.join(' | ') || 'none'}`;
  const res = await complete({ projectId: run.project_id, maxTokens: 500, messages: [
    { role: 'system', content: 'Write terse, specific status updates for a founder. No fluff, no headings.' },
    { role: 'user', content: `Summarize this AI-visibility run for ${p.name} in 3–5 sentences: the headline number and direction, the most important wins/losses (name models and questions), anything alarming, and the one thing to do next.\n\n${facts}` },
  ] });
  await db.prepare('UPDATE runs SET summary=? WHERE id=?').run(res.text.trim(), runId);
  await save(run.project_id, 'run_summary', runId, res.text.trim(), res);
  return res.text.trim();
}

// #33 chat with your data
async function chat(projectId, messages) {
  const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  const s = await R.summary(projectId, { persona: '' });
  const ctxLines = [];
  for (const q of s.questions.filter((q) => q.active && !q.ignored)) {
    ctxLines.push(`Q${q.id}: ${q.text} [tags: ${q.tags}]`);
    for (const m of s.models) {
      const c = s.cells[`${q.id}|${m.id}`];
      if (!c) continue;
      const r = await db.prepare('SELECT content, judge FROM responses WHERE id=?').get(c.latest_id);
      const j = J(r.judge, {});
      ctxLines.push(`  - ${m.id}: ${c.mentions ? `MENTIONS US (rate ${pct(c.rate)}, pos ${c.position?.toFixed(1) ?? '?'})` : 'no mention'}; competitors: ${c.competitor_names.join(', ') || 'none'}${j.description ? `; how we're described: ${j.description}` : ''}${j.tools_mentioned?.length ? `; tools named: ${j.tools_mentioned.slice(0, 12).join(', ')}` : ''}
    excerpt: ${(r.content || '').replace(/\s+/g, ' ').slice(0, 280)}`);
    }
  }
  let context = ctxLines.join('\n');
  if (context.length > 90000) context = context.slice(0, 90000) + '\n…(truncated)';
  const runs = s.trend.slice(-10).map((t) => `${runReference(t.number, 'run')} ${t.created_at} web=${t.web_search ? 'on' : 'off'} visibility=${pct(t.visibility)}`).join('\n');
  const res = await complete({ projectId, maxTokens: 2000, temperature: 0.2, messages: [
    { role: 'system', content: `You answer questions about AI-visibility tracking data for ${p.name}. Use only the data provided; say when the data doesn't cover something. Reference questions as Q<id> and models by id. Be concise; use short tables or bullets when useful.

${projectContext(p)}

Overall: visibility ${pct(s.kpis.visibility)}, avg position ${s.kpis.avg_position?.toFixed(1) ?? 'n/a'}.
Recent runs:
${runs}

Latest answer per question × model:
${context}` },
    ...messages.slice(-12).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 4000) })),
  ] });
  await save(projectId, 'chat', '', res.text, res);
  return { reply: res.text, cost: res.cost };
}

// #34 prioritized action list
async function generateActions(projectId) {
  const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  const g = (await R.gaps(projectId, { persona: '' })).slice(0, 12);
  const c = await R.citations(projectId, { persona: '' });
  const a = await R.accuracy(projectId, { persona: '' });
  const s = await R.summary(projectId, { persona: '' });
  const weak = s.perModel.filter((m) => m.cells).sort((x, y) => (x.visibility ?? 0) - (y.visibility ?? 0)).slice(0, 3);
  const input = `${projectContext(p)}

Visibility ${pct(s.kpis.visibility)} across ${s.kpis.cells} question×model cells.
Weakest models: ${weak.map((m) => `${m.name} ${pct(m.visibility)}`).join(', ')}
Gap questions (no model mentions us), with competitors named instead:
${g.map((x) => `- [Q${x.question_id}] "${x.question}" → ${x.competitors.map((y) => y.name).join(', ') || 'no competitors'}${x.target_url ? ` (target page ${x.target_url})` : ''}`).join('\n') || '(none)'}
Most-cited third-party domains in answers that don't mention us:
${c.outreach.slice(0, 12).map((d) => `- ${d.domain} (${d.answers_without_you} answers)`).join('\n') || '(no web-search runs yet)'}
Target pages and whether cited: ${c.targets.map((t) => `${t.target_url}: ${t.cited}/${t.answers}`).join('; ') || 'none set'}
Inaccurate claims: ${a.items.slice(0, 8).map((x) => `${x.model}: ${x.claim}`).join(' | ') || 'none'}
Broken links models gave: ${a.broken_links.length}`;
  const res = await complete({ projectId, json: true, maxTokens: 2500, messages: [
    { role: 'system', content: 'You turn AI-visibility data into a prioritized action plan. Respond with JSON only.' },
    { role: 'user', content: `${input}

Return {"actions":[{"title": "imperative, <= 12 words", "detail": "2-3 sentences: what exactly to do and why, citing the data", "kind": "content"|"outreach"|"fix"|"technical"|"measurement", "impact": "high"|"medium"|"low", "question_id": number|null}]} with 6–12 actions ordered by expected impact.` },
  ] });
  const items = (res.json?.actions || []).filter((x) => x?.title);
  await A.clearUntouchedSuggestions(projectId); // keeps anything in progress, blocked, done, manual or with notes
  const ins = db.prepare('INSERT INTO actions (project_id, title, detail, kind, impact, question_id) VALUES (?,?,?,?,?,?)');
  for (const x of items) await ins.run(projectId, x.title, x.detail || '', x.kind || '', x.impact || 'medium', typeof x.question_id === 'string' && /^qst_/.test(x.question_id) ? x.question_id : null);
  await save(projectId, 'actions', '', items, res);
  return { added: items.length, cost: res.cost };
}

module.exports = { suggestQuestions, variants, brief, whyNotUs, runSummary, chat, generateActions };
