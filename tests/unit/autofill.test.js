// New-project auto-fill from a domain.
const { describe, test, expect } = require('bun:test');
const A = require('../../lib/autofill');

describe('normalizeDomain', () => {
  test.each([
    ['prlane.com', 'prlane.com'],
    ['  https://www.PRLane.com/pricing?ref=x#top ', 'prlane.com'],
    ['http://app.example.co.uk:8080/', 'app.example.co.uk'],
    ['user@shipyard.dev', 'shipyard.dev'],
    ['prlane.com.', 'prlane.com'],
  ])('%p → %p', (input, out) => expect(A.normalizeDomain(input)).toBe(out));

  test.each(['', 'prlane', 'localhost', 'http://127.0.0.1', 'my site.com', 'printer.local', 'foo.example', 'api.internal'])('rejects %p', (input) => {
    expect(() => A.normalizeDomain(input)).toThrow();
    try { A.normalizeDomain(input); } catch (e) { expect(e.status).toBe(400); }
  });
});

describe('extractSite', () => {
  const html = `<!doctype html><html><head>
    <title>Shipyard &amp; Co — merge queues</title>
    <meta content="Keeps main green." name="description">
    <meta property="og:site_name" content="Shipyard">
    <style>body{color:red}</style><script>window.secret = "do not read"</script>
  </head><body><!-- hidden comment -->
    <h1>Ship every <em>PR</em></h1><h2>Pricing</h2><p>Free for OSS.&nbsp;$12/user.</p><noscript>enable js</noscript>
  </body></html>`;
  const s = A.extractSite(html);
  test('title, meta and headings', () => {
    expect(s.title).toBe('Shipyard & Co — merge queues');
    expect(s.description).toBe('Keeps main green.');
    expect(s.site_name).toBe('Shipyard');
    expect(s.headings).toEqual(['Ship every PR', 'Pricing']);
  });
  test('visible text only — no scripts, styles or comments', () => {
    expect(s.text).toContain('Free for OSS. $12/user.');
    for (const hidden of ['secret', 'color:red', 'hidden comment', 'enable js']) expect(s.text).not.toContain(hidden);
  });
  test('og:description fallback and caps', () => {
    expect(A.extractSite('<meta property="og:description" content="From OG">').description).toBe('From OG');
    expect(A.extractSite(`<p>${'word '.repeat(5000)}</p>`).text.length).toBeLessThanOrEqual(6000);
    expect(A.extractSite('').title).toBe('');
  });
});

describe('fetchSite', () => {
  const ok = (body, url) => ({ ok: true, status: 200, url, text: async () => body });
  test('tries the bare domain, then www', async () => {
    const seen = [];
    const fetchImpl = async (url) => { seen.push(url); return url.includes('www.') ? ok('<title>Hi</title>', url) : { ok: false, status: 404 }; };
    const s = await A.fetchSite('acme.dev', { fetchImpl });
    expect(seen).toEqual(['https://acme.dev/', 'https://www.acme.dev/']);
    expect(s).toMatchObject({ url: 'https://www.acme.dev/', title: 'Hi' });
  });
  test('reports why it failed instead of throwing', async () => {
    const s = await A.fetchSite('acme.dev', { fetchImpl: async () => { throw new Error('ENOTFOUND'); } });
    expect(s).toEqual({ url: null, error: 'ENOTFOUND' });
  });
});

describe('normalizeSuggestion', () => {
  test('cleans, dedupes and drops the brand from competitors', () => {
    const r = A.normalizeSuggestion({
      name: '  Shipyard ', description: 'A merge   queue.', brand_terms: ['shipyard', 'ShipYard', 'shipyard.dev', 42],
      competitors: [{ name: 'Graphite', aliases: ['graphite.dev', 'Graphite', 'graphite.dev'] }, 'Mergify', { name: 'graphite' }, { name: 'Shipyard' }, { name: '' }, null],
      facts: ['Free for OSS', '', 7],
    }, 'shipyard.dev');
    expect(r).toEqual({
      name: 'Shipyard', description: 'A merge queue.', target_domain: 'shipyard.dev',
      brand_terms: ['Shipyard', 'shipyard.dev'],
      competitors: [{ name: 'Graphite', terms: ['graphite.dev'] }, { name: 'Mergify', terms: [] }],
      facts: ['Free for OSS'],
    });
  });
  test('garbage in → safe defaults derived from the domain', () => {
    expect(A.normalizeSuggestion(null, 'prlane.com')).toEqual({ name: 'Prlane', description: '', target_domain: 'prlane.com', brand_terms: ['Prlane', 'prlane.com'], competitors: [], facts: [] });
  });
  test('caps list sizes', () => {
    const r = A.normalizeSuggestion({ name: 'X', competitors: Array.from({ length: 30 }, (_, i) => ({ name: `C${i}` })), facts: Array.from({ length: 30 }, (_, i) => `f${i}`) }, 'x.io');
    expect(r.competitors).toHaveLength(10);
    expect(r.facts).toHaveLength(10);
  });
});

test('competitorsToText matches the form format', () => {
  expect(A.competitorsToText([{ name: 'Graphite', terms: ['graphite.dev', 'gt'] }, { name: 'Mergify', terms: [] }])).toBe('Graphite: graphite.dev, gt\nMergify');
});

describe('autofillProject', () => {
  test('sends the page to the model and returns cleaned suggestions', async () => {
    let sent;
    const r = await A.autofillProject('https://www.shipyard.dev/', {
      fetchSite: async (d) => ({ url: `https://${d}/`, title: 'Shipyard', description: 'Merge queue', headings: ['Ship it'], text: 'Free for OSS' }),
      complete: async (opts) => { sent = opts; return { json: { name: 'Shipyard', competitors: [{ name: 'Graphite' }] }, cost: 0.001 }; },
    });
    expect(sent.json).toBe(true);
    const prompt = sent.messages.at(-1).content;
    expect(prompt).toContain('Domain: shipyard.dev');
    expect(prompt).toContain('Fetched: https://shipyard.dev/');
    expect(prompt).toContain('Free for OSS');
    expect(r).toMatchObject({ name: 'Shipyard', target_domain: 'shipyard.dev', competitors: [{ name: 'Graphite', terms: [] }], source: 'https://shipyard.dev/', fetch_error: null, cost: 0.001 });
  });
  test('still works when the site is unreachable, and says so', async () => {
    let prompt;
    const r = await A.autofillProject('down.dev', {
      fetchSite: async () => ({ url: null, error: 'timed out' }),
      complete: async (o) => { prompt = o.messages.at(-1).content; return { json: { name: 'Down' } }; },
    });
    expect(prompt).toContain('could not be fetched: timed out');
    expect(r).toMatchObject({ name: 'Down', source: null, fetch_error: 'timed out' });
  });
  test('bad domain fails before any network call', async () => {
    let called = false;
    await expect(A.autofillProject('nas.local', { fetchSite: async () => { called = true; } })).rejects.toThrow(/public website/);
    expect(called).toBe(false);
  });
  test('unusable model output is a clear error', async () => {
    await expect(A.autofillProject('x.io', { fetchSite: async () => ({ url: null, error: 'x' }), complete: async () => ({ json: null }) })).rejects.toThrow(/usable suggestions/);
  });
});
