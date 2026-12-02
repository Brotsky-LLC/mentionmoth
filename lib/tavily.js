// Tavily web search (https://tavily.com), an optional engine for web-search runs.
// Off unless TAVILY_API_KEY is set on the server and Settings → Web search picks it. Without it,
// web search keeps using OpenRouter's built-in web search tool, so self-hosted installs need nothing new.
const db = require('./db');
const free = require('./freeQuota');

const BASE = () => (process.env.TAVILY_BASE_URL || 'https://api.tavily.com').replace(/\/$/, '');
const TIMEOUT_MS = 30000;
const MAX_RESULTS = 5;
const MAX_SNIPPET = 1200;
const ENGINES = ['openrouter', 'tavily'];

const apiKey = () => String(process.env.TAVILY_API_KEY || '').trim() || null;
const available = () => Boolean(apiKey());
// A basic search is one Tavily credit; pay-as-you-go credits are $0.008. Override for other plans.
function searchCost() {
  const raw = String(process.env.TAVILY_COST_PER_SEARCH ?? '').trim();
  const n = Number(raw);
  return raw && Number.isFinite(n) && n >= 0 ? n : 0.008;
}

/** The engine web-search runs use: Tavily only when it is chosen in Settings and a key is configured. */
async function webSearchEngine() {
  return (await db.getSetting('web_search_provider')) === 'tavily' && available() ? 'tavily' : 'openrouter';
}

/** Function tool the model calls to search. The app runs the search and returns the results. */
const TOOL = {
  type: 'function',
  function: {
    name: 'web_search',
    description: 'Search the web for current information. Returns the most relevant pages with their URL, title and an extract.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'What to search for, as you would type it into a search engine.' } },
      required: ['query'],
    },
  },
};

const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Tavily /search → { results: [{ url, title, content }] }. Throws with `status` like the OpenRouter client. */
async function search(query, { maxResults = MAX_RESULTS, fetchImpl = fetch, timeout = TIMEOUT_MS } = {}) {
  const key = apiKey();
  if (!key) throw Object.assign(new Error('Tavily is not configured. Set TAVILY_API_KEY on the server.'), { status: 400 });
  const q = clip(query, 400);
  if (!q) return { query: q, results: [] };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetchImpl(`${BASE()}/search`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, max_results: maxResults, search_depth: 'basic', include_answer: false, include_raw_content: false }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = null; }
    if (!res.ok) {
      const msg = json?.detail?.error || json?.error || json?.message || text.slice(0, 300) || res.statusText;
      // Like OpenRouter errors, never pass provider text through on BYOK deployments.
      throw Object.assign(new Error(`Tavily ${res.status}${free.configuredOrg() ? ' search failed' : `: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`}`), { status: res.status });
    }
    const results = (Array.isArray(json?.results) ? json.results : [])
      .filter((r) => r && typeof r.url === 'string' && /^https?:\/\//i.test(r.url))
      .slice(0, maxResults)
      .map((r) => ({ url: r.url, title: clip(r.title, 300), content: clip(r.content, MAX_SNIPPET) }));
    return { query: q, results };
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`Tavily search timed out after ${Math.round(timeout / 1000)}s`);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

/** Tool message content for one search. */
const toolResult = ({ query, results }) => JSON.stringify({ query, results });

/** System-message block for models that answer from injected results instead of calling the tool. */
function contextBlock({ query, results }) {
  if (!results.length) return `Web search (Tavily) for "${query}" returned no results.`;
  return `Web search results (Tavily) for "${query}". Use them where relevant and cite the URLs you rely on.\n\n${results
    .map((r, i) => `[${i + 1}] ${r.title || r.url}\n${r.url}\n${r.content}`).join('\n\n')}`;
}

module.exports = { ENGINES, TOOL, available, apiKey, searchCost, webSearchEngine, search, toolResult, contextBlock };
