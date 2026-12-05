// A project's own websites: the primary target_domain plus any extra_domains.
// Used wherever a citation counts as "your page".
const MAX_EXTRA_DOMAINS = 20;

/** Bare lowercase hostname: no scheme, path, port or leading www. Empty if it isn't one. */
function normalizeDomain(value) {
  const host = String(value ?? '').trim().toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/^www\./, '').replace(/\.$/, '');
  return /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(host) ? host : '';
}

/** Clean a list of extra domains (array, or comma/whitespace-separated text), dropping the primary and duplicates. */
function cleanDomains(list, primary = '') {
  const items = Array.isArray(list) ? list : String(list ?? '').split(/[\s,]+/);
  const skip = new Set([normalizeDomain(primary)].filter(Boolean));
  const out = [];
  for (const item of items) {
    const d = normalizeDomain(item);
    if (d && !skip.has(d)) { skip.add(d); out.push(d); }
  }
  return out.slice(0, MAX_EXTRA_DOMAINS);
}

function parseList(value) {
  if (Array.isArray(value)) return value;
  try { const v = JSON.parse(value || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** Every domain of a project row (raw DB row or API shape), primary first. */
function projectDomains(project) {
  const primary = normalizeDomain(project?.target_domain);
  return [primary, ...cleanDomains(parseList(project?.extra_domains), primary)].filter(Boolean);
}

/** Whether a hostname is one of the domains or a subdomain of one (docs.example.com counts; notexample.com doesn't). */
function ownsHost(host, domains) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  return !!h && domains.some((d) => h === d || h.endsWith('.' + d));
}

module.exports = { MAX_EXTRA_DOMAINS, normalizeDomain, cleanDomains, projectDomains, ownsHost };
