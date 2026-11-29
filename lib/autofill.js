// New-project auto-fill: read the homepage of a domain and have the assistant model draft
// name, description, brand terms, competitors and product facts. Pure helpers are exported for tests.
const or = require('./openrouter');

const MAX_HTML = 600_000;
const MAX_TEXT = 6000;
const bad = (message) => Object.assign(new Error(message), { status: 400 });

/** "https://www.PRLane.com/pricing?x" → "prlane.com". Only public-looking hostnames. */
function normalizeDomain(input) {
  let s = String(input || '').trim().toLowerCase();
  if (!s) throw bad('Enter a domain, e.g. prlane.com');
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^[^@/]*@/, '');
  s = s.split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/\.$/, '').replace(/^www\./, '');
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s)) throw bad(`"${input}" doesn't look like a domain`);
  if (/(^|\.)(localhost|local|internal|lan|home|test|example|invalid)$/.test(s)) throw bad(`${s} isn't a public website`);
  return s;
}

const decode = (s) => s
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const clean = (s) => decode(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function meta(html, name) {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, 'i');
  const tag = re.exec(html)?.[0];
  return tag ? clean(/content=["']([^"']*)["']/i.exec(tag)?.[1]) : '';
}

/** Pull the parts of a homepage that say what the product is. */
function extractSite(html) {
  const h = String(html || '').slice(0, MAX_HTML);
  const body = h.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const headings = [...body.matchAll(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => clean(m[2])).filter(Boolean).slice(0, 25);
  const text = clean(body.replace(/<(br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, '\n')).slice(0, MAX_TEXT);
  return {
    title: clean(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(h)?.[1]),
    description: meta(h, 'description') || meta(h, 'og:description'),
    site_name: meta(h, 'og:site_name'),
    headings,
    text,
  };
}

async function fetchSite(domain, { fetchImpl = fetch, timeout = 12000 } = {}) {
  // SITE_FETCH_BASE lets tests point this at a local fake site.
  const urls = process.env.SITE_FETCH_BASE ? [`${process.env.SITE_FETCH_BASE.replace(/\/$/, '')}/${domain}`] : [`https://${domain}/`, `https://www.${domain}/`];
  let lastErr;
  for (const url of urls) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetchImpl(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (AI Question Tracker project setup)', accept: 'text/html' } });
      if (!res.ok) { lastErr = new Error(`${url} returned ${res.status}`); continue; }
      return { url: res.url || url, ...extractSite(await res.text()) };
    } catch (e) { lastErr = e; } finally { clearTimeout(t); }
  }
  return { url: null, error: lastErr?.name === 'AbortError' ? 'timed out' : lastErr?.message || 'unreachable' };
}

function buildMessages(domain, site) {
  const page = site?.url
    ? [`Fetched: ${site.url}`, site.title && `Title: ${site.title}`, site.site_name && `Site name: ${site.site_name}`,
      site.description && `Meta description: ${site.description}`, site.headings?.length && `Headings:\n- ${site.headings.join('\n- ')}`,
      site.text && `Page text:\n${site.text}`].filter(Boolean).join('\n')
    : `(The homepage could not be fetched${site?.error ? `: ${site.error}` : ''}. Use what you know about ${domain}; leave fields empty rather than guessing.)`;
  return [
    { role: 'system', content: 'You set up brand-visibility tracking projects. You identify a product from its website and name its real, direct competitors. Never invent facts; prefer empty fields to guesses.' },
    { role: 'user', content: `Domain: ${domain}

<<<WEBSITE
${page}
WEBSITE>>>

Return JSON only:
{"name": "product/brand name as written by the company",
 "description": "one plain sentence: what it is and who it's for (max 30 words)",
 "brand_terms": ["name", "domain", "other spellings people use for this brand"],
 "competitors": [{"name": "Competitor", "aliases": ["competitor.com", "other spelling"]}],
 "facts": ["short, checkable product facts stated on the site (pricing, integrations, key features)"]}
Rules: 3–8 competitors that buyers actually compare against this product (not generic platforms unless they are a true alternative). Max 8 facts. Don't include the brand itself as a competitor.` },
  ];
}

const uniq = (arr) => { const seen = new Set(); return arr.filter((x) => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); };
const str = (x, n = 200) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** Coerce whatever the model returned into the form's shape. */
function normalizeSuggestion(raw, domain) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const name = str(r.name, 80) || domain.split('.')[0].replace(/^./, (c) => c.toUpperCase());
  const brand = uniq([name, domain, ...(Array.isArray(r.brand_terms) ? r.brand_terms.map((t) => str(t, 60)) : [])].filter(Boolean)).slice(0, 8);
  const brandSet = new Set(brand.map((b) => b.toLowerCase()));
  const competitors = [];
  for (const c of Array.isArray(r.competitors) ? r.competitors : []) {
    const cname = str(typeof c === 'string' ? c : c?.name, 60);
    if (!cname || brandSet.has(cname.toLowerCase()) || competitors.some((x) => x.name.toLowerCase() === cname.toLowerCase())) continue;
    const aliases = uniq((Array.isArray(c?.aliases) ? c.aliases : Array.isArray(c?.terms) ? c.terms : []).map((a) => str(a, 60)).filter((a) => a && a.toLowerCase() !== cname.toLowerCase())).slice(0, 4);
    competitors.push({ name: cname, terms: aliases });
    if (competitors.length >= 10) break;
  }
  const facts = (Array.isArray(r.facts) ? r.facts : []).map((f) => str(f, 240)).filter(Boolean).slice(0, 10);
  return { name, description: str(r.description, 300), target_domain: domain, brand_terms: brand, competitors, facts };
}

/** Competitors in the form's textarea format: "Name: alias, alias" per line. */
const competitorsToText = (cs) => cs.map((c) => (c.terms?.length ? `${c.name}: ${c.terms.join(', ')}` : c.name)).join('\n');

async function autofillProject(input, deps = {}) {
  const domain = normalizeDomain(input);
  const site = await (deps.fetchSite || fetchSite)(domain);
  const res = await (deps.complete || or.complete)({ json: true, maxTokens: 1500, temperature: 0.1, messages: buildMessages(domain, site) });
  if (!res?.json) throw Object.assign(new Error("The AI didn't return usable suggestions. Try again."), { status: 502 });
  return { ...normalizeSuggestion(res.json, domain), source: site.url || null, fetch_error: site.url ? null : site.error, cost: res.cost || 0 };
}

module.exports = { normalizeDomain, extractSite, fetchSite, buildMessages, normalizeSuggestion, competitorsToText, autofillProject };
