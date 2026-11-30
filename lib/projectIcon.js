// Discover declared, same-site icons without a third-party icon service. The competitor path may rasterize safe SVGs.
const dns = require('node:dns/promises');
const https = require('node:https');
const http = require('node:http');
const { isIPv4 } = require('node:net');
const { normalizeDomain } = require('./autofill');

const HTML_LIMIT = 256 * 1024;
const ICON_LIMIT = 128 * 1024;

function publicIPv4(address) {
  if (!isIPv4(address)) return false;
  const [a, b, c] = address.split('.').map(Number);
  return a > 0 && a < 224 && a !== 10 && a !== 127
    && !(a === 100 && b >= 64 && b <= 127)
    && !(a === 169 && b === 254)
    && !(a === 172 && b >= 16 && b <= 31)
    && !(a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99)))
    && !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    && !(a === 203 && b === 0 && c === 113);
}

function iconCandidates(html, page, allow, canSvg = false) {
  const source = html.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .split(/<\/head\s*>/i)[0];
  const found = [];
  for (const [attrs] of source.matchAll(/<link\s+(?:[^"'<>]|"[^"]*"|'[^']*')+>/gi)) {
    const a = new Map();
    for (const [, key, double, single, bare] of attrs.matchAll(/([^\s=<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g)) {
      const name = key.toLowerCase();
      if (!a.has(name)) a.set(name, double ?? single ?? bare);
    }
    const rel = (a.get('rel') || '').toLowerCase().split(/\s+/);
    if (!rel.some((r) => ['icon', 'apple-touch-icon', 'apple-touch-icon-precomposed'].includes(r))) continue;
    try {
      const href = a.get('href')?.replace(/&amp;|&#38;|&#x26;/gi, '&');
      if (!href || (!canSvg && a.get('type')?.toLowerCase() === 'image/svg+xml')) continue;
      const url = new URL(href, page);
      url.hash = '';
      if (!allow(url) || /\.svgz$/i.test(url.pathname) || (!canSvg && /\.svg$/i.test(url.pathname))) continue;
      const sizes = (a.get('sizes') || '').split(/\s+/).map((s) => /^(\d{1,4})x\1$/i.exec(s)?.[1]).filter(Boolean).map(Number);
      const distance = Math.min(100, ...sizes.map((n) => Math.abs(48 - n) + (n < 32 ? 30 : 0)));
      found.push({ url, distance });
    } catch { /* malformed href */ }
  }
  return [...new Set(found.sort((a, b) => a.distance - b.distance).map(({ url }) => url.href))].slice(0, 3).map((href) => new URL(href));
}

function rasterType(contentType, b) {
  const type = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (type === 'image/png' && b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return type;
  if (type === 'image/jpeg' && b.subarray(0, 3).toString('hex') === 'ffd8ff') return type;
  if (type === 'image/webp' && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return type;
  if (type === 'image/gif' && ['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6))) return type;
  if (['image/x-icon', 'image/vnd.microsoft.icon'].includes(type) && b.subarray(0, 4).toString('hex') === '00000100') return 'image/x-icon';
  return null;
}

async function request(url, { limit, signal, testOrigin, html, canSvg }) {
  const local = !!testOrigin && url.origin === testOrigin;
  let address;
  if (!local) {
    // Pin the TCP connection to a checked address while preserving the URL's
    // Host header and TLS certificate/SNI verification. No global fetch redirects.
    const records = await dns.resolve4(url.hostname);
    if (!records.length || records.some((ip) => !publicIPv4(ip))) throw new Error('Not a public website');
    address = records[0];
  }
  return new Promise((resolve, reject) => {
    const req = (local ? http : https).get(url, {
      ...(local ? {} : { agent: false, family: 4, lookup: (_host, options, done) =>
        options.all ? done(null, [{ address, family: 4 }]) : done(null, address, 4) }),
      signal,
      headers: { accept: html ? 'text/html' : ('image/png,image/x-icon,image/webp,image/jpeg,image/gif' + (canSvg ? ',image/svg+xml' : '')), 'accept-encoding': 'identity', 'user-agent': 'MentionMoth project icon' },
    }, (res) => {
      const { statusCode, headers } = res;
      if (statusCode !== 200) { res.destroy(); resolve({ statusCode, headers }); return; }
      if ((!html && Number(headers['content-length']) > limit) || (headers['content-encoding'] && headers['content-encoding'] !== 'identity')) {
        res.destroy(); reject(new Error('Unsupported or oversized response')); return;
      }
      let bytes = 0;
      const chunks = [];
      res.on('error', reject);
      res.on('data', (chunk) => {
        if (bytes + chunk.length > limit) {
          if (html) {
            // Metadata is in the head. Do not download the rest of large pages.
            chunks.push(chunk.subarray(0, limit - bytes));
            resolve({ statusCode, headers, body: Buffer.concat(chunks) });
          } else reject(new Error('Oversized response'));
          res.destroy();
          return;
        }
        bytes += chunk.length;
        chunks.push(chunk);
      });
      res.on('end', () => resolve({ statusCode, headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
  });
}

async function discoverProjectIcon(input, {
  get = request, testBase, deadline = 4500, canSvg = false, verifyPage, hint, storedUrl,
} = {}) {
  let domain;
  try { domain = normalizeDomain(input); } catch { return null; }
  const original = String(input).trim().toLowerCase();
  const hosts = new Set([domain, `www.${domain}`]);
  const testOrigin = testBase && new URL(testBase).origin;
  const allow = (u) => !u.username && !u.password && !u.port && u.protocol === 'https:' && hosts.has(u.hostname);
  const canRequest = (u) => allow(u) || (testOrigin && u.origin === testOrigin && !u.username && !u.password);
  const ctrl = new AbortController();
  let timer;
  async function read(url, html) {
    for (let i = 0; i < 3 && !ctrl.signal.aborted && canRequest(url); i++) {
      const response = await get(url, { limit: html ? HTML_LIMIT : ICON_LIMIT, signal: ctrl.signal, testOrigin, html, canSvg });
      if (response.statusCode === 200) return { ...response, url };
      if (![301, 302, 303, 307, 308].includes(response.statusCode) || !response.headers.location) return null;
      url = new URL(response.headers.location, url);
    }
    return null;
  }
  async function fetchImage(url) {
    const icon = await read(url, false);
    if (!icon) return null;
    const contentType = icon.headers['content-type'];
    const type = rasterType(contentType, icon.body);
    if (type) return { body: icon.body, type, sourceUrl: icon.url.href };
    if (canSvg && /^image\/svg\+xml(?:;|$)/i.test(contentType || '')) {
      const png = await require('./svgIcon').svgToPng(icon.body);
      if (png) return { body: png, type: 'image/png', sourceUrl: icon.url.href };
    }
    return null;
  }
  const pages = original.startsWith('www.') ? [...hosts].reverse() : [...hosts];
  try {
    return await Promise.race([
      new Promise((resolve) => { timer = setTimeout(() => { ctrl.abort(); resolve(null); }, deadline); }),
      (async () => {
        if (storedUrl) {
          try { return await fetchImage(new URL(storedUrl)); } catch { return null; }
        }
        for (const host of pages) {
          if (ctrl.signal.aborted) return null;
          try {
            const pageUrl = testBase ? `${testBase.replace(/\/$/, '')}/${host}` : `https://${host}/`;
            const page = await read(new URL(pageUrl), true);
            if (!page || !/^text\/html(?:;|$)/i.test(page.headers['content-type'] || '')) continue;
            const html = page.body.toString('utf8');
            if (verifyPage && !verifyPage(html)) continue;
            const candidates = iconCandidates(html, page.url, canRequest, canSvg);
            // The model's URL may affect priority, but only links actually declared by the verified page are fetched.
            if (hint) candidates.sort((a, b) => Number(b.href === hint) - Number(a.href === hint));
            for (const candidate of candidates) {
              try {
                const icon = await fetchImage(candidate);
                if (icon) return verifyPage ? { ...icon, websiteUrl: page.url.origin + '/' } : canSvg ? icon : { body: icon.body, type: icon.type };
              } catch { /* a broken asset isn't a broken project */ }
            }
          } catch { /* try the other site hostname */ }
        }
        return null;
      })(),
    ]);
  } finally { clearTimeout(timer); ctrl.abort(); }
}

// Small, best-effort process cache. Browser caching also covers separate function instances.
const cache = new Map();
function projectIcon(domain) {
  const key = String(domain || '').trim().toLowerCase();
  const now = Date.now();
  if (cache.get(key)?.until > now) return cache.get(key).result;
  cache.delete(key);
  if (cache.size >= 96) cache.delete(cache.keys().next().value);
  const entry = { until: now + 5000, result: null };
  entry.result = discoverProjectIcon(domain, { testBase: process.env.NODE_ENV === 'production' ? undefined : process.env.PROJECT_ICON_TEST_BASE }).then((icon) => {
    entry.until = Date.now() + (icon ? 24 * 60 * 60_000 : 60 * 60_000);
    return icon;
  });
  cache.set(key, entry);
  return entry.result;
}

module.exports = { discoverProjectIcon, iconCandidates, projectIcon, publicIPv4, rasterType };
