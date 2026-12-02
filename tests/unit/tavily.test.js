const { afterEach, beforeEach, expect, test } = require('bun:test');
const { db, makeProject, makeQuestion } = require('./helpers');
const tavily = require('../../lib/tavily');
const openrouter = require('../../lib/openrouter');
const runner = require('../../lib/runner');
const { dispatch } = require('../../lib/api');

const envs = ['TAVILY_API_KEY', 'TAVILY_BASE_URL', 'TAVILY_COST_PER_SEARCH', 'OPENROUTER_API_KEY', 'OPENROUTER_BASE_URL'];
const originalEnv = Object.fromEntries(envs.map((k) => [k, process.env[k]]));
const originalFetch = globalThis.fetch;

beforeEach(async () => {
  for (const k of envs) delete process.env[k];
  process.env.OPENROUTER_API_KEY = 'tavily_fixture_openrouter_key';
  await db.setSetting('web_search_provider', null);
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const k of envs) if (originalEnv[k] === undefined) delete process.env[k]; else process.env[k] = originalEnv[k];
});

const tavilyResults = [
  { title: 'Guard software compared', url: 'https://tavily.example/guards', content: 'TrackTik and Acme compared.', score: 0.9 },
  { title: 'Not a web page', url: 'ftp://tavily.example/file', content: 'skipped' },
  { title: 'Acme pricing', url: 'https://acme.example/pricing', content: 'x'.repeat(5000) },
];

/** Routes fetch to a fake Tavily and a scripted OpenRouter; records what each was sent. */
function fakeProviders(completions) {
  const sent = { tavily: [], openrouter: [] };
  let i = 0;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    if (String(url).endsWith('/search')) {
      sent.tavily.push({ url: String(url), auth: init.headers.Authorization, body });
      return Response.json({ query: body.query, results: tavilyResults });
    }
    sent.openrouter.push(body);
    const next = completions[Math.min(i++, completions.length - 1)];
    return typeof next === 'function' ? next(body) : Response.json(next);
  };
  return sent;
}
const toolCall = (query, id = 'call_1') => ({ id: 'gen-tool', model: 'openai/fixture', usage: { prompt_tokens: 30, completion_tokens: 10, cost: 0.001 },
  choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'web_search', arguments: JSON.stringify({ query }) } }] } }] });
const answer = (content = 'Acme is a good choice.') => ({ id: 'gen-answer', model: 'openai/fixture', usage: { prompt_tokens: 400, completion_tokens: 120, cost: 0.003 },
  choices: [{ message: { role: 'assistant', content, annotations: [{ type: 'url_citation', url_citation: { url: 'https://acme.example/pricing', title: 'Dup' } }] } }] });

test('Tavily is off without a key, and the saved choice only takes effect when a key is configured', async () => {
  expect(tavily.available()).toBe(false);
  expect(await tavily.webSearchEngine()).toBe('openrouter');
  await db.setSetting('web_search_provider', 'tavily');
  expect(await tavily.webSearchEngine()).toBe('openrouter');
  process.env.TAVILY_API_KEY = ' tvly-fixture ';
  expect(tavily.available()).toBe(true);
  expect(await tavily.webSearchEngine()).toBe('tavily');
});

test('search sends a basic query with the key and keeps only http(s) results with clipped extracts', async () => {
  await expect(tavily.search('best guard software')).rejects.toMatchObject({ status: 400 });
  process.env.TAVILY_API_KEY = 'tvly-fixture';
  process.env.TAVILY_BASE_URL = 'http://tavily.local/';
  const sent = fakeProviders([]);
  const r = await tavily.search('  best   guard software ');
  expect(sent.tavily).toEqual([{ url: 'http://tavily.local/search', auth: 'Bearer tvly-fixture',
    body: { query: 'best guard software', max_results: 5, search_depth: 'basic', include_answer: false, include_raw_content: false } }]);
  expect(r.results.map((x) => x.url)).toEqual(['https://tavily.example/guards', 'https://acme.example/pricing']);
  expect(r.results[1].content.length).toBe(1200);
  expect(r.results[0]).not.toHaveProperty('score');
});

test('search errors keep the HTTP status so the runner can decide whether to retry', async () => {
  process.env.TAVILY_API_KEY = 'tvly-fixture';
  globalThis.fetch = async () => Response.json({ detail: { error: 'Unauthorized: missing or invalid API key.' } }, { status: 401 });
  await expect(tavily.search('q')).rejects.toMatchObject({ status: 401, message: 'Tavily 401: Unauthorized: missing or invalid API key.' });
  globalThis.fetch = async () => new Response('busy', { status: 503 });
  await expect(tavily.search('q')).rejects.toMatchObject({ status: 503 });
});

test('a web-search answer with Tavily runs the searches the model asks for and records them as citations', async () => {
  process.env.TAVILY_API_KEY = 'tvly-fixture';
  process.env.TAVILY_COST_PER_SEARCH = '0.01';
  await db.setSetting('web_search_provider', 'tavily');
  const sent = fakeProviders([toolCall('guard scheduling software 2026'), answer()]);
  const r = await openrouter.chat({ model: 'openai/fixture', question: 'Best guard scheduling app?', systemPrompt: 'Be brief.', webSearch: true });

  expect(sent.tavily.map((s) => s.body.query)).toEqual(['guard scheduling software 2026']);
  expect(sent.openrouter).toHaveLength(2);
  expect(sent.openrouter[0].tools).toEqual([tavily.TOOL]);
  expect(sent.openrouter[0]).not.toHaveProperty('plugins');
  const followUp = sent.openrouter[1].messages;
  expect(followUp.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
  expect(followUp[2].tool_calls[0].id).toBe('call_1');
  expect(followUp[3].tool_call_id).toBe('call_1');
  expect(JSON.parse(followUp[3].content).results.map((x) => x.url)).toEqual(['https://tavily.example/guards', 'https://acme.example/pricing']);

  expect(r).toMatchObject({ content: 'Acme is a good choice.', web_mode_used: 'tavily', searches: 1, prompt_tokens: 430, completion_tokens: 130, generation_id: 'gen-answer' });
  expect(r.cost).toBeCloseTo(0.001 + 0.003 + 0.01, 10);
  expect(r.citations).toEqual([
    { url: 'https://tavily.example/guards', title: 'Guard software compared' },
    { url: 'https://acme.example/pricing', title: 'Acme pricing' },
  ]);
});

test('Tavily search rounds are bounded: the last follow-up tells the model to answer', async () => {
  process.env.TAVILY_API_KEY = 'tvly-fixture';
  await db.setSetting('web_search_provider', 'tavily');
  const sent = fakeProviders([(body) => Response.json(body.tool_choice === 'none' ? answer('Done.') : toolCall(`round ${body.messages.length}`))]);
  const r = await openrouter.chat({ model: 'openai/fixture', question: 'Keep searching?', webSearch: true });
  expect(sent.tavily).toHaveLength(3);
  expect(sent.openrouter).toHaveLength(4);
  expect(sent.openrouter.at(-1).tool_choice).toBe('none');
  expect(r).toMatchObject({ content: 'Done.', searches: 3 });
});

test('a model that rejects the function tool gets Tavily results for the question in its prompt', async () => {
  process.env.TAVILY_API_KEY = 'tvly-fixture';
  await db.setSetting('web_search_provider', 'tavily');
  const sent = fakeProviders([() => Response.json({ error: { message: 'tools are not supported with this parameter' } }, { status: 400 }), answer()]);
  const r = await openrouter.chat({ model: 'openai/fixture', question: 'Best guard app?', webSearch: true });
  expect(sent.tavily.map((s) => s.body.query)).toEqual(['Best guard app?']);
  expect(sent.openrouter[1]).not.toHaveProperty('tools');
  expect(sent.openrouter[1].messages.map((m) => m.role)).toEqual(['system', 'user']);
  expect(sent.openrouter[1].messages[0].content).toContain('https://tavily.example/guards');
  expect(r).toMatchObject({ web_mode_used: 'tavily_context', searches: 1 });
});

test('models that cannot take tools still fall back to native search, and runs work without a Tavily key', async () => {
  process.env.TAVILY_API_KEY = 'tvly-fixture';
  await db.setSetting('web_search_provider', 'tavily');
  let sent = fakeProviders([() => Response.json({ error: { message: 'No endpoints found that support tool use' } }, { status: 404 }), answer()]);
  expect(await openrouter.chat({ model: 'perplexity/fixture', question: 'Q?', webSearch: true })).toMatchObject({ web_mode_used: 'native', searches: 0 });
  expect(sent.tavily).toHaveLength(0);

  delete process.env.TAVILY_API_KEY;
  sent = fakeProviders([answer()]);
  const r = await openrouter.chat({ model: 'openai/fixture', question: 'Q?', webSearch: true });
  expect(sent.openrouter[0].tools).toEqual([{ type: 'openrouter:web_search', parameters: { max_results: 5 } }]);
  expect(r).toMatchObject({ web_mode_used: 'tool', searches: 0, cost: 0.003 });

  sent = fakeProviders([answer()]);
  await openrouter.chat({ model: 'openai/fixture', question: 'Q?', webSearch: false });
  expect(sent.openrouter[0]).not.toHaveProperty('tools');
});

test('Settings saves the web search engine and refuses Tavily until the server has a key', async () => {
  const call = (method, body) => dispatch(new Request('http://localhost/api/settings', {
    method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }), {});
  expect(await (await call('GET')).json()).toMatchObject({ web_search_provider: 'openrouter', web_search_engine: 'openrouter', tavily_available: false });
  expect((await call('PUT', { web_search_provider: 'tavily' })).status).toBe(400);
  expect((await call('PUT', { web_search_provider: 'bing' })).status).toBe(400);

  process.env.TAVILY_API_KEY = 'tvly-fixture';
  expect((await call('PUT', { web_search_provider: 'tavily' })).status).toBe(200);
  expect(await (await call('GET')).json()).toMatchObject({ web_search_provider: 'tavily', web_search_engine: 'tavily', tavily_available: true });

  // Removing the key later falls back to OpenRouter without losing the saved choice.
  delete process.env.TAVILY_API_KEY;
  expect(await (await call('GET')).json()).toMatchObject({ web_search_provider: 'tavily', web_search_engine: 'openrouter', tavily_available: false });
});

test('web-search estimates assume one Tavily search per answer when Tavily is the engine', async () => {
  const model = 'test/tavily-estimate';
  await db.prepare(`INSERT INTO tracked_models(id,name,enabled,web_mode,prompt_price,completion_price)
    VALUES (?, 'Tavily estimate model', 1, 'tool', 0.000001, 0.000002) ON CONFLICT (id) DO UPDATE SET enabled=1`).run(model);
  const pid = await makeProject();
  await makeQuestion(pid, 'Estimate me?');
  expect((await runner.estimate(pid, { modelIds: [model], webSearch: true })).search_assumption).toMatchObject({ engine: 'exa', per_answer: 0.007 });
  process.env.TAVILY_API_KEY = 'tvly-fixture';
  await db.setSetting('web_search_provider', 'tavily');
  const on = await runner.estimate(pid, { modelIds: [model], webSearch: true });
  expect(on.search_assumption).toEqual({ calls: 1, per_answer: 0.008, unknown_calls: 0, engine: 'tavily' });
  expect((await runner.estimate(pid, { modelIds: [model], webSearch: false })).search_assumption).toMatchObject({ calls: 0, engine: null });
});
