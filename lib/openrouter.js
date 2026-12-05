// OpenRouter client: model catalog, "latest" aliases, chat completions, generic AI completions.
const db = require('./db');
const free = require('./freeQuota');
const { saveProviderAttempt } = require('./aiProviderAttempts');
const tavily = require('./tavily');

const BASE = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
const TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS || 180000);

// Hosted deployments must not use the platform's shared environment key
// until provider calls have an active subscription and a durable credit reservation.
const isHostedSharedKey = (key) => Boolean(key && key === process.env.OPENROUTER_API_KEY
  && (process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_TARGET_ENV));
const usableKey = (key) => Boolean(key && !isHostedSharedKey(key));

// Resolution order: project's own key → global key saved in the app → local .env.
async function getKey(projectId) {
  if (free.configuredOrg()) {
    const key = await free.byokKey();
    return usableKey(key) ? { key, source: 'organization' } : { key: null, source: null };
  }
  if (projectId) {
    const pk = (await db.prepare('SELECT openrouter_api_key FROM projects WHERE id=?').get(projectId))?.openrouter_api_key;
    if (usableKey(pk)) return { key: pk, source: 'project' };
  }
  const saved = await db.getSetting('openrouter_api_key');
  if (usableKey(saved)) return { key: saved, source: 'app' };
  if (usableKey(process.env.OPENROUTER_API_KEY)) return { key: process.env.OPENROUTER_API_KEY, source: 'env' };
  return { key: null, source: null };
}

async function headers(explicitKey) {
  const key = explicitKey || (await getKey()).key;
  if (isHostedSharedKey(key) || (!key && isHostedSharedKey(process.env.OPENROUTER_API_KEY))) {
    throw Object.assign(new Error('The shared OpenRouter key is disabled until subscription credit enforcement is ready.'), { status: 503 });
  }
  if (!key) throw Object.assign(new Error(free.configuredOrg()
    ? 'Add your organization’s OpenRouter key in Settings.'
    : 'No OpenRouter API key — add one under Settings'), { status: 400 });
  return {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    'HTTP-Referer': process.env.APP_URL || 'http://localhost',
    'X-OpenRouter-Title': process.env.APP_TITLE || 'MentionMoth',
    'X-Title': process.env.APP_TITLE || 'MentionMoth',
  };
}

async function req(path, opts = {}) {
  const ctrl = new AbortController();
  const timeout = opts.timeout || TIMEOUT_MS;
  const t = setTimeout(() => ctrl.abort(), timeout);
  const { key: _k, attempt, ...fetchOpts } = opts;
  let audit = null;
  try {
    const requestHeaders = { ...(await headers(opts.key)), ...(opts.headers || {}) };
    if (attempt) audit = { ...attempt, started: new Date(), status: null, result: null, ok: false };
    const res = await fetch(BASE + path, { ...fetchOpts, headers: requestHeaders, signal: ctrl.signal });
    if (audit) audit.status = res.status;
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = null; }
    if (audit) { audit.result = json; audit.ok = res.ok && !!json && !json.error; }
    if (!res.ok) {
      const msg = json?.error?.message || json?.message || text.slice(0, 300) || res.statusText;
      // A provider error can echo credentials or input. Never pass raw provider errors through on BYOK.
      const unsupportedTool = res.status === 404 && /tool use|tools/i.test(msg);
      const details = free.configuredOrg() ? (unsupportedTool ? ': model does not support tools' : ' request failed') : `: ${msg}`;
      throw Object.assign(new Error(`OpenRouter ${res.status}${details}`), { status: res.status });
    }
    return json;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`Timed out after ${Math.round(timeout / 1000)}s`);
    throw e;
  } finally {
    clearTimeout(t);
    if (audit) await saveProviderAttempt(audit);
  }
}

// ---- Model catalog -------------------------------------------------------

let catalogCache = { at: 0, models: [] };

async function getCatalog(force = false, key) {
  if (!force && catalogCache.models.length && Date.now() - catalogCache.at < 60 * 60 * 1000) return catalogCache.models;
  const json = await req('/models', { method: 'GET', timeout: 30000, key });
  const models = (json?.data || [])
    .filter((m) => {
      const out = m.architecture?.output_modalities;
      const inp = m.architecture?.input_modalities;
      return (!out || out.includes('text')) && (!inp || inp.includes('text'))
        && !/embed|rerank|moderation|transcri|tts|whisper|decision|classif/i.test(m.id + ' ' + (m.name || ''));
    })
    .map((m) => ({
      id: m.id,
      name: m.name || m.id,
      provider: m.id.replace(/^~/, '').split('/')[0],
      alias: m.id.startsWith('~'),
      created: m.created || 0,
      context_length: m.context_length || m.top_provider?.context_length || null,
      prompt_price: Number(m.pricing?.prompt || 0),
      completion_price: Number(m.pricing?.completion || 0),
      supports_tools: Array.isArray(m.supported_parameters) ? m.supported_parameters.includes('tools') : null,
      description: (m.description || '').slice(0, 280),
    }));
  catalogCache = { at: Date.now(), models };
  await recordSeen(models);
  return models;
}

// New-release tracking (#36). First catalog load just records everything as seen.
async function recordSeen(models) {
  const first = !(await db.prepare('SELECT 1 FROM catalog_seen LIMIT 1').get());
  await db.query('INSERT INTO catalog_seen (id, acknowledged) SELECT unnest(?::text[]), ? ON CONFLICT (id) DO NOTHING', [models.map((m) => m.id), first ? 1 : 0]);
}
async function newModels(models) {
  const unseen = new Set((await db.prepare('SELECT id FROM catalog_seen WHERE acknowledged=0').all()).map((r) => r.id));
  const popular = new Set(pickPopular(models).map((m) => m.id));
  return models.filter((m) => unseen.has(m.id)).map((m) => ({ ...m, flagship: popular.has(m.id) }))
    .sort((a, b) => b.flagship - a.flagship || b.created - a.created);
}
async function acknowledgeNew() { await db.prepare('UPDATE catalog_seen SET acknowledged=1').run(); }

function clearCatalogCache() { catalogCache = { at: 0, models: [] }; }

// Providers whose assistants people actually ask. Order = display order.
const POPULAR_PROVIDERS = ['openai', 'anthropic', 'google', 'x-ai', 'perplexity', 'meta', 'meta-llama',
  'deepseek', 'mistralai', 'qwen', 'moonshotai', 'z-ai'];
const SKIP_TOKENS = new Set(['free', 'beta', 'extended', 'thinking', 'batch', 'embed', 'embedding', 'vision', 'audio', 'realtime',
  'image', 'codex', 'coder', 'code', 'guard', 'distill', 'online', 'latest', 'research', 'tts', 'transcribe', 'safeguard', 'exacto',
  'pixtral', 'devstral', 'legal', 'medical', 'finance', 'omni', 'banana', 'exp', 'agent', 'multi']);
const LIGHT_TOKENS = new Set(['mini', 'nano', 'lite', 'flash', 'flashx', 'haiku', 'small', 'tiny', 'air', 'micro', 'fast', 'instant', 'scout', 'ember', 'glimmer']);
const tokens = (id) => id.toLowerCase().replace(/^~/, '').split(/[-/:._\s]+/).filter(Boolean);

function pickForProvider(models, p) {
  const cands = models.filter((m) => !m.alias && m.provider === p && m.prompt_price > 0 && !tokens(m.id).some((t) => SKIP_TOKENS.has(t)));
  const flagship = cands.filter((m) => !tokens(m.id).some((t) => LIGHT_TOKENS.has(t) || (/^\d+b$/.test(t) && parseInt(t, 10) < 30)));
  const pool = (flagship.length ? flagship : cands).sort((a, b) => b.created - a.created);
  return pool.find((m) => !/-\d{4}$/.test(m.id)) || pool[0] || null;
}

// Newest flagship-tier model per popular provider. Heuristic — editable in the UI.
function pickPopular(models) {
  const picks = [];
  for (const p of POPULAR_PROVIDERS) {
    if (p === 'meta-llama' && picks.some((x) => x.provider === 'meta')) continue;
    const m = pickForProvider(models, p);
    if (m) picks.push(m);
  }
  return picks;
}

// "Always latest" set (#38): OpenRouter's ~…-latest aliases where they exist,
// otherwise an auto:<provider> entry the runner resolves at the start of each run.
const PREFERRED_ALIASES = [
  ['openai', ['~openai/gpt-astra-latest', '~openai/gpt-sol-latest']],
  ['anthropic', ['~anthropic/claude-sonnet-latest', '~anthropic/claude-opus-latest']],
  ['google', ['~google/gemini-pro-latest']],
  ['x-ai', ['~x-ai/grok-latest']],
  ['perplexity', []],
  ['meta', []],
  ['deepseek', ['~deepseek/deepseek-pro-latest']],
  ['mistralai', []],
];
function latestSet(models) {
  const ids = new Set(models.map((m) => m.id));
  const out = [];
  for (const [p, aliases] of PREFERRED_ALIASES) {
    const a = aliases.find((id) => ids.has(id));
    if (a) { const m = models.find((x) => x.id === a); out.push({ ...m }); continue; }
    const pick = pickForProvider(models, p);
    if (pick) out.push({ id: `auto:${p}`, name: `${providerLabel(p)} (newest flagship, auto)`, provider: p, auto: true,
      prompt_price: pick.prompt_price, completion_price: pick.completion_price, resolves_to: pick.id });
  }
  return out;
}
function providerLabel(p) {
  return ({ openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google', 'x-ai': 'xAI', perplexity: 'Perplexity', meta: 'Meta',
    'meta-llama': 'Meta Llama', deepseek: 'DeepSeek', mistralai: 'Mistral', qwen: 'Qwen', moonshotai: 'Moonshot', 'z-ai': 'Z.ai' })[p] || p;
}

// Resolve an auto:<provider> entry to a concrete model id.
async function resolveModelId(id) {
  if (!id.startsWith('auto:')) return id;
  const models = await getCatalog();
  const m = pickForProvider(models, id.slice(5));
  if (!m) throw new Error(`No model found for ${id}`);
  return m.id;
}

// ---- Chat ------------------------------------------------------------------

function extractText(json) {
  const msg = json?.choices?.[0]?.message;
  if (msg) {
    if (typeof msg.content === 'string') return msg.content;
    if (Array.isArray(msg.content)) return msg.content.map((p) => p.text || '').join('');
  }
  if (typeof json?.output_text === 'string') return json.output_text;
  if (Array.isArray(json?.output)) return json.output.filter((o) => o.type === 'message').flatMap((o) => o.content || []).map((c) => c.text || '').join('');
  return '';
}

function extractCitations(json) {
  const out = [];
  const push = (url, title) => { if (url && !out.find((c) => c.url === url)) out.push({ url, title: title || '' }); };
  const msg = json?.choices?.[0]?.message;
  for (const a of msg?.annotations || []) { const c = a.url_citation || a; push(c.url, c.title); }
  for (const u of json?.citations || []) push(typeof u === 'string' ? u : u.url, u.title);
  for (const r of json?.search_results || []) push(r.url, r.title);
  if (Array.isArray(json?.output)) for (const o of json.output) for (const c of o.content || []) for (const a of c.annotations || []) push(a.url, a.title);
  return out;
}

// Tavily search rounds per answer before the model must answer.
const TAVILY_MAX_ROUNDS = 3;

const isToolUnsupported = (e) => e.status === 404 && /tool use|tools/i.test(e.message);

function requestCompletion(body, { key, projectId, feature, webSearchRequested = false, timeout }) {
  return req('/chat/completions', {
    method: 'POST', body: JSON.stringify(body), key, timeout,
    attempt: { projectId, feature, requestedModel: body.model, webSearchRequested },
  });
}

/**
 * Ask one question. webMode: 'tool' (send a web search tool), 'native' (model searches itself; send nothing).
 * With webMode 'tool', the engine is OpenRouter's server tool, or Tavily when Settings → Web search picks it
 * and TAVILY_API_KEY is set (lib/tavily.js): the model gets a web_search function and the app runs the searches.
 * Returns { content, citations, tokens, cost, latency_ms, resolved_model, generation_id, web_mode_used, searches }.
 */
async function chat({ model, question, systemPrompt, webSearch, webMode = 'tool', maxTokens, temperature, projectId, strictWeb = false, searchEngine }) {
  const key = (await getKey(projectId)).key;
  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: question });
  const body = { model, messages, max_tokens: maxTokens || Number(process.env.MAX_TOKENS || 2000) };
  if (temperature != null && temperature !== '') body.temperature = Number(temperature);
  let modeUsed = webSearch ? webMode : null;
  const engine = webSearch && webMode === 'tool' ? (searchEngine || await tavily.webSearchEngine()) : null;
  if (engine === 'tavily') { body.tools = [tavily.TOOL]; modeUsed = 'tavily'; }
  else if (engine) body.tools = [{ type: 'openrouter:web_search', parameters: { max_results: 5 } }];

  const started = Date.now();
  const calls = [];
  const searches = [];
  const ask = async () => {
    const json = await requestCompletion(body, { key, projectId, feature: 'Answer', webSearchRequested: modeUsed !== null });
    calls.push(json);
    return json;
  };
  const runSearch = async (query) => { const r = await tavily.search(query); searches.push(r); return r; };
  let json;
  try {
    json = await ask();
  } catch (e) {
    if (webSearch && body.tools && isToolUnsupported(e)) {
      if (strictWeb) throw Object.assign(new Error('This model did not accept the web search tool for the comparison.'), { status: 400 });
      // Model can't take tools (e.g. Perplexity searches natively) — ask without the tool.
      delete body.tools; modeUsed = 'native';
      json = await ask();
    } else if (webSearch && body.tools && e.status === 400 && engine === 'tavily') {
      // Model rejected the function tool: search once for the question and give it the results up front.
      delete body.tools; modeUsed = 'tavily_context';
      messages.splice(messages.length - 1, 0, { role: 'system', content: tavily.contextBlock(await runSearch(question)) });
      json = await ask();
    } else if (webSearch && body.tools && e.status === 400) {
      delete body.tools; body.plugins = [{ id: 'web', max_results: 5 }]; modeUsed = 'plugin';
      json = await ask();
    } else throw e;
  }
  // Tavily: run the searches the model asks for and send the results back, for a bounded number of rounds.
  for (let round = 0; modeUsed === 'tavily' && round < TAVILY_MAX_ROUNDS; round++) {
    const msg = json?.choices?.[0]?.message;
    const toolCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];
    if (!toolCalls.length || json?.error) break;
    messages.push({ role: 'assistant', content: msg.content ?? null, tool_calls: toolCalls });
    for (const call of toolCalls) {
      let content;
      if (call?.function?.name !== 'web_search') content = JSON.stringify({ error: `Unknown tool ${call?.function?.name}` });
      else {
        let args = {};
        try { args = JSON.parse(call.function.arguments || '{}'); } catch {}
        content = tavily.toolResult(await runSearch(args.query || question));
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content });
    }
    // Last round: the model must answer with what it has.
    if (round === TAVILY_MAX_ROUNDS - 1) body.tool_choice = 'none';
    json = await ask();
  }
  if (json?.error) throw new Error(free.configuredOrg() ? 'OpenRouter request failed.' : (json.error.message || 'Unknown provider error'));
  const sum = (pick) => calls.reduce((acc, j) => { const v = pick(j?.usage || {}); return typeof v === 'number' ? (acc ?? 0) + v : acc; }, null);
  const providerCost = calls.every((j) => typeof j?.usage?.cost === 'number') ? sum((u) => u.cost) : null;
  const citations = [];
  for (const c of [...searches.flatMap((s) => s.results), ...extractCitations(json)]) {
    if (!citations.some((x) => x.url === c.url)) citations.push({ url: c.url, title: c.title || '' });
  }
  return {
    content: extractText(json),
    citations,
    prompt_tokens: sum((u) => u.prompt_tokens ?? u.input_tokens),
    completion_tokens: sum((u) => u.completion_tokens ?? u.output_tokens),
    cost: providerCost == null ? null : providerCost + searches.length * tavily.searchCost(),
    latency_ms: Date.now() - started,
    resolved_model: json?.model || model,
    generation_id: json?.id || null,
    web_mode_used: modeUsed,
    searches: searches.length,
  };
}

// Generic completion for the app's own AI features (judge, briefs, chat…).
async function aiModel(kind) {
  if (kind === 'judge') return (await db.getSetting('judge_model')) || '~anthropic/claude-haiku-latest';
  return (await db.getSetting('assistant_model')) || '~anthropic/claude-sonnet-latest';
}
async function complete({ messages, kind = 'assistant', model, json = false, maxTokens = 2500, temperature = 0.2, projectId, maxRetries = 2, fallbackJson = true, timeout = 240000 }) {
  const key = (await getKey(projectId)).key;
  const body = { model: model || (await aiModel(kind)), messages, max_tokens: maxTokens, temperature };
  if (json) body.response_format = { type: 'json_object' };
  const call = async () => {
    for (let i = 0; ; i++) {
      try { return await requestCompletion(body, { key, projectId, feature: kind === 'judge' ? 'Answer scoring' : 'AI feature', timeout }); } catch (e) {
        const retryable = !e.status || e.status === 429 || e.status >= 500;
        if (!retryable || i >= maxRetries) throw e;
        await new Promise((r) => setTimeout(r, 1500 * (i + 1) ** 2));
      }
    }
  };
  let res;
  try {
    res = await call();
  } catch (e) {
    if (json && fallbackJson && e.status === 400) { delete body.response_format; res = await call(); }
    else throw e;
  }
  const text = extractText(res);
  const cost = typeof res?.usage?.cost === 'number' ? res.usage.cost : 0;
  const tokens = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
  return { text, cost, model: res?.model || body.model, inputTokens: tokens(res?.usage?.prompt_tokens), outputTokens: tokens(res?.usage?.completion_tokens),
    json: json ? parseJSONLoose(text) : undefined };
}

function parseJSONLoose(text) {
  if (!text) return null;
  const t = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t); } catch {}
  const s = t.indexOf('{'), e = t.lastIndexOf('}');
  if (s >= 0 && e > s) { try { return JSON.parse(t.slice(s, e + 1)); } catch {} }
  const s2 = t.indexOf('['), e2 = t.lastIndexOf(']');
  if (s2 >= 0 && e2 > s2) { try { return JSON.parse(t.slice(s2, e2 + 1)); } catch {} }
  return null;
}

async function keyInfo(explicitKey) {
  try {
    const j = await req('/key', { method: 'GET', timeout: 15000, key: explicitKey });
    const data = j?.data || j;
    if (!free.configuredOrg()) return data;
    if (!data) return { error: 'OpenRouter did not confirm this key.' };
    return Object.fromEntries(['usage', 'limit', 'limit_remaining'].map((field) => [field, typeof data[field] === 'number' ? data[field] : null]));
  } catch (e) { return { error: e.message }; }
}

module.exports = {
  getCatalog, pickPopular, latestSet, resolveModelId, chat, complete, keyInfo, getKey, clearCatalogCache,
  newModels, acknowledgeNew, providerLabel, aiModel, parseJSONLoose, POPULAR_PROVIDERS,
};
