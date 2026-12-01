// All reporting/aggregation. Pure SQL + JS over stored responses; no API calls.
const db = require('./db');
const { parseJSON, hostOf } = require('./analyze');

const J = (s, f) => parseJSON(s, f);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

async function project(id) {
  const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(id);
  if (!p) throw Object.assign(new Error('Project not found'), { status: 404 });
  return p;
}
async function trackedIds() { return (await db.prepare('SELECT id FROM tracked_models WHERE enabled=1').all()).map((r) => r.id); }
async function modelNames() { return Object.fromEntries((await db.prepare('SELECT id, name FROM tracked_models').all()).map((m) => [m.id, m.name || m.id])); }

/** Filters: persona ('' = default), web ('any'|'on'|'off'), tag, models (array), allModels (bool) */
async function loadResponses(projectId, f = {}) {
  const where = [`r.project_id=?`, `r.status='ok'`];
  const args = [projectId];
  if (f.persona !== undefined && f.persona !== '*') { where.push('r.persona=?'); args.push(f.persona || ''); }
  if (f.web === 'on') where.push('ru.web_search=1');
  if (f.web === 'off') where.push('ru.web_search=0');
  if (f.runId) { where.push('r.run_id=?'); args.push(f.runId); }
  let rows = await db.prepare(`SELECT r.id, r.run_id, r.question_id, r.model_id, r.sample_idx, r.persona, r.brand_mentioned, r.brand_position,
      r.competitors, r.citations, r.brand_cited, r.cost, r.judge_cost, r.created_at, r.resolved_model, r.judged, r.recommended,
      r.sentiment, r.inaccurate, r.tools_mentioned, r.judge, r.answer_urls, r.latency_ms, ru.web_search, ru.created_at run_at, ru.number run_number, ru.seq run_seq
    FROM responses r JOIN runs ru ON ru.id=r.run_id WHERE ${where.join(' AND ')} ORDER BY r.seq`).all(...args);
  if (!f.allModels) {
    const allow = new Set(f.models?.length ? f.models : (await trackedIds()));
    rows = rows.filter((r) => allow.has(r.model_id));
  }
  if (!f.includeIgnored) {
    const ign = new Set((await db.prepare('SELECT id FROM questions WHERE project_id=? AND ignored=1').all(projectId)).map((q) => q.id));
    if (ign.size) rows = rows.filter((r) => !ign.has(r.question_id));
  }
  if (f.tag) {
    const qs = new Set((await db.prepare('SELECT id, tags FROM questions WHERE project_id=?').all(projectId))
      .filter((q) => q.tags.split(',').map((t) => t.trim().toLowerCase()).includes(f.tag.toLowerCase())).map((q) => q.id));
    rows = rows.filter((r) => qs.has(r.question_id));
  }
  return rows;
}

// Latest run per question×model; all samples in that run form the cell (#37).
function snapshot(rows) {
  const latestRun = {};
  // Ids are random, so 'latest' goes by the run's creation order (seq).
  for (const r of rows) { const k = `${r.question_id}|${r.model_id}`; if (!latestRun[k] || r.run_seq > latestRun[k].seq) latestRun[k] = { id: r.run_id, seq: r.run_seq }; }
  const cells = {};
  for (const r of rows) {
    const k = `${r.question_id}|${r.model_id}`;
    if (r.run_id !== latestRun[k].id) continue;
    (cells[k] ||= { question_id: r.question_id, model_id: r.model_id, run_id: r.run_id, rows: [] }).rows.push(r);
  }
  for (const c of Object.values(cells)) summarizeCell(c);
  return cells;
}

function summarizeCell(c) {
  const rs = c.rows;
  c.n = rs.length;
  c.mentions = rs.filter((r) => r.brand_mentioned).length;
  c.rate = c.mentions / c.n;
  c.position = mean(rs.map((r) => r.brand_position).filter(Boolean));
  const comp = {};
  for (const r of rs) for (const name of J(r.competitors, [])) comp[name] = (comp[name] || 0) + 1;
  c.competitors = comp;
  c.competitor_names = Object.keys(comp);
  c.has_citations = rs.some((r) => J(r.citations, []).length);
  c.cited = rs.some((r) => r.brand_cited);
  const judged = rs.filter((r) => r.judged);
  c.judged = judged.length;
  c.recommended_rate = judged.length ? judged.filter((r) => r.recommended).length / judged.length : null;
  const sents = judged.map((r) => r.sentiment).filter(Boolean);
  c.sentiment = sents.length ? mode(sents) : null;
  c.inaccurate = rs.some((r) => r.inaccurate);
  c.response_ids = rs.map((r) => r.id);
  c.latest_id = rs[rs.length - 1].id;
  c.resolved_model = rs[rs.length - 1].resolved_model;
  c.at = rs[rs.length - 1].created_at;
  c.web = !!rs[0].web_search;
  delete c.rows;
  return c;
}
function mode(a) { const m = {}; for (const x of a) m[x] = (m[x] || 0) + 1; return Object.entries(m).sort((x, y) => y[1] - x[1])[0][0]; }

function kpis(cells) {
  const cs = Object.values(cells);
  const withSources = cs.filter((c) => c.has_citations);
  const judged = cs.filter((c) => c.recommended_rate != null);
  return {
    visibility: mean(cs.map((c) => c.rate)),
    avg_position: mean(cs.map((c) => c.position).filter((x) => x != null)),
    cited_rate: withSources.length ? withSources.filter((c) => c.cited).length / withSources.length : null,
    recommended_rate: judged.length ? mean(judged.map((c) => c.recommended_rate)) : null,
    inaccurate_cells: cs.filter((c) => c.inaccurate).length,
    cells: cs.length,
    cells_mentioned: cs.filter((c) => c.mentions > 0).length,
  };
}

// ---------- overview (#1 dashboard) ----------
async function summary(projectId, f = {}) {
  const p = await project(projectId);
  const questions = await db.prepare('SELECT q.* FROM questions q LEFT JOIN questions pq ON pq.id = q.parent_id WHERE q.project_id=? ORDER BY COALESCE(pq.seq, q.seq), q.seq').all(projectId);
  const names = await modelNames();
  const rows = await loadResponses(projectId, f);
  const cells = snapshot(rows);
  const models = (f.models?.length ? f.models : (await trackedIds())).map((id) => ({ id, name: names[id] || id }));

  const perModel = models.map((m) => {
    const cs = Object.values(cells).filter((c) => c.model_id === m.id);
    return { ...m, cells: cs.length, visibility: mean(cs.map((c) => c.rate)), avg_position: mean(cs.map((c) => c.position).filter((x) => x != null)),
      resolved: cs.map((c) => c.resolved_model).filter(Boolean).pop() || null };
  });
  const competitors = J(p.competitor_terms, []);
  const cs = Object.values(cells);
  const sov = [{ name: p.name, you: true, cells: cs.filter((c) => c.mentions).length }]
    .concat(competitors.map((c) => ({ name: c.name, cells: cs.filter((x) => x.competitors[c.name]).length })));

  const totals = await db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(cost),0) cost, COALESCE(SUM(judge_cost),0) jc FROM responses WHERE project_id=? AND status='ok'`).get(projectId);
  const aiCost = (await db.prepare(`SELECT COALESCE(SUM(cost),0) c FROM insights WHERE project_id=?`).get(projectId)).c;
  const personas = [...new Set((await db.prepare(`SELECT DISTINCT persona FROM responses WHERE project_id=?`).all(projectId)).map((r) => r.persona))];
  const tags = [...new Set(questions.flatMap((q) => q.tags.split(',').map((t) => t.trim()).filter(Boolean)))].sort();

  return {
    project: projectOut(p), questions, models, cells, perModel, shareOfVoice: sov,
    trend: (await runTrend(projectId, f)), kpis: { ...kpis(cells), answers_stored: totals.n, total_cost: totals.cost + totals.jc + aiCost },
    tags, personas, filters: f,
  };
}

const hint = (k) => (k ? `${k.slice(0, 8)}…${k.slice(-4)}` : null);
function projectOut(p) {
  // Never send secrets to the browser — only whether they're set and a short hint.
  const { openrouter_api_key, linear_api_key, ...rest } = p;
  p = { ...rest, openrouter_key_hint: hint(openrouter_api_key), linear_key_hint: hint(linear_api_key) };
  return { ...p, brand_terms: J(p.brand_terms, []), competitor_terms: J(p.competitor_terms, []), exclude_terms: J(p.exclude_terms, []),
    personas: J(p.personas, []), schedule: J(p.schedule, {}), alerts: J(p.alerts, {}) };
}

// Per-run visibility with model-version change markers (#38)
async function runTrend(projectId, f = {}) {
  const runs = await db.prepare(`SELECT * FROM runs WHERE project_id=? ORDER BY seq`).all(projectId);
  const rows = await loadResponses(projectId, { ...f, web: f.web || 'any' });
  const byRun = {};
  for (const r of rows) (byRun[r.run_id] ||= []).push(r);
  let prevResolved = {};
  const out = [];
  for (const run of runs) {
    const settings = J(run.settings, {});
    // An ad hoc answer is visible in the run and its cost, but was not in the original measurement cohort.
    const cohort = byRun[run.id] || [];
    const rs = cohort.filter((row) => !Object.hasOwn(settings.addedAnswers ?? {}, row.id));
    if (f.web === 'on' && !run.web_search) continue;
    if (f.web === 'off' && run.web_search) continue;
    const cells = snapshot(rs);
    const resolved = {};
    for (const r of rs) if (r.resolved_model) resolved[r.model_id] = r.resolved_model;
    const changes = Object.entries(resolved).filter(([m, v]) => prevResolved[m] && prevResolved[m] !== v).map(([m, v]) => ({ model: m, from: prevResolved[m], to: v }));
    if (rs.length) prevResolved = { ...prevResolved, ...resolved };
    out.push({ id: run.id, number: run.number, created_at: run.created_at, status: run.status, web_search: run.web_search, trigger: run.trigger, cost: run.cost,
      total: run.total, failed: run.failed, answered: cohort.length, added_answers: Object.keys(settings.addedAnswers ?? {}).length,
      visibility: rs.length ? kpis(cells).visibility : null, version_changes: changes, settings, summary: run.summary });
  }
  return out;
}

// ---------- run diff (#2) ----------
async function diff(projectId, a, b, f = {}) {
  const load = async (runId) => {
    const rows = await loadResponses(projectId, { ...f, runId, allModels: !!f.paired });
    if (!f.paired) return rows;
    const run = await db.prepare('SELECT settings FROM runs WHERE project_id=? AND id=?').get(projectId, runId);
    const added = J(run?.settings, {}).addedAnswers || {};
    return rows.filter((row) => !Object.hasOwn(added, row.id));
  };
  const [off, on] = await Promise.all([load(a), load(b)]);
  // Failed answers and extra models must not skew a paired comparison.
  const sampleKey = (r) => JSON.stringify([r.question_id, r.model_id, r.persona, r.sample_idx]);
  const pairRows = (left, right) => {
    if (!f.paired) return left;
    const matching = new Set(right.map(sampleKey));
    return left.filter((r) => matching.has(sampleKey(r)));
  };
  const ca = snapshot(pairRows(off, on)), cb = snapshot(pairRows(on, off));
  const qs = Object.fromEntries((await db.prepare('SELECT id, text FROM questions WHERE project_id=?').all(projectId)).map((q) => [q.id, q.text]));
  const names = await modelNames();
  const keys = new Set([...Object.keys(ca), ...Object.keys(cb)]);
  const gained = [], lost = [], changed = [], competitorNew = [];
  for (const k of keys) {
    const x = ca[k], y = cb[k];
    if (!x || !y) continue;
    const base = { question_id: y.question_id, question: qs[y.question_id], model_id: y.model_id, model: names[y.model_id] || y.model_id,
      before: { rate: x.rate, position: x.position, id: x.latest_id }, after: { rate: y.rate, position: y.position, id: y.latest_id } };
    if (x.rate === 0 && y.rate > 0) gained.push(base);
    else if (x.rate > 0 && y.rate === 0) lost.push(base);
    else if (x.rate !== y.rate || (x.position && y.position && Math.round(x.position) !== Math.round(y.position))) changed.push(base);
    const newComps = y.competitor_names.filter((n) => !x.competitors[n]);
    if (newComps.length) competitorNew.push({ ...base, competitors: newComps });
  }
  return { a, b, paired: !!f.paired, before: kpis(ca), after: kpis(cb), gained, lost, changed, competitorNew, compared: [...keys].filter((k) => ca[k] && cb[k]).length };
}

// ---------- gaps (#3) ----------
async function gaps(projectId, f = {}) {
  const s = await summary(projectId, f);
  const out = [];
  for (const q of s.questions.filter((q) => q.active)) {
    const cs = s.models.map((m) => s.cells[`${q.id}|${m.id}`]).filter(Boolean);
    if (!cs.length) continue;
    const mentions = cs.reduce((a, c) => a + c.mentions, 0);
    if (mentions > 0) continue;
    const comp = {};
    for (const c of cs) for (const [n, k] of Object.entries(c.competitors)) comp[n] = (comp[n] || 0) + k;
    out.push({ question_id: q.id, question: q.text, tags: q.tags, target_url: q.target_url, models_answered: cs.length,
      competitor_models: cs.filter((c) => c.competitor_names.length).length,
      competitors: Object.entries(comp).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })) });
  }
  return out.sort((a, b) => b.competitor_models - a.competitor_models);
}

// ---------- head-to-head (#4) ----------
async function headToHead(projectId, competitor, f = {}) {
  const s = await summary(projectId, f);
  const rows = [];
  for (const q of s.questions.filter((q) => q.active)) {
    const cs = s.models.map((m) => s.cells[`${q.id}|${m.id}`]).filter(Boolean);
    if (!cs.length) continue;
    const you = mean(cs.map((c) => c.rate));
    const them = mean(cs.map((c) => (c.competitors[competitor] || 0) / c.n));
    const bucket = you > 0 && them > 0 ? 'both' : you > 0 ? 'only_you' : them > 0 ? 'only_them' : 'neither';
    rows.push({ question_id: q.id, question: q.text, you, them, bucket,
      models_you: cs.filter((c) => c.mentions).map((c) => c.model_id), models_them: cs.filter((c) => c.competitors[competitor]).map((c) => c.model_id) });
  }
  const count = (b) => rows.filter((r) => r.bucket === b).length;
  return { competitor, rows, counts: { both: count('both'), only_you: count('only_you'), only_them: count('only_them'), neither: count('neither') } };
}

// ---------- competitor trend (#5) & model heatmap (#6) ----------
async function competitorTrend(projectId, f = {}) {
  const p = await project(projectId);
  const names = [p.name, ...J(p.competitor_terms, []).map((c) => c.name)];
  const rows = await loadResponses(projectId, f);
  const byRun = {};
  for (const r of rows) (byRun[r.run_id] ||= []).push(r);
  const runs = (await db.prepare('SELECT id, number, created_at, web_search FROM runs WHERE project_id=? ORDER BY seq').all(projectId)).filter((r) => byRun[r.id]);
  return {
    names,
    runs: runs.map((run) => {
      const rs = byRun[run.id];
      const share = { [p.name]: rs.filter((r) => r.brand_mentioned).length / rs.length };
      for (const n of names.slice(1)) share[n] = rs.filter((r) => J(r.competitors, []).includes(n)).length / rs.length;
      return { id: run.id, number: run.number, created_at: run.created_at, web_search: run.web_search, share };
    }),
  };
}

async function heatmap(projectId, f = {}) {
  const names = await modelNames();
  const models = await trackedIds();
  const rows = await loadResponses(projectId, f);
  const byRun = {};
  for (const r of rows) (byRun[r.run_id] ||= []).push(r);
  const runs = (await db.prepare('SELECT id, number, created_at, web_search FROM runs WHERE project_id=? ORDER BY seq').all(projectId)).filter((r) => byRun[r.id]);
  return {
    models: models.map((id) => ({ id, name: names[id] || id })),
    runs: runs.map((run) => {
      const cells = snapshot(byRun[run.id]);
      const vis = {}, versions = {};
      for (const m of models) {
        const cs = Object.values(cells).filter((c) => c.model_id === m);
        vis[m] = cs.length ? mean(cs.map((c) => c.rate)) : null;
        versions[m] = cs.map((c) => c.resolved_model).filter(Boolean).pop() || null;
      }
      return { id: run.id, number: run.number, created_at: run.created_at, web_search: run.web_search, visibility: vis, versions };
    }),
  };
}

// ---------- by tag (#7) & positions (#8) ----------
async function byTag(projectId, f = {}) {
  const s = await summary(projectId, f);
  const tags = {};
  for (const q of s.questions.filter((x) => !x.ignored)) {
    const qtags = q.tags.split(',').map((t) => t.trim()).filter(Boolean);
    const cs = s.models.map((m) => s.cells[`${q.id}|${m.id}`]).filter(Boolean);
    for (const t of qtags.length ? qtags : ['(untagged)']) {
      const e = (tags[t] ||= { tag: t, questions: 0, cells: [] });
      e.questions++; e.cells.push(...cs);
    }
  }
  return Object.values(tags).map((e) => ({ tag: e.tag, questions: e.questions, cells: e.cells.length, ...kpis(Object.fromEntries(e.cells.map((c, i) => [i, c]))) }))
    .sort((a, b) => (b.visibility ?? -1) - (a.visibility ?? -1));
}

async function positions(projectId, f = {}) {
  const rows = await loadResponses(projectId, f);
  const cells = snapshot(rows);
  const ids = new Set(Object.values(cells).flatMap((c) => c.response_ids));
  const rs = rows.filter((r) => ids.has(r.id));
  const dist = { '1': 0, '2': 0, '3': 0, '4+': 0, 'not mentioned': 0 };
  for (const r of rs) {
    if (!r.brand_mentioned || !r.brand_position) dist['not mentioned']++;
    else dist[r.brand_position >= 4 ? '4+' : String(r.brand_position)]++;
  }
  const byModel = {};
  for (const r of rs) {
    const e = (byModel[r.model_id] ||= { '1': 0, '2': 0, '3': 0, '4+': 0, 'not mentioned': 0 });
    if (!r.brand_mentioned || !r.brand_position) e['not mentioned']++; else e[r.brand_position >= 4 ? '4+' : String(r.brand_position)]++;
  }
  return { total: rs.length, dist, byModel };
}

// ---------- web on vs off (#9) ----------
async function webCompare(projectId, f = {}) {
  const on = snapshot((await loadResponses(projectId, { ...f, web: 'on' })));
  const off = snapshot((await loadResponses(projectId, { ...f, web: 'off' })));
  const qs = await db.prepare('SELECT id, text FROM questions WHERE project_id=? AND active=1 AND ignored=0 ORDER BY seq').all(projectId);
  const models = await trackedIds();
  const names = await modelNames();
  const perModel = models.map((m) => ({
    id: m, name: names[m] || m,
    off: mean(Object.values(off).filter((c) => c.model_id === m).map((c) => c.rate)),
    on: mean(Object.values(on).filter((c) => c.model_id === m).map((c) => c.rate)),
  }));
  const perQuestion = qs.map((q) => ({
    question_id: q.id, question: q.text,
    off: mean(Object.values(off).filter((c) => c.question_id === q.id).map((c) => c.rate)),
    on: mean(Object.values(on).filter((c) => c.question_id === q.id).map((c) => c.rate)),
  })).filter((r) => r.on != null || r.off != null);
  return { off: kpis(off), on: kpis(on), perModel, perQuestion };
}

// ---------- citations & outreach (#10, #35, #21) ----------
async function citations(projectId, f = {}) {
  const p = await project(projectId);
  const domain = (p.target_domain || '').replace(/^www\./, '').toLowerCase();
  const comps = J(p.competitor_terms, []);
  const rows = await loadResponses(projectId, { ...f, web: 'on' });
  const cells = snapshot(rows);
  const ids = new Set(Object.values(cells).flatMap((c) => c.response_ids));
  const rs = rows.filter((r) => ids.has(r.id));
  const qs = Object.fromEntries((await db.prepare('SELECT id, text, target_url FROM questions WHERE project_id=? AND ignored=0').all(projectId)).map((q) => [q.id, q]));
  const names = await modelNames();
  const domains = {};
  const pages = {};
  let withSources = 0;
  for (const r of rs) {
    const cites = J(r.citations, []);
    if (cites.length) withSources++;
    const seen = new Set();
    for (const c of cites) {
      const h = hostOf(c.url);
      if (!h) continue;
      const d = (domains[h] ||= { domain: h, citations: 0, answers: 0, answers_without_you: 0, questions: new Set(), own: !!domain && h.endsWith(domain), competitor: null, items: [] });
      d.citations++;
      // Drill-down: the exact URL cited, and which answer cited it
      const item = { url: c.url, title: c.title || '', response_id: r.id, question_id: r.question_id, question: qs[r.question_id]?.text,
        model_id: r.model_id, model: names[r.model_id] || r.model_id, resolved_model: r.resolved_model, you: !!r.brand_mentioned, at: r.created_at };
      d.items.push(item);
      if (!seen.has(h)) { d.answers++; if (!r.brand_mentioned) d.answers_without_you++; seen.add(h); }
      d.questions.add(r.question_id);
      const pg = (pages[c.url] ||= { url: c.url, title: c.title, domain: h, citations: 0, own: d.own, items: [] });
      pg.citations++;
      pg.items.push(item);
    }
  }
  for (const d of Object.values(domains)) {
    const compact = d.domain.replace(/[^a-z0-9]/g, '');
    const hit = comps.find((c) => (c.terms || [c.name]).concat(c.name).some((t) => {
      const tc = t.toLowerCase().replace(/[^a-z0-9]/g, '');
      return tc.length >= 4 && compact.includes(tc);
    }));
    d.competitor = hit ? hit.name : null;
    d.questions = [...d.questions].map((id) => ({ id, text: qs[id]?.text }));
  }
  const list = Object.values(domains).sort((a, b) => b.citations - a.citations);
  const targets = Object.values(qs).filter((q) => q.target_url).map((q) => {
    const cellsQ = Object.values(cells).filter((c) => c.question_id === q.id);
    const rq = rs.filter((r) => r.question_id === q.id);
    const cited = rq.filter((r) => J(r.citations, []).some((c) => normUrl(c.url) === normUrl(q.target_url))).length;
    return { question_id: q.id, question: q.text, target_url: q.target_url, answers: rq.length, cited, models: cellsQ.length };
  });
  return {
    answers: rs.length, answers_with_sources: withSources, domains: list,
    own_pages: Object.values(pages).filter((pg) => pg.own).sort((a, b) => b.citations - a.citations),
    top_pages: Object.values(pages).sort((a, b) => b.citations - a.citations).slice(0, 50),
    outreach: list.filter((d) => !d.own && !d.competitor && d.answers_without_you > 0).sort((a, b) => b.answers_without_you - a.answers_without_you).slice(0, 40),
    targets,
  };
}
function normUrl(u) { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '')).toLowerCase(); } catch { return (u || '').toLowerCase(); } }

// ---------- framing (#12), accuracy (#13), discovery (#28) ----------
async function judgedRows(projectId, f = {}) {
  const rows = await loadResponses(projectId, f);
  const cells = snapshot(rows);
  const ids = new Set(Object.values(cells).flatMap((c) => c.response_ids));
  return rows.filter((r) => ids.has(r.id) && r.judged);
}
async function framing(projectId, f = {}) {
  const qs = Object.fromEntries((await db.prepare('SELECT id, text FROM questions WHERE project_id=?').all(projectId)).map((q) => [q.id, q.text]));
  const names = await modelNames();
  const rs = (await judgedRows(projectId, f)).filter((r) => r.brand_mentioned);
  const sentiment = { positive: 0, neutral: 0, mixed: 0, negative: 0 };
  const features = {};
  const items = [];
  for (const r of rs) {
    const j = J(r.judge, {});
    if (j.sentiment && sentiment[j.sentiment] != null) sentiment[j.sentiment]++;
    for (const ft of j.features || []) { const k = ft.toLowerCase().trim(); if (k) features[k] = (features[k] || 0) + 1; }
    items.push({ id: r.id, question_id: r.question_id, question: qs[r.question_id], model_id: r.model_id, model: names[r.model_id] || r.model_id,
      sentiment: j.sentiment, description: j.description, recommended: !!j.recommended, rank: j.rank ?? r.brand_position, features: j.features || [] });
  }
  return { mentioned: rs.length, sentiment, features: Object.entries(features).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([name, count]) => ({ name, count })), items };
}
async function accuracy(projectId, f0 = {}) {
  const f = { ...f0, includeIgnored: true };
  const qs = Object.fromEntries((await db.prepare('SELECT id, text FROM questions WHERE project_id=?').all(projectId)).map((q) => [q.id, q.text]));
  const names = await modelNames();
  const p = await project(projectId);
  const items = [];
  for (const r of (await judgedRows(projectId, f))) {
    for (const x of J(r.judge, {}).inaccuracies || []) items.push({ id: r.id, question_id: r.question_id, question: qs[r.question_id], model_id: r.model_id, model: names[r.model_id] || r.model_id, claim: x.claim, correction: x.correction });
  }
  // Broken links in the latest snapshot only, one row per URL (#20)
  const rows = await loadResponses(projectId, f);
  const ids = new Set(Object.values(snapshot(rows)).flatMap((c) => c.response_ids));
  const byUrl = new Map();
  for (const r of rows) {
    if (!ids.has(r.id)) continue;
    for (const u of J(r.answer_urls, [])) {
      if (u.ok !== false) continue;
      const e = byUrl.get(u.url) || { id: r.id, question: qs[r.question_id], model: names[r.model_id] || r.model_id, url: u.url, status: u.status, error: u.error, answers: 0 };
      e.answers++;
      byUrl.set(u.url, e);
    }
  }
  const broken = [...byUrl.values()].sort((a, b) => b.answers - a.answers);
  return { has_facts: !!(p.facts || '').trim(), items, broken_links: broken };
}
async function discovery(projectId, f = {}) {
  const p = await project(projectId);
  const known = new Set([p.name, ...J(p.brand_terms, []), ...J(p.competitor_terms, []).flatMap((c) => [c.name, ...(c.terms || [])])].map((s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const counts = {};
  const display = {};
  for (const r of (await judgedRows(projectId, f))) {
    const seen = new Set();
    for (const t of J(r.tools_mentioned, [])) {
      const k = String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!k || k.length < 2 || known.has(k) || seen.has(k)) continue;
      seen.add(k); counts[k] = (counts[k] || 0) + 1; display[k] ||= String(t).trim();
    }
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([k, n]) => ({ name: display[k], answers: n }));
}

// ---------- cost (#14) ----------
async function cost(projectId) {
  const names = await modelNames();
  const byModel = (await db.prepare(`SELECT model_id, COUNT(*) n, COALESCE(SUM(cost),0) cost, COALESCE(SUM(judge_cost),0) judge_cost, SUM(brand_mentioned) mentions,
    AVG(latency_ms) latency FROM responses WHERE project_id=? AND status='ok' GROUP BY model_id ORDER BY cost DESC`).all(projectId))
    .map((r) => ({ ...r, name: names[r.model_id] || r.model_id, cost_per_mention: r.mentions ? (r.cost + r.judge_cost) / r.mentions : null }));
  const byQuestion = await db.prepare(`SELECT q.id question_id, q.text question, COUNT(*) n, COALESCE(SUM(r.cost),0)+COALESCE(SUM(r.judge_cost),0) cost
    FROM responses r JOIN questions q ON q.id=r.question_id WHERE r.project_id=? AND r.status='ok' GROUP BY q.id ORDER BY cost DESC`).all(projectId);
  const byRun = await db.prepare(`SELECT ru.id, ru.number, ru.created_at, ru.web_search, ru.cost, (SELECT COALESCE(SUM(judge_cost),0) FROM responses WHERE run_id=ru.id) judge_cost, ru.total
    FROM runs ru WHERE ru.project_id=? ORDER BY ru.seq DESC`).all(projectId);
  const ai = await db.prepare(`SELECT kind, COUNT(*) n, COALESCE(SUM(cost),0) cost FROM insights WHERE project_id=? GROUP BY kind`).all(projectId);
  const byMonth = await db.prepare(`SELECT to_char(created_at, 'YYYY-MM') AS month, COALESCE(SUM(cost),0)+COALESCE(SUM(judge_cost),0) cost FROM responses WHERE project_id=? GROUP BY month ORDER BY month`).all(projectId);
  const total = byModel.reduce((a, r) => a + r.cost + r.judge_cost, 0) + ai.reduce((a, r) => a + r.cost, 0);
  const mentions = byModel.reduce((a, r) => a + (r.mentions || 0), 0);
  return { total, mentions, cost_per_mention: mentions ? total / mentions : null, byModel, byQuestion, byRun, ai, byMonth };
}

// ---------- competitor profile (#18) ----------
async function competitorProfile(projectId, name, f = {}) {
  const p = await project(projectId);
  const comp = J(p.competitor_terms, []).find((c) => c.name.toLowerCase() === name.toLowerCase());
  const qs = Object.fromEntries((await db.prepare('SELECT id, text FROM questions WHERE project_id=?').all(projectId)).map((q) => [q.id, q.text]));
  const names = await modelNames();
  const rows = await loadResponses(projectId, f);
  const cells = snapshot(rows);
  const ids = new Set(Object.values(cells).flatMap((c) => c.response_ids));
  const latest = rows.filter((r) => ids.has(r.id));
  const mentions = latest.filter((r) => J(r.competitors, []).includes(comp?.name || name));
  const both = mentions.filter((r) => r.brand_mentioned).length;
  const perModel = (await trackedIds()).map((m) => {
    const rs = latest.filter((r) => r.model_id === m);
    return { id: m, name: names[m] || m, rate: rs.length ? rs.filter((r) => J(r.competitors, []).includes(comp?.name || name)).length / rs.length : null };
  });
  const recommendedBy = latest.filter((r) => (J(r.judge, {}).competitors_recommended || []).some((x) => x.toLowerCase() === name.toLowerCase())).length;
  return {
    name: comp?.name || name, terms: comp?.terms || [name], tracked: !!comp,
    answers: latest.length, mentions: mentions.length, rate: latest.length ? mentions.length / latest.length : null, with_you: both, recommended_by: recommendedBy,
    perModel, h2h: (await headToHead(projectId, comp?.name || name, f)).counts,
    items: mentions.map((r) => ({ id: r.id, question_id: r.question_id, question: qs[r.question_id], model_id: r.model_id, model: names[r.model_id] || r.model_id, you: !!r.brand_mentioned })),
    trend: (await competitorTrend(projectId, f)).runs.map((r) => ({ id: r.id, number: r.number, created_at: r.created_at, them: r.share[comp?.name || name] ?? null, you: r.share[p.name] })),
  };
}

// ---------- question detail (#17) ----------
async function questionDetail(questionId) {
  const q = await db.prepare('SELECT * FROM questions WHERE id=?').get(questionId);
  if (!q) throw Object.assign(new Error('Question not found'), { status: 404 });
  const names = await modelNames();
  const history = (await db.prepare(`SELECT r.id, r.run_id, r.model_id, r.status, r.error, r.persona, r.sample_idx, r.brand_mentioned, r.brand_position, r.competitors,
    r.brand_cited, r.created_at, r.resolved_model, r.sentiment, r.recommended, r.inaccurate, ru.web_search, ru.number run_number
    FROM responses r JOIN runs ru ON ru.id=r.run_id WHERE r.question_id=? ORDER BY r.seq DESC LIMIT 1000`).all(questionId))
    .map((r) => ({ ...r, competitors: J(r.competitors, []), model: names[r.model_id] || r.model_id }));
  const variants = await db.prepare('SELECT * FROM questions WHERE parent_id=? ORDER BY seq').all(questionId);
  const parent = q.parent_id ? (await db.prepare('SELECT id, text FROM questions WHERE id=?').get(q.parent_id)) : null;
  const brief = await db.prepare(`SELECT * FROM insights WHERE project_id=? AND kind='brief' AND ref=? ORDER BY seq DESC LIMIT 1`).get(q.project_id, String(questionId));
  const why = await db.prepare(`SELECT * FROM insights WHERE project_id=? AND kind='why_not_us' AND ref=? ORDER BY seq DESC LIMIT 1`).get(q.project_id, String(questionId));
  return { question: q, history, variants, parent, brief, why_not_us: why };
}

// ---------- multi-project home (#49) ----------
async function home(ids = null) {
  // Active projects in your sidebar order; archived ones get a light entry (no stats) at the end.
  // `ids` limits the work to one organization's projects (the org dashboard passes its own list).
  if (Array.isArray(ids) && !ids.length) return [];
  const all = Array.isArray(ids)
    ? await db.prepare('SELECT * FROM projects WHERE id = ANY(?::text[]) ORDER BY (archived_at IS NOT NULL), position NULLS LAST, seq').all(ids)
    : await db.prepare('SELECT * FROM projects ORDER BY (archived_at IS NOT NULL), position NULLS LAST, seq').all();
  return Promise.all(all.map(async (p) => {
    if (p.archived_at) return { id: p.id, name: p.name, description: p.description, archived_at: p.archived_at };
    const s = await summary(p.id, { persona: '' });
    const last = await db.prepare('SELECT * FROM runs WHERE project_id=? ORDER BY seq DESC LIMIT 1').get(p.id);
    return { id: p.id, name: p.name, description: p.description, target_domain: p.target_domain, questions: s.questions.length,
      active_questions: s.questions.filter((q) => q.active && !q.ignored).length, models: s.models.length, kpis: s.kpis,
      trend: s.trend.filter((t) => t.visibility != null).map((t) => ({ id: t.id, visibility: t.visibility })),
      last_run: last ? { id: last.id, number: last.number, status: last.status, created_at: last.created_at, completed: last.completed, failed: last.failed, total: last.total } : null,
      open_actions: (await db.prepare(`SELECT COUNT(*) n FROM actions WHERE project_id=? AND status NOT IN ('done','dismissed')`).get(p.id)).n,
      schedule: J(p.schedule, {}) };
  }));
}

// ---------- digest (#1) ----------
async function digest(projectId, days = 7) {
  const runs = await db.prepare(`SELECT * FROM runs WHERE project_id=? AND status IN ('done','cancelled') ORDER BY seq DESC`).all(projectId);
  if (!runs.length) return { empty: true };
  const latest = runs[0];
  const cutoff = Date.now() - days * 86400000;
  const sameKind = runs.filter((r) => r.id !== latest.id && r.web_search === latest.web_search);
  const baseline = sameKind.find((r) => Date.parse(r.created_at + 'Z') <= cutoff) || sameKind[sameKind.length - 1] || null;
  const d = baseline ? (await diff(projectId, baseline.id, latest.id, { persona: '*' })) : null;
  const s = await summary(projectId, {});
  const movers = s.perModel.filter((m) => m.cells).sort((a, b) => (b.visibility ?? 0) - (a.visibility ?? 0));
  const acc = await accuracy(projectId);
  return { latest, baseline, days, diff: d, kpis: s.kpis, perModel: movers, summary: latest.summary, inaccuracies: acc.items.slice(0, 10), broken_links: acc.broken_links.length,
    gaps: (await gaps(projectId)).slice(0, 5), open_actions: (await db.prepare(`SELECT * FROM actions WHERE project_id=? AND status NOT IN ('done','dismissed') ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'blocked' THEN 1 ELSE 2 END, id LIMIT 5`).all(projectId)) };
}

module.exports = {
  loadResponses, snapshot, kpis, summary, projectOut, runTrend, diff, gaps, headToHead, competitorTrend, heatmap, byTag, positions,
  webCompare, citations, framing, accuracy, discovery, cost, competitorProfile, questionDetail, home, digest,
};
