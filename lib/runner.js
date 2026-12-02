// Executes runs: questions × models × personas × samples, with bounded concurrency, budgets and retries.
const { createHash } = require('node:crypto');
const { runReference } = require('./runLabels');
const { estimateQuarterCredits, featureQuarterCredits } = require('./checkCreditQuote');
const { canCompareWebTool } = require('./searchComparison');
const db = require('./db');
const free = require('./freeQuota');
const or = require('./openrouter');
const tavily = require('./tavily');
const { analyze, extractUrls, parseJSON } = require('./analyze');
const { judgeResponse, judgeEnabled } = require('./judge');
const { checkUrls } = require('./urls');

const CONCURRENCY = Math.max(1, Number(process.env.MAX_CONCURRENCY || 4));
// Answers per model at a time. Models run side by side, so a run asks up to models × LANE_CONCURRENCY at once
// (capped by MAX_PARALLEL) and one slow model never holds up the others.
const LANE_CONCURRENCY = Math.max(1, Number(process.env.MM_LANE_CONCURRENCY || 4));
const MAX_PARALLEL = Math.max(1, Number(process.env.MM_MAX_PARALLEL || 48));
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

  let questions = await db.prepare('SELECT * FROM questions WHERE project_id=? AND active=1 ORDER BY seq').all(projectId);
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
  const sampleCount = Number(opts.samples);
  const samples = Number.isFinite(sampleCount) ? Math.min(5, Math.max(1, Math.trunc(sampleCount))) : 1;

  if (!questions.length) throw Object.assign(new Error('No questions match this selection'), { status: 400 });
  if (!models.length) throw Object.assign(new Error('No models selected — enable some under Models'), { status: 400 });
  return { project, questions, models, personas, samples, allPersonas };
}

// ---- cost estimate & budgets (#47) ----

// OpenRouter routes the tool automatically. With no matching history, one default Exa search is a planning
// assumption, not an invoice quote: https://openrouter.ai/tool/web-search/. With Tavily (lib/tavily.js) it is one
// basic Tavily search instead.
const SEARCH_ESTIMATE_PER_ANSWER = 0.007;

async function selectComparisonJobs(projectId, opts) {
  const selection = await selectJobs(projectId, { ...opts, webSearch: false });
  const models = selection.models.filter(canCompareWebTool);
  if (!models.length) throw answerError(400, 'Both needs a model that supports switching web search on and off. Native-search and no-web models are not comparable.');
  const questions = selection.questions.filter((q) => !q.ignored);
  if (!questions.length) throw answerError(400, 'No active, non-ignored questions match this comparison.');
  return { ...selection, questions, models, skippedModels: selection.models.filter((m) => !canCompareWebTool(m)).map((m) => m.name || m.id) };
}

/** Averages from past answers (last 90 days): per model and overall. Feeds modelSets.perAnswer(). */
async function modelUsage(webSearch) {
  const rows = await db.prepare(`SELECT r.model_id, COUNT(*)::int answers, AVG(r.prompt_tokens)::float prompt_tokens,
      AVG(r.completion_tokens)::float completion_tokens, AVG(r.cost)::float cost
    FROM responses r JOIN runs ru ON ru.id=r.run_id
    WHERE r.status='ok' AND r.created_at > now() - interval '90 days' AND r.completion_tokens IS NOT NULL
      AND r.cost IS NOT NULL AND (?::integer IS NULL OR COALESCE(ru.web_search,0)=?)
    GROUP BY r.model_id`).all(webSearch == null ? null : Number(webSearch), webSearch == null ? null : Number(webSearch));
  const byModel = Object.fromEntries(rows.map((r) => [r.model_id, r]));
  const n = rows.reduce((s, r) => s + r.answers, 0);
  const avg = (k) => (n ? rows.reduce((s, r) => s + r[k] * r.answers, 0) / n : null);
  return { byModel, overall: { answers: n, prompt_tokens: avg('prompt_tokens'), completion_tokens: avg('completion_tokens'), cost: avg('cost') } };
}

/**
 * Cost of a run before starting it. Per question × model, in order of preference:
 *   1. what this exact question cost on this model before (average of its past answers, scoring included),
 *   2. this model's average answer (tokens × price, or its billed cost),
 *   3. list prices × typical token counts.
 */
async function estimate(projectId, opts, jobs) {
  const { questions, models, personas, samples } = jobs ?? await selectJobs(projectId, opts);
  const { perAnswer } = require('./modelSets');
  const usage = await modelUsage(!!opts.webSearch);
  const searchEngine = opts.webSearch ? await tavily.webSearchEngine() : null;
  const searchPerAnswer = searchEngine === 'tavily' ? tavily.searchCost() : SEARCH_ESTIMATE_PER_ANSWER;
  const judgeOn = await judgeEnabled();
  const summaryOn = (await db.getSetting('auto_summary')) !== '0';
  const history = new Map((await db.prepare(`SELECT r.question_id, r.model_id, AVG(r.cost)::float cost,
      AVG(COALESCE(r.judge_cost,0))::float judge_cost, AVG(r.prompt_tokens)::float pt, AVG(r.completion_tokens)::float ct
    FROM responses r JOIN runs ru ON ru.id=r.run_id
    WHERE r.project_id=? AND r.status='ok' AND r.cost IS NOT NULL AND COALESCE(ru.web_search,0)=?
      AND r.question_id = ANY(?::text[]) AND r.model_id = ANY(?::text[])
    GROUP BY r.question_id, r.model_id`).all(projectId, opts.webSearch ? 1 : 0, questions.map((q) => q.id), models.map((m) => m.id)))
    .map((r) => [`${r.question_id}|${r.model_id}`, r]));
  const avgJudge = (await db.prepare(`SELECT AVG(judge_cost)::float c FROM responses WHERE judge_cost > 0 AND created_at > now() - interval '90 days'`).get())?.c || 0.0015;
  // Quote the summary separately, using only this project's recorded summaries.
  const summaryAverage = summaryOn ? (await db.prepare(`SELECT AVG(cost)::float AS cost
    FROM insights WHERE project_id=? AND kind='run_summary' AND cost > 0
      AND created_at > now() - interval '90 days'`).get(projectId))?.cost : null;
  const summaryQuarters = summaryOn ? featureQuarterCredits('summary', summaryAverage ?? 0.01) : 0;
  const reps = personas.length * samples;
  let cost = 0, tokens = 0, assumedSearchCalls = 0, unknownSearchCalls = 0;
  let answerQuarters = 0, scoringQuarters = 0, quoteIncomplete = summaryQuarters == null;
  const sources = { same_question: 0, model_history: 0, list_price: 0 };
  const byModel = {};
  for (const m of models) {
    const base = perAnswer(m, usage);
    const row = (byModel[m.id] = { id: m.id, name: m.name, cost: 0, tokens: 0, prompt_tokens: base.prompt_tokens, completion_tokens: base.completion_tokens, per_answer: base.cost, source: base.source });
    for (const q of questions) {
      const h = history.get(`${q.id}|${m.id}`);
      let c, t;
      const judgeCost = judgeOn ? h?.judge_cost || avgJudge : 0;
      if (h) {
        c = h.cost;
        t = (h.pt || base.prompt_tokens) + (h.ct || base.completion_tokens);
        sources.same_question += reps;
      } else {
        const withoutHistory = opts.webSearch && base.source !== 'history';
        const tool = (m.web_mode || 'tool') === 'tool';
        if (withoutHistory) {
          if (tool) assumedSearchCalls += reps;
          else unknownSearchCalls += reps;
        }
        c = base.cost + (withoutHistory && tool ? searchPerAnswer : 0);
        t = base.prompt_tokens + base.completion_tokens;
        sources[base.source === 'history' ? 'model_history' : 'list_price'] += reps;
      }
      const estimatedQuarters = estimateQuarterCredits(c);
      const judgeQuarters = judgeOn ? featureQuarterCredits('scoring', judgeCost) : 0;
      if (estimatedQuarters == null || judgeQuarters == null
          || !Number.isSafeInteger(answerQuarters + scoringQuarters + (summaryQuarters ?? 0) + (estimatedQuarters + judgeQuarters) * reps)) {
        quoteIncomplete = true;
      } else {
        answerQuarters += estimatedQuarters * reps;
        scoringQuarters += judgeQuarters * reps;
      }
      row.cost += (c + judgeCost) * reps; row.tokens += t * reps;
    }
    cost += row.cost; tokens += row.tokens;
  }
  const calls = questions.length * models.length * reps;
  const breakdown = quoteIncomplete || unknownSearchCalls ? null : {
    answers: answerQuarters / 4, scoring: scoringQuarters / 4, summary: summaryQuarters / 4,
  };
  return { calls, cost, tokens, estimated_check_credits: breakdown ? (answerQuarters + scoringQuarters + summaryQuarters) / 4 : null,
    estimated_credit_breakdown: breakdown, sources, models: models.length, questions: questions.length, personas: personas.length, samples,
    by_model: Object.values(byModel), search_assumption: { calls: assumedSearchCalls, per_answer: searchPerAnswer, unknown_calls: unknownSearchCalls, engine: searchEngine && (searchEngine === 'tavily' ? 'tavily' : 'exa') } };
}

async function estimateComparison(projectId, opts, jobs) {
  const selection = jobs ?? await selectComparisonJobs(projectId, opts);
  const [off, on] = await Promise.all([estimate(projectId, { ...opts, webSearch: false }, selection),
    estimate(projectId, { ...opts, webSearch: true }, selection)]);
  const a = off.estimated_credit_breakdown, b = on.estimated_credit_breakdown;
  return { ...off, calls: off.calls + on.calls, cost: off.cost + on.cost, tokens: off.tokens + on.tokens, run_count: 2,
    estimated_check_credits: off.estimated_check_credits == null || on.estimated_check_credits == null ? null : off.estimated_check_credits + on.estimated_check_credits,
    estimated_credit_breakdown: a && b ? { answers: a.answers + b.answers, scoring: a.scoring + b.scoring, summary: a.summary + b.summary } : null,
    skipped_models: selection.skippedModels, breakdown: [{ mode: 'off', ...off }, { mode: 'on', ...on }] };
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
  bump: db.prepare(`UPDATE runs SET completed=completed+1, failed=failed+?, cost=cost+?, active_at=now() WHERE id=?`),
};

async function executeJob(runId, job, project, settings) {
  const { id, q, m, persona, personaPrompt } = job;
  try {
    const model = job.resolvedId || m.id;
    const system = [settings.comparisonInputs?.systemPrompt ?? project.system_prompt, personaPrompt ? `About the person asking: ${personaPrompt}` : ''].filter(Boolean).join('\n\n');
    const r = await withRetry(async () => await or.chat({
      model, question: q.text, systemPrompt: system, webSearch: !!settings.webSearch, webMode: m.web_mode || 'tool',
      maxTokens: settings.maxTokens, temperature: settings.temperature, projectId: project.id, strictWeb: Boolean(settings.searchComparison),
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

// ---- one answer at a time (shared by in-process runs and Vercel Workflow steps) ----

/** Everything executeJob needs for one stored answer, loaded from the database. */
async function loadAnswer(responseId) {
  const r = await db.prepare('SELECT * FROM responses WHERE id=?').get(responseId);
  if (!r) return null;
  const run = await db.prepare('SELECT * FROM runs WHERE id=?').get(r.run_id);
  const project = await db.prepare('SELECT * FROM projects WHERE id=?').get(r.project_id);
  const q = await db.prepare('SELECT * FROM questions WHERE id=?').get(r.question_id);
  const settings = { ...db.json(run.settings, {}), webSearch: !!run.web_search };
  const comparisonQuestion = settings.comparisonInputs?.questions?.[r.question_id];
  const m = settings.addedAnswers?.[r.id] ?? settings.comparisonModels?.[r.model_id] ?? (await db.prepare('SELECT * FROM tracked_models WHERE id=?').get(r.model_id))
    ?? { id: r.model_id, prompt_price: 0, completion_price: 0, web_mode: 'tool' };
  const personaPrompt = settings.comparisonInputs?.personas?.[r.persona] ?? parseJSON(project.personas, []).find((p) => p.name === r.persona)?.prompt ?? '';
  return { r, run, project, settings, job: { id: r.id, q: comparisonQuestion == null ? q : { ...q, text: comparisonQuestion }, m,
    persona: r.persona, personaPrompt, resolvedId: settings.resolved?.[r.model_id] } };
}

const stopAnswer = async (runId, responseId, why) => {
  const { changes } = await db.prepare(`UPDATE responses SET status='error', error=? WHERE id=? AND status='pending'`).run(why, responseId);
  if (changes) await stmts.bump.run(1, 0, runId);
};

/**
 * Ask one pending answer and store the result. Idempotent: an answer that is no longer pending is left alone,
 * so a Workflow step that is retried after a crash never pays for the same answer twice.
 * Returns 'skipped' | 'cancelled' | 'budget' | 'done'.
 */
async function executeResponse(responseId) {
  responseId = await db.currentId('responses', responseId); // Workflow runs started before the id switch pass old numbers
  const ctx = await loadAnswer(responseId);
  if (!ctx || ctx.r.status !== 'pending' || !ctx.job.q) return 'skipped';
  const { run, project } = ctx;
  if (ctx.settings.cancelRequested || cancelled.has(run.id)) { await stopAnswer(run.id, responseId, 'Cancelled'); return 'cancelled'; }
  if (project.budget_run > 0 && run.cost > project.budget_run) {
    const first = (await db.prepare('UPDATE runs SET budget_stopped=1 WHERE id=? AND budget_stopped=0').run(run.id)).changes;
    if (first) await db.notify(project.id, 'warn', `${runReference(run.number)} stopped at its budget cap`, `Spent $${run.cost.toFixed(2)} of $${project.budget_run.toFixed(2)}.`, `#/p/${project.id}/runs/${run.id}`);
    await stopAnswer(run.id, responseId, 'Stopped at the run budget cap');
    return 'budget';
  }
  await executeJob(run.id, ctx.job, project, ctx.settings);
  return 'done';
}

/** Close the run once no answer is pending (several executors may finish answers of one run). Runs the listeners once. */
async function finishRunIfDone(runId) {
  runId = await db.currentId('runs', runId);
  const closed = await db.tx(async () => {
    const run = await db.prepare('SELECT settings, status FROM runs WHERE id=? FOR UPDATE').get(runId);
    if (run?.status !== 'running' || await db.prepare("SELECT 1 FROM responses WHERE run_id=? AND status='pending' LIMIT 1").get(runId)) return null;
    const settings = db.json(run.settings, {});
    const addition = !!settings.modelAddition;
    delete settings.modelAddition;
    await db.prepare('UPDATE runs SET status=?, finished_at=now(), settings=? WHERE id=?')
      .run(settings.cancelRequested ? 'cancelled' : 'done', JSON.stringify(settings), runId);
    return { addition };
  });
  if (!closed) return false;
  cancelled.delete(String(runId));
  // Adding one answer should not pay for an automatic report summary or re-send run alerts.
  if (closed.addition) return true;
  require('./api'); // registers the summary and alert listeners when this runs outside the API route (Workflow steps)
  for (const fn of state.listeners.values()) { try { await fn(runId); } catch (e) { console.warn('run listener:', e.message); } }
  return true;
}

/** In-process engine: bounded concurrency in this server process (localhost, tests). */
/**
 * Split answers into one lane per model, so models are asked side by side. Pure; exported for tests.
 * laneConcurrency is lowered when needed so models × laneConcurrency stays within maxParallel.
 */
function planLanes(rows, laneConcurrency = LANE_CONCURRENCY, maxParallel = MAX_PARALLEL) {
  const lanes = new Map();
  for (const r of rows) { if (!lanes.has(r.model_id)) lanes.set(r.model_id, []); lanes.get(r.model_id).push(r.id); }
  const list = [...lanes.values()];
  const perLane = Math.max(1, Math.min(laneConcurrency, Math.floor(maxParallel / Math.max(1, list.length))));
  return { lanes: list, perLane };
}
async function lanesFor(ids) {
  const rows = await db.prepare('SELECT id, model_id FROM responses WHERE id = ANY(?::text[]) ORDER BY seq').all(ids);
  return planLanes(rows);
}

/** In-process engine (localhost, tests): the same lanes, inside this server process. */
async function runInProcess(runId, ids) {
  const { lanes, perLane } = await lanesFor(ids);
  await Promise.all(lanes.map(async (lane) => {
    let next = 0;
    const worker = async () => { while (next < lane.length) await executeResponse(lane[next++]); };
    await Promise.all(Array.from({ length: Math.min(perLane, lane.length) }, worker));
  }));
  await Promise.all((Array.isArray(runId) ? runId : [runId]).map(finishRunIfDone));
}

/** Durable runs with Vercel Workflow (each answer is its own step) on Vercel, or locally with MM_WORKFLOW=1. */
const workflowEnabled = () => (!!process.env.VERCEL || process.env.MM_WORKFLOW === '1') && process.env.MM_WORKFLOW !== '0';

/** Start answering `ids` of a run, with Workflow when available, else in this process. */
async function launch(runId, ids) {
  const wf = globalThis.__mmLaunchWorkflow; // registered by the API and cron route handlers (they own the start() call)
  if (workflowEnabled() && wf) {
    const { lanes, perLane } = await lanesFor(ids);
    const workflowRunId = await wf(runId, lanes, perLane);
    await db.tx(async () => {
      for (const id of Array.isArray(runId) ? runId : [runId]) {
        const run = await db.prepare('SELECT settings FROM runs WHERE id=? FOR UPDATE').get(id);
        if (!run) continue;
        const settings = db.json(run.settings, {});
        await db.prepare('UPDATE runs SET settings=? WHERE id=?').run(JSON.stringify({ ...settings, engine: 'workflow', workflowRuns: [...(settings.workflowRuns || []), workflowRunId].slice(-20) }), id);
      }
    });
    return { engine: 'workflow', done: Promise.resolve() };
  }
  const done = runInProcess(runId, ids);
  require('./background').keepAlive(done);
  return { engine: 'process', done };
}

async function settingsFor(sel, opts) {
  const { models, personas, samples } = sel;
  const resolved = {};
  for (const m of models) if (m.id.startsWith('auto:')) resolved[m.id] = await or.resolveModelId(m.id);
  return {
    webSearch: !!opts.webSearch, samples, personas, temperature: opts.temperature ?? null, maxTokens: opts.maxTokens || Number(process.env.MAX_TOKENS || 2000),
    tags: opts.tags || [], gapsOnly: !!opts.gapsOnly, models: models.map((m) => m.id), resolved, judge: (await judgeEnabled()) ? (await or.aiModel('judge')) : null,
  };
}

async function lockedRunProject(projectId, expectedOrganizationId, expectedSchedule) {
  const project = await db.prepare('SELECT * FROM projects WHERE id=? FOR NO KEY UPDATE').get(projectId);
  if (!project || (expectedOrganizationId !== undefined && project.owned_organization_id !== expectedOrganizationId)) {
    throw answerError(404, 'Project not found.');
  }
  if (expectedSchedule !== undefined && project.schedule !== expectedSchedule) {
    throw answerError(409, 'The project schedule changed.');
  }
  return project;
}

async function insertRun(projectId, sel, opts, settings) {
  const { questions, models, personas, samples } = sel;
  const total = questions.length * models.length * personas.length * samples;
  // Serialize number allocation per project, in the same transaction as quota admission.
  await lockedRunProject(projectId, opts.expectedOrganizationId, opts.expectedSchedule);
  const { id: runId, number } = await db.prepare(`INSERT INTO runs (project_id, web_search, trigger, total, settings, number)
    VALUES (?,?,?,?,?, (SELECT COALESCE(MAX(number),0)+1 FROM runs WHERE project_id=?))
    RETURNING id, number`).get(projectId, opts.webSearch ? 1 : 0, opts.trigger || 'manual', total, JSON.stringify(settings), projectId);
  const insert = db.prepare('INSERT INTO responses (run_id, project_id, question_id, model_id, sample_idx, persona) VALUES (?,?,?,?,?,?)');
  const ids = [];
  for (const q of questions) for (const m of models) for (const persona of personas) for (let s = 0; s < samples; s++) {
    ids.push((await insert.run(runId, projectId, q.id, m.id, s, persona)).lastInsertRowid);
  }
  return { runId, number, ids, total };
}

const rejectBudget = (problems) => {
  if (problems.length) throw answerError(400, `Budget: ${problems.join('; ')}. Raise the cap in Settings or start with "override budget".`, { budget: true });
};

/** Existing single-run path. Old web_search callers and saved schedules keep their contract. */
async function startRun(projectId, opts = {}) {
  const orgId = free.configuredOrg();
  const fingerprint = orgId ? free.requestFingerprint(projectId, opts) : null;
  if (orgId) {
    await free.bindConfiguredOrg();
    const replayed = await free.replay(orgId, opts.requestKey, fingerprint);
    if (replayed) return { ...replayed, done: Promise.resolve() };
    await free.assertKey(orgId);
  }
  const sel = await selectJobs(projectId, opts);
  if (!opts.force) rejectBudget(await checkBudget(sel.project, await estimate(projectId, opts, sel)));
  const settings = await settingsFor(sel, opts);
  const insert = () => insertRun(projectId, sel, opts, settings);
  const admission = orgId ? await free.admit(orgId, opts.requestKey, fingerprint, insert) : await db.tx(insert);
  if (admission.replayed) return { ...admission, done: Promise.resolve() };
  const { runId, number, ids, total } = admission;
  const { engine, done } = await launch(runId, ids);
  return { runId, number, total, engine, done };
}

async function comparisonReceipt(projectId, key, fingerprint) {
  const row = await db.prepare(`SELECT c.fingerprint, c.total_per_run, l.id off_run_id, l.number off_number,
    r.id on_run_id, r.number on_number FROM search_comparison_requests c
    LEFT JOIN runs l ON l.id=c.off_run_id LEFT JOIN runs r ON r.id=c.on_run_id
    WHERE c.project_id=? AND c.request_key=?`).get(projectId, key);
  if (!row) return null;
  if (row.fingerprint !== fingerprint) throw answerError(409, 'That comparison request key was already used with different options.');
  if (!row.off_run_id || !row.on_run_id) throw answerError(410, 'One of the original comparison runs was deleted. Start a new comparison if you still need it.');
  return { replayed: true, runs: [
    { mode: 'off', runId: row.off_run_id, number: row.off_number, total: row.total_per_run },
    { mode: 'on', runId: row.on_run_id, number: row.on_number, total: row.total_per_run },
  ] };
}

async function startComparison(projectId, opts = {}) {
  const key = free.requestKey(opts.requestKey);
  const fingerprint = free.requestFingerprint(projectId, { ...opts, webSearch: 'both' });
  const orgId = free.configuredOrg();
  if (orgId) await free.bindConfiguredOrg();
  const replayed = await comparisonReceipt(projectId, key, fingerprint);
  if (replayed) return { ...replayed, done: Promise.resolve() };
  if (orgId) await free.assertKey(orgId);
  const sel = await selectComparisonJobs(projectId, opts);
  const settings = await settingsFor(sel, { ...opts, webSearch: false });
  // Snapshot the model configurations. Tracking settings may change while the workflow is pending.
  const comparisonModels = Object.fromEntries(sel.models.map((m) => [m.id, {
    id: m.id, name: m.name, web_mode: m.web_mode || 'tool', prompt_price: m.prompt_price, completion_price: m.completion_price,
  }]));
  const admission = async (quota) => {
    // Quota lock (if present) precedes project lock, matching the single-run ordering.
    const project = await lockedRunProject(projectId, opts.expectedOrganizationId, opts.expectedSchedule);
    const existing = await comparisonReceipt(projectId, key, fingerprint);
    if (existing) return existing;
    if (quota) await quota.requireCapacity(2);
    if (!opts.force) {
      const est = await estimateComparison(projectId, opts, sel);
      const problems = est.breakdown.filter((r) => project.budget_run > 0 && r.cost > project.budget_run)
        .map((r) => `${r.mode === 'on' ? 'Web search' : 'No web search'} estimated at $${r.cost.toFixed(3)} exceeds the per-run cap of $${project.budget_run.toFixed(2)}`);
      const spent = project.budget_month > 0 ? await monthSpend(projectId) : 0;
      if (project.budget_month > 0 && spent + est.cost > project.budget_month) problems.push(`this month's spend ($${spent.toFixed(2)}) plus both runs would exceed the monthly cap of $${project.budget_month.toFixed(2)}`);
      rejectBudget(problems);
    }
    const comparisonInputs = {
      systemPrompt: sel.project.system_prompt || '',
      questions: Object.fromEntries(sel.questions.map((q) => [q.id, q.text])),
      personas: Object.fromEntries(sel.personas.map((persona) => [persona, sel.allPersonas.find((p) => p.name === persona)?.prompt || ''])),
    };
    const comparisonSettings = { ...settings, comparisonModels, comparisonInputs };
    const off = await insertRun(projectId, sel, { ...opts, webSearch: false }, comparisonSettings);
    const on = await insertRun(projectId, sel, { ...opts, webSearch: true }, { ...comparisonSettings, webSearch: true });
    const pair = { offRunId: off.runId, onRunId: on.runId };
    const save = db.prepare('UPDATE runs SET settings=? WHERE id=?');
    await save.run(JSON.stringify({ ...comparisonSettings, searchComparison: pair }), off.runId);
    await save.run(JSON.stringify({ ...comparisonSettings, webSearch: true, searchComparison: pair }), on.runId);
    await db.prepare('INSERT INTO search_comparison_requests (project_id, request_key, fingerprint, total_per_run, off_run_id, on_run_id) VALUES (?,?,?,?,?,?)')
      .run(projectId, key, fingerprint, off.total, off.runId, on.runId);
    if (quota) {
      const namespace = createHash('sha256').update(JSON.stringify([projectId, key])).digest('hex');
      await quota.record(`comparison:${namespace}:off`, fingerprint, off);
      await quota.record(`comparison:${namespace}:on`, fingerprint, on);
    }
    return { runs: [{ mode: 'off', ...off }, { mode: 'on', ...on }] };
  };
  const out = orgId ? await free.withQuotaLock(orgId, admission) : await db.tx(() => admission(null));
  if (out.replayed) return { ...out, done: Promise.resolve() };
  // One workflow owns both legs, so an ambiguous network retry never starts a second leg or another copy.
  const { engine, done } = await launch(out.runs.map((r) => r.runId), out.runs.flatMap((r) => r.ids));
  return { runs: out.runs, engine, done };
}

const answerError = (status, message, extra) => Object.assign(new Error(message), { status, ...extra });
async function modelSource(responseId) {
  const r = await db.prepare(`SELECT r.id, r.run_id, r.project_id, r.question_id, r.persona,
    ru.web_search, ru.status run_status FROM responses r JOIN runs ru ON ru.id=r.run_id AND ru.project_id=r.project_id
    WHERE r.id=?`).get(responseId);
  if (!r) throw answerError(404, 'Answer not found.');
  return r;
}

const modelRows = (source) => db.prepare(`SELECT r.id, r.model_id, r.resolved_model, r.status, r.sample_idx, r.persona,
  (ru.settings::jsonb->'addedAnswers'->r.id IS NOT NULL) supplemental,
  COALESCE(m.name, ru.settings::jsonb->'addedAnswers'->r.id->>'name', r.model_id) model
  FROM responses r JOIN runs ru ON ru.id=r.run_id LEFT JOIN tracked_models m ON r.model_id=m.id
  WHERE r.run_id=? AND r.project_id=? AND r.question_id=? ORDER BY r.seq`).all(source.run_id, source.project_id, source.question_id);
const matchingModel = (models, id) => models.find((m) => m.model_id === id || m.resolved_model === id);

async function extraModelCatalog(source) {
  const { key } = await or.getKey(source.project_id);
  if (!key) throw answerError(400, 'Add an OpenRouter key before asking another model.');
  const models = await or.getCatalog(false, key);
  const tracked = new Map((await db.prepare('SELECT id, web_mode FROM tracked_models').all()).map((m) => [m.id, m.web_mode]));
  return models.filter((m) => !m.alias && !m.id.startsWith('auto:')).map((m) => {
    const webMode = tracked.get(m.id) || (m.provider === 'perplexity' ? 'native' : 'tool');
    return { ...m, web_mode: webMode };
  }).filter((m) => !source.web_search || (m.web_mode !== 'none' && (m.web_mode === 'native' || m.supports_tools !== false)));
}

async function additionalModelOptions(responseId) {
  const source = await modelSource(responseId);
  if (source.run_status !== 'done') throw answerError(409, 'Wait for this run to finish before asking another model.');
  const [catalog, asked] = await Promise.all([extraModelCatalog(source), modelRows(source)]);
  return require('./modelOptions').modelOptions(catalog.filter((m) => !matchingModel(asked, m.id)), { includeFree: true });
}

async function askAdditionalModel(responseId, modelId, expectedOrganizationId = undefined) {
  if (typeof modelId !== 'string' || modelId.length > 200 || !modelId) throw answerError(400, 'Choose a model.');
  const source = await modelSource(responseId);
  const prior = matchingModel(await modelRows(source), modelId);
  if (prior) return { responseId: prior.id, existing: true, done: Promise.resolve() };
  if (source.run_status !== 'done') throw answerError(409, 'Wait for this run to finish before asking another model.');
  await free.assertAdmittedRun(source.run_id);
  const model = (await extraModelCatalog(source)).find((m) => m.id === modelId);
  if (!model) throw answerError(400, 'Choose an available model that supports this run’s search setting.');

  const result = await db.tx(async () => {
    const run = await db.prepare('SELECT * FROM runs WHERE id=? FOR UPDATE').get(source.run_id);
    if (!run) throw answerError(404, 'Run not found.');
    const existing = matchingModel(await modelRows(source), modelId);
    if (existing) return { responseId: existing.id, existing: true };
    if (run.status !== 'done') throw answerError(409, 'Wait for this run to finish before asking another model.');
    const project = await lockedRunProject(source.project_id, expectedOrganizationId);
    const question = await db.prepare('SELECT * FROM questions WHERE id=? AND project_id=?').get(source.question_id, source.project_id);
    if (!project || project.archived_at || !question?.active || question.ignored) throw answerError(409, 'This question is not active.');
    if (source.persona && !db.json(project.personas, []).some((p) => p.name === source.persona)) {
      throw answerError(409, 'This answer’s persona no longer exists. Restore it or start a new run.');
    }
    const settings = db.json(run.settings, {});
    const est = await estimate(project.id, { webSearch: !!run.web_search }, { questions: [question], models: [model], personas: [source.persona || ''], samples: 1 });
    const priceFloor = (Number(settings.maxTokens) || Number(process.env.MAX_TOKENS || 2000)) * model.completion_price + 500 * model.prompt_price
      + (run.web_search && model.web_mode === 'tool' ? 0.02 : 0);
    est.cost = Math.max(est.cost, priceFloor);
    const { spent } = await db.prepare('SELECT COALESCE(SUM(COALESCE(cost,0)+COALESCE(judge_cost,0)),0) spent FROM responses WHERE run_id=?').get(run.id);
    const problems = await checkBudget(project, est);
    if (project.budget_run > 0 && Math.max(run.cost || 0, spent) + est.cost > project.budget_run) {
      problems.push('this answer and the original run spend would exceed the per-run cap');
    }
    if (problems.length) throw answerError(400, `Budget: ${problems.join('; ')}.`, { budget: true });
    const { lastInsertRowid: answerId } = await db.prepare('INSERT INTO responses (run_id, project_id, question_id, model_id, sample_idx, persona) VALUES (?,?,?,?,0,?)')
      .run(run.id, project.id, question.id, model.id, source.persona || '');
    settings.addedAnswers = { ...settings.addedAnswers, [answerId]: {
      id: model.id, name: model.name, prompt_price: model.prompt_price, completion_price: model.completion_price, web_mode: model.web_mode,
    } };
    settings.modelAddition = true;
    delete settings.cancelRequested;
    await db.prepare("UPDATE runs SET total=total+1, status='running', finished_at=NULL, active_at=now(), settings=? WHERE id=?")
      .run(JSON.stringify(settings), run.id);
    return { responseId: answerId, existing: false };
  });
  if (result.existing) return { ...result, done: Promise.resolve() };
  const { done } = await launch(source.run_id, [result.responseId]);
  return { ...result, done };
}

/** Ask these answers of a run again (failed answers, or one you pick). They go back to pending and the run reopens. */
async function retryResponses(runId, responseIds, expectedOrganizationId = undefined) {
  await free.assertKey();
  await free.assertAdmittedRun(runId);
  const { run, ids } = await db.tx(async () => {
    const run = await db.prepare('SELECT * FROM runs WHERE id=? FOR UPDATE').get(runId);
    if (!run) throw Object.assign(new Error('Run not found'), { status: 404 });
    await lockedRunProject(run.project_id, expectedOrganizationId);
    const rows = await db.prepare(`
      UPDATE responses SET status='pending', error=NULL
      WHERE run_id=? AND id=ANY(?::text[]) AND status='error' RETURNING id
    `).all(runId, responseIds.map(String));
    if (!rows.length) throw Object.assign(new Error('Nothing to retry: only failed answers can be retried'), { status: 400 });
    const ids = rows.map((r) => r.id);
    const settings = db.json(run.settings, {});
    if (run.status !== 'running') delete settings.cancelRequested;
    await db.prepare(`UPDATE runs SET status='running', completed=completed-?, failed=failed-?, finished_at=NULL, active_at=now(), settings=? WHERE id=?`).run(ids.length, ids.length, JSON.stringify(settings), runId);
    return { run, ids };
  });
  if (run.status !== 'running') cancelled.delete(String(runId));
  const { engine, done } = await launch(runId, ids);
  return { runId, retrying: ids.length, engine, done };
}

// Re-run only the failed cells of a run, in place (#45).
async function retryFailed(runId, expectedOrganizationId = undefined) {
  const run = await db.prepare('SELECT status FROM runs WHERE id=?').get(runId);
  if (!run) throw Object.assign(new Error('Run not found'), { status: 404 });
  if (run.status === 'running') throw Object.assign(new Error('Run is still in progress'), { status: 400 });
  const failed = (await db.prepare(`SELECT id FROM responses WHERE run_id=? AND status='error'`).all(runId)).map((r) => r.id);
  if (!failed.length) throw Object.assign(new Error('Nothing failed in this run'), { status: 400 });
  return retryResponses(runId, failed, expectedOrganizationId);
}

/** Stop a run: answers not yet asked are marked cancelled (also in Workflow steps, which read this from the database). */
async function cancelRun(runId) {
  cancelled.add(String(runId));
  const run = await db.prepare('SELECT settings FROM runs WHERE id=?').get(runId);
  if (run) await db.prepare('UPDATE runs SET settings=? WHERE id=?').run(JSON.stringify({ ...db.json(run.settings, {}), cancelRequested: true }), runId);
}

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

module.exports = { modelRows, additionalModelOptions, askAdditionalModel, planLanes, modelUsage, startRun, startComparison, estimateComparison, cancelRun, retryFailed, retryResponses, executeResponse, finishRunIfDone, workflowEnabled, reanalyzeProject, estimate, monthSpend, onRunFinished, gapQuestionIds };
