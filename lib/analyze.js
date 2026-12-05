// Deterministic mention detection (fast, free). The AI judge (lib/judge.js) refines it.
const { projectDomains, ownsHost } = require('./projectDomains');

function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// Flexible matching (#41): "PRLane" also matches "PR Lane", "PR-Lane", "pr_lane"; spaces in a term match - _ . or nothing.
function termPattern(term) {
  const t = term.trim();
  // split on spaces/separators and on lower→Upper or ACRONYM→Word boundaries
  const parts = t.split(/[\s\-_]+/).flatMap((p) => p.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/)).filter(Boolean);
  const body = parts.length > 1 && !/[./]/.test(t) ? parts.map(esc).join('[\\s\\-_.]?') : esc(t);
  const pre = /^\w/.test(t) ? '(?<![\\w])' : '';
  const post = /\w$/.test(t) ? '(?![\\w])' : '';
  return pre + body + post;
}
const reCache = new Map();
function termRegex(term, flags = 'i') {
  const k = term + '|' + flags;
  if (!reCache.has(k)) reCache.set(k, new RegExp(termPattern(term), flags));
  return reCache.get(k);
}

function firstIndex(text, terms) {
  let best = -1;
  for (const term of terms || []) {
    if (!term || !term.trim()) continue;
    const m = termRegex(term).exec(text);
    if (m && (best === -1 || m.index < best)) best = m.index;
  }
  return best;
}

function parseJSON(s, fallback) { try { return s == null || s === '' ? fallback : JSON.parse(s); } catch { return fallback; } }

// Blank out excluded phrases so they can't match (keeps offsets stable).
function maskExcluded(text, excludes) {
  let out = text;
  for (const ex of excludes || []) {
    if (!ex || !ex.trim()) continue;
    out = out.replace(new RegExp(esc(ex.trim()), 'gi'), (m) => ' '.repeat(m.length));
  }
  return out;
}

function analyze(text, project, citations = []) {
  const brandTerms = parseJSON(project.brand_terms, []);
  const competitors = parseJSON(project.competitor_terms, []);
  const content = maskExcluded(text || '', parseJSON(project.exclude_terms, []));

  const brandIdx = firstIndex(content, brandTerms);
  const hits = [];
  if (brandIdx >= 0) hits.push({ name: '__brand__', idx: brandIdx });
  const mentionedCompetitors = [];
  for (const c of competitors) {
    const idx = firstIndex(content, c.terms?.length ? c.terms : [c.name]);
    if (idx >= 0) { hits.push({ name: c.name, idx }); mentionedCompetitors.push(c.name); }
  }
  hits.sort((a, b) => a.idx - b.idx);
  const pos = hits.findIndex((h) => h.name === '__brand__');

  const citedText = citations.map((c) => `${c.url} ${c.title}`).join(' ');
  const domains = projectDomains(project);
  const brandCited = citations.length
    ? firstIndex(citedText, brandTerms) >= 0 || citations.some((c) => ownsHost(hostOf(c.url), domains))
    : false;

  return {
    brand_mentioned: brandIdx >= 0 ? 1 : 0,
    brand_position: pos >= 0 ? pos + 1 : null,
    competitors: mentionedCompetitors,
    brand_cited: brandCited ? 1 : 0,
  };
}

// URLs written inside the answer text (#20)
function extractUrls(text) {
  const urls = new Set();
  for (const m of (text || '').matchAll(/\bhttps?:\/\/[^\s<>()\[\]"'`]+/gi)) urls.add(m[0].replace(/[.,;:!?*_]+$/, ''));
  for (const m of (text || '').matchAll(/\]\((https?:\/\/[^)\s]+)\)/gi)) urls.add(m[1]);
  return [...urls].slice(0, 25);
}

function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } }

module.exports = { analyze, parseJSON, extractUrls, hostOf, termPattern };
