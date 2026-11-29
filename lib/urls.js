// Checks URLs that models wrote into answers (#20) — catches hallucinated links.
const db = require('./db');

const cache = new Map(); // url -> {ok, status, at}
const TTL = 6 * 60 * 60 * 1000;
let active = 0;
const queue = [];

function limit(fn) {
  return new Promise(async (resolve) => {
    const run = async () => { active++; try { resolve(await fn()); } finally { active--; queue.shift()?.(); } };
    active < 4 ? (await run()) : queue.push(run);
  });
}

async function probe(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit;
  const attempt = async (method) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(url, { method, redirect: 'follow', signal: ctrl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) AI-Question-Tracker link check' } });
      return { status: res.status, final: res.url };
    } finally { clearTimeout(t); }
  };
  let out;
  try {
    let r = await attempt('HEAD');
    if ([403, 405, 501].includes(r.status)) r = await attempt('GET');
    out = { ok: r.status < 400 || r.status === 403 || r.status === 429, status: r.status, final: r.final !== url ? r.final : undefined };
  } catch (e) {
    out = { ok: false, status: 0, error: e.name === 'AbortError' ? 'timeout' : (e.cause?.code || e.message).slice(0, 80) };
    if (out.error === 'timeout') out.ok = null; // unknown, not necessarily broken
  }
  out.at = Date.now();
  cache.set(url, out);
  return out;
}

async function checkUrls(responseId, urls) {
  const results = await Promise.all(urls.map((url) => limit(async () => ({ url, ...(await probe(url)) }))));
  await db.prepare('UPDATE responses SET answer_urls=? WHERE id=?').run(JSON.stringify(results.map(({ at, ...r }) => r)), responseId);
  return results;
}

module.exports = { checkUrls };
