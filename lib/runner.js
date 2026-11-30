// Executes runs: questions × models × personas × samples, with bounded concurrency, budgets and retries.
const db = require('./db');
const or = require('./openrouter');
const { analyze, extractUrls, parseJSON } = require('./analyze');
const { judgeResponse, judgeEnabled } = require('./judge');
const { checkUrls } = require('./urls');

const CONCURRENCY = Math.max(1, Number(process.env.MAX_CONCURRENCY || 4));
const RETRIES = 2;
// Shared across Next.js bundles (API route, instrumentation) and hot reloads.
const state = (globalThis.__mmRunner ||= { cancelled: new Set(), listeners: new Map() });
const cancelled = state.cancelled;
/** fn(runId) runs when a run finishes. `key` makes re-registration (hot reload) replace instead of duplicate. */
function onRunFinished(fn, key = 'default') { state.listeners.set(key, fn); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withRetry(fn) {
  let lastErr;
  for (let i = 0; i <= RETRIES; i++) {
    try { return await fn(); } catch (e) {
      lastErr = e;
      const retryable = !e.status || e.status === 429 || e.status >= 500;
      if (!retryable || i === RETRIES) break;
      await sleep(1500 * (i + 1) ** 2);
    }
  }
  throw lastErr;
}

// ---- selection ----
async function gapQuestionIds(projectId) {
  // questions with no brand mention in any stored answer
  return (await db.prepare(`SELECT q.id FROM questions q WHERE q.project_id=? AND q.active=1 AND q.ignored=0 AND NOT EXISTS
    (SELECT 1 FROM responses r WHERE r.question_id=q.id AND r.status='ok' AND r.brand_mentioned=1)`).all(projectId)).map((r) => r.id);
}

async function selectJobs(projectId, opts) {
  const project = await db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  if (!project) throw Object.assign(new Error('Project not found'), { status: 404 });

  let questions = await db.prepare('SELECT * FROM questions WHERE project_id=? AND active=1 ORDER BY id').all(projectId);
  if (opts.questionIds?.length) questions = questions.filter((q) => opts.questionIds.includes(q.id));
  if (opts.tags?.length) {
    const want = opts.tags.map((t) => t.trim().toLowerCase());
    questions = questions.filter((q) => q.tags.split(',').map((t) => t.trim().toLowerCase()).some((t) => want.includes(t)));
  }
  if (opts.gapsOnly) { const g = new Set((await gapQuestionIds(projectId))); questions = questions.filter((q) => g.has(q.id)); }
  if (!opts.includeVariants) {
    // variants run with their parent unless explicitly excluded
  }

  let models = await db.prepare('SELECT * FROM tracked_models WHERE enabled=1 ORDER BY id').all();
  if (opts.modelIds?.length) models = models.filter((m) => opts.modelIds.includes(m.id));
  if (opts.webSearch) models = models.filter((m) => m.web_mode !== 'none');

  const allPersonas = parseJSON(project.personas, []);
  let personas = [''];
  if (opts.personas?.length) personas = opts.personas.filter((p) => p === '' || allPersonas.some((x) => x.name === p));
  if (!personas.length) personas = [''];
  const samples = Math.min(5, Math.max(1, Number(opts.samples || 1)));

  if (!questions.length) throw Object.assign(new Error('No questions match this selection'), { status: 400 });
  if (!models.length) throw Object.assign(new Error('No models selected — enable some under Models'), { status: 400 });
  return { project, questions, models, personas, samples, allPersonas };
}

// ---- cost estimate & budgets (#47) ----
async function estimate(projectId, opts) {
  const { questions, models, personas, samples } = await selectJobs(projectId, opts);
  const maxTok = Number(opts.maxTokens || process.env.MAX_TOKENS || 2000);
  const outTok = Math.min(maxTok, 750);
  let cost = 0;
  for (const q of questions) for (const m of models) {
    const inTok = Math.ceil(q.text.length / 4) + 60;
    cost += (inTok * m.prompt_price + outTok * m.completion_price + (opts.webSearch && m.web_mode === 'tool' ? 0.02 : 0)) * personas.length * samples;
  }
  const calls = questions.length * models.length * personas.length * samples;
  if ((await judgeEnabled())) cost += calls * 0.0015;
  return { calls, cost, questions: questions.length, models: models.length, personas: personas.length, samples };
}

async function monthSpend(projectId) {
  const r = (await db.prepare(`SELECT COALESCE(SUM(cost),0)+COALESCE(SUM(judge_cost),0) c FROM responses WHERE project_id=? AND created_at >= date_trunc('month', now())`).get(projectId)).c;
  const i = (await db.prepare(`SELECT COALESCE(SUM(cost),0) c FROM insights WHERE project_id=? AND created_at >= date_trunc('month', now())`).get(projectId)).c;
  return r + i;
}

async function checkBudget(project, est) {
  const problems = [];
  if (project.budget_run > 0 && est.cost > project.budget_run) problems.push(`estimated $${est.cost.toFixed(3)} exceeds the per-run cap of $${project.budget_run.toFixed(2)}`);
  if (project.budget_month > 0) {
    const spent = await monthSpend(project.id);
    if (spent + est.cost > project.budget_month) problems.push(`this month's spend ($${spent.toFixed(2)}) plus this run would exceed the monthly cap of $${project.budget_month.toFixed(2)}`);
  }
  return problems;
}

// ---- execution ----
const stmts = {
  ok: db.prepare(`UPDATE responses SET status='ok', error=NULL, content=?, prompt_tokens=?, completion_tokens=?, cost=?, latency_ms=?,
    brand_mentioned=?, brand_position=?, competitors=?, citations=?, brand_cited=?, resolved_model=?, generation_id=?, answer_urls=?, created_at=now() WHERE id=?`),
  fail: db.prepare(`UPDATE responses SET status='error', error=? WHERE id=?`),
  bump: db.prepare(`UPDATE runs SET completed=completed+1, failed=failed+?, cost=cost+? WHERE id=?`),
};

async function executeJob(runId, job, project, settings) {
  const { id, q, m, persona, personaPrompt } = job;
  try {
    const model = job.resolvedId || m.id;
    const system = [project.system_prompt, personaPrompt ? `About the person asking: ${personaPrompt}` : ''].filter(Boolean).join('\n\n');
    const r = await withRetry(async () => await or.chat({
      model, question: q.text, systemPrompt: system, webSearch: !!settings.webSearch, webMode: m.web_mode || 'tool',
      maxTokens: settings.maxTokens, temperature: settings.temperature, projectId: project.id,
    }));
    // Learn that this model searches natively so future runs skip the failing tool call (#40).
    if (settings.webSearch && r.web_mode_used === 'native' && m.web_mode === 'tool') {
      await db.prepare(`UPDATE tracked_models SET web_mode='native' WHERE id=?`).run(m.id);
      m.web_mode = 'native';
    }
    const cost = r.cost ?? ((r.prompt_tokens || 0) * m.prompt_price + (r.completion_tokens || 0) * m.completion_price);
    const a = analyze(r.content, project, r.citations);
    const urls = extractUrls(r.content).map((url) => ({ url }));
    await stmts.ok.run(r.content, r.prompt_tokens, r.completion_tokens, cost, r.latency_ms, a.brand_mentioned, a.brand_position,
      JSON.stringify(a.competitors), JSON.stringify(r.citations), a.brand_cited, r.resolved_model, r.generation_id, JSON.stringify(urls), id);
    await stmts.bump.run(0, cost || 0, runId);
    if (await judgeEnabled()) await withRetry(() => judgeResponse(id)).catch((e) => console.warn(`judge #${id}: ${e.message}`));
    if (urls.length) checkUrls(id, urls.map((u) => u.url)).catch(() => {});
  } catch (e) {
    await stmts.fail.run(String(e.message || e).slice(0, 1000), id);
    await stmts.bump.run(1, 0, runId);
  }
}

async function runJobs(runId, jobs, project, settings) {
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      if (cancelled.has(runId)) return;
      const job = jobs[next++];
      await executeJob(runId, job, project, settings);
      if (project.budget_run > 0) {
        const spent = (await db.prepare('SELECT cost FROM runs WHERE id=?').get(runId)).cost;
        if (spent > project.budget_run) {
          await db.prepare('UPDATE runs SET budget_stopped=1 WHERE id=?').run(runId);
          await db.notify(project.id, 'warn', `Run #${runId} stopped at its budget cap`, `Spent $${spent.toFixed(2)} of $${project.budget_run.toFixed(2)}.`, `#/p/${project.id}/runs/${runId}`);
          cancelled.add(runId);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
  const status = cancelled.has(runId) ? 'cancelled' : 'done';
  if (status === 'cancelled') await db.prepare(`UPDATE responses SET status='error', error='Cancelled' WHERE run_id=? AND status='pending'`).run(runId);
  await db.prepare(`UPDATE runs SET status=?, finished_at=now() WHERE id=?`).run(status, runId);
  cancelled.delete(runId);
  for (const fn of state.listeners.values()) { try { await fn(runId); } catch (e) { console.warn('run listener:', e.message); } }
}

/**
 * opts: { questionIds, modelIds, tags, gapsOnly, personas, samples, temperature, maxTokens, webSearch, trigger, force }
 */
async function startRun(projectId, opts = {}) {
  const sel = await selectJobs(projectId, opts);
  const { project, questions, models, personas, samples, allPersonas } = sel;
  if (!opts.force) {
    const problems = await checkBudget(project, (await estimate(projectId, opts)));
    if (problems.length) throw Object.assign(new Error(`Budget: ${problems.join('; ')}. Raise the cap in Settings or start with "override budget".`), { status: 400, budget: true });
  }
  // Resolve auto:<provider> entries once per run (#38)
  const resolved = {};
  for (const m of models) if (m.id.startsWith('auto:')) resolved[m.id] = await or.resolveModelId(m.id);

  const settings = {
    webSearch: !!opts.webSearch, samples, personas, temperature: opts.temperature ?? null, maxTokens: opts.maxTokens || Number(process.env.MAX_TOKENS || 2000),
    tags: opts.tags || [], gapsOnly: !!opts.gapsOnly, models: models.map((m) => m.id), resolved, judge: (await judgeEnabled()) ? (await or.aiModel('judge')) : null,
  };
  const total = questions.length * models.length * personas.length * samples;
  const runId = Number((await db.prepare('INSERT INTO runs (project_id, web_search, trigger, total, settings) VALUES (?,?,?,?,?)')
    .run(projectId, opts.webSearch ? 1 : 0, opts.trigger || 'manual', total, JSON.stringify(settings))).lastInsertRowid);

  const insert = db.prepare('INSERT INTO responses (run_id, project_id, question_id, model_id, sample_idx, persona) VALUES (?,?,?,?,?,?)');
  const jobs = [];
  await db.tx(async () => {
    for (const q of questions) for (const m of models) for (const persona of personas) for (let s = 0; s < samples; s++) {
      const id = Number((await insert.run(runId, projectId, q.id, m.id, s, persona)).lastInsertRowid);
      jobs.push({ id, q, m, persona, personaPrompt: allPersonas.find((p) => p.name === persona)?.prompt || '', resolvedId: resolved[m.id] });
    }
  });
  const done = await runJobs(runId, jobs, project, settings);
  require('./background').keepAlive(done);
  return { runId, total, done };
}

// Re-run only the failed cells of a run, in place (#45).
async function retryFailed(runId) {
  const run = await db.prepare('SELECT * FROM runs WHERE id=?').get(runId);
  if (!run) throw Object.assign(new Error('Run not found'), { status: 404 });
  if (run.status === 'running') throw Object.assign(new Error('Run is still in progress'), { status: 400 });
  const project = await db.prepare('SELECT * FROM projects WHERE id=?').get(run.project_id);
  const failed = await db.prepare(`SELECT r.id, r.model_id, r.persona, r.question_id FROM responses r WHERE r.run_id=? AND r.status='error'`).all(runId);
  if (!failed.length) throw Object.assign(new Error('Nothing failed in this run'), { status: 400 });
  const settings = { ...db.json(run.settings, {}), webSearch: !!run.web_search };
  const personas = parseJSON(project.personas, []);
  const models = Object.fromEntries((await db.prepare('SELECT * FROM tracked_models').all()).map((m) => [m.id, m]));
  const jobs = (await Promise.all(failed.map(async (f) => ({
    id: f.id,
    q: (await db.prepare('SELECT * FROM questions WHERE id=?').get(f.question_id)),
    m: models[f.model_id] || { id: f.model_id, prompt_price: 0, completion_price: 0, web_mode: 'tool' },
    persona: f.persona, personaPrompt: personas.find((p) => p.name === f.persona)?.prompt || '',
    resolvedId: settings.resolved?.[f.model_id],
  })))).filter((j) => j.q);
  await db.prepare(`UPDATE responses SET status='pending', error=NULL WHERE run_id=? AND status='error'`).run(runId);
  await db.prepare(`UPDATE runs SET status='running', completed=completed-?, failed=failed-?, finished_at=NULL WHERE id=?`).run(jobs.length, jobs.length, runId);
  const done = await runJobs(runId, jobs, project, settings);
  require('./background').keepAlive(done);
  return { runId, retrying: jobs.length, done };
}

function cancelRun(runId) { cancelled.add(Number(runId)); }

// Re-score stored answers after brand/competitor terms change (no API calls).
async function reanalyzeProject(projectId) {
  const project = await db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  const rows = await db.prepare(`SELECT id, content, citations, judge FROM responses WHERE project_id=? AND status='ok'`).all(projectId);
  const upd = db.prepare(`UPDATE responses SET brand_mentioned=?, brand_position=?, competitors=?, brand_cited=? WHERE id=?`);
  await db.tx(async () => {
    for (const r of rows) {
      const a = analyze(r.content, project, parseJSON(r.citations, []));
      const j = parseJSON(r.judge, null);
      const mentioned = a.brand_mentioned || (j?.mentioned ? 1 : 0);
      const pos = a.brand_position || (j?.mentioned && Number.isInteger(j.rank) ? j.rank : null);
      await upd.run(mentioned, pos, JSON.stringify(a.competitors), a.brand_cited, r.id);
    }
  });
  return rows.length;
}

module.exports = { startRun, cancelRun, retryFailed, reanalyzeProject, estimate, monthSpend, onRunFinished, gapQuestionIds };
