const { expect, test } = require('bun:test');
const { discoverProjectIcon } = require('../../lib/projectIcon');
const { sanitizeSvg, svgToPng } = require('../../lib/svgIcon');
const { homepageMatches, identifyLogo, publicUrl } = require('../../lib/competitorLogos');
const sharp = require('sharp');

const pngHeader = '89504e470d0a1a0a';
const svg = (markup) => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' + markup + '</svg>');
const safe = svg('<path fill="#f88" d="M1 1 L23 23 L23 1 Z"/>');
const html = (doc) => ({ statusCode: 200, headers: { 'content-type': 'text/html' }, body: Buffer.from(doc) });
const icon = (body, type) => ({ statusCode: 200, headers: { 'content-type': type }, body });

test('rasterizes strictly parsed SVG icons to bounded 96×96 PNGs', async () => {
  const png = await svgToPng(safe);
  expect(png.subarray(0, 8).toString('hex')).toBe(pngHeader);
  expect(await sharp(png).metadata()).toMatchObject({ width: 96, height: 96, format: 'png' });
  const pixels = await sharp(png).ensureAlpha().raw().toBuffer();
  expect(pixels.some((byte) => byte !== 0)).toBe(true);
});

test('rejects active or expensive content before SVG rendering', async () => {
  for (const bytes of [
    svg('<script>alert(1)</script>'),
    svg('<foreignObject><p>HTML</p></foreignObject>'),
    svg('<image href="http://local.test/logo.png"/>'),
    svg('<image href="data:image/png;base64,y"/>'),
    svg('<path onclick="x" d="M0 0Z"/>'),
    svg('<style>g {fill:url(https://elsewhere.dev/asset)}</style>'),
    svg('<path fill="url(https://elsewhere.dev/asset)" d="M0 0Z"/>'),
    svg('<use xlink:href="#a"/>'),
    svg('<path xmlns:q="http://attacker.dev/" d="M0 0Z"/>'),
    svg('<path d="M0 0Z"/><g>unexpected text</g>'),
    svg('<path d="M9000000000 0Z"/>'),
    svg('<path d="M0 0Z" transform="scale(99999)"/>'),
    svg('<path d="M0 0Z"/>'.repeat(161)),
    svg('<g>'.repeat(11) + '<path d="M0 0Z"/>' + '</g>'.repeat(11)),
    Buffer.from('<!DOCTYPE svg [<!ENTITY ext SYSTEM "file:///etc/passwd">]><svg>&ext;</svg>'),
    Buffer.from('<svg viewBox="0 0 9999999 9999999"><path d="M0 0Z"/></svg>'),
    Buffer.from('<svg viewBox="0 0 24 24"><path d="M0 0Z"/></g>'),
    Buffer.from('<svg viewBox="0 0 24 24"><path d="M0 0Z"/></svg><g/>'),
    Buffer.alloc(50 * 1024, 65),
  ]) {
    expect(sanitizeSvg(bytes)).toBeNull();
    expect(await svgToPng(bytes)).toBeNull();
  }
});

test('ignores the AI asset unless declared on the verified site and falls through unsafe SVG to safe PNG', async () => {
  const visited = [];
  const source = Buffer.from(pngHeader, 'hex');
  const get = async (u) => {
    visited.push(u.href);
    if (u.pathname === '/') return html('<head><title>Guard Fleet – Team scheduling</title><link rel="icon" sizes="48x48" href="/unsafe.svg"><link rel="icon" href="/safe.png"><link rel="icon" href="https://wrong.dev/logo.svg"></head>');
    if (u.pathname === '/unsafe.svg') return icon(svg('<foreignObject><p>Do not serve</p></foreignObject>'), 'image/svg+xml');
    if (u.pathname === '/safe.png') return icon(source, 'image/png');
    throw new Error('Unexpected request');
  };
  const found = await discoverProjectIcon('https://guardfleet.dev/', { get, canSvg: true, hint: 'https://guardfleet.dev/guessed.svg', verifyPage: (doc) => homepageMatches(doc, 'GuardFleet') });
  expect(visited).toEqual(['https://guardfleet.dev/', 'https://guardfleet.dev/unsafe.svg', 'https://guardfleet.dev/safe.png']);
  expect(found).toMatchObject({ type: 'image/png', websiteUrl: 'https://guardfleet.dev/', sourceUrl: 'https://guardfleet.dev/safe.png' });
});

test('the stored-image path returns PNG for SVG and refuses to follow offsite redirects', async () => {
  const candidate = 'https://guardfleet.dev/app.svg';
  const get = async () => icon(safe, 'image/svg+xml; charset=utf-8');
  expect(await discoverProjectIcon('https://guardfleet.dev/', { get, storedUrl: candidate })).toBeNull();
  const image = await discoverProjectIcon('https://guardfleet.dev/', { get, storedUrl: candidate, canSvg: true });
  expect(image.type).toBe('image/png');
  expect(image.body.subarray(0, 8).toString('hex')).toBe(pngHeader);
  const visited = [];
  const redirect = async (u) => {
    visited.push(u.href);
    return { statusCode: 302, headers: { location: 'https://other.dev/from-another-host.svg' } };
  };
  expect(await discoverProjectIcon('https://guardfleet.dev/', { get: redirect, storedUrl: candidate, canSvg: true })).toBeNull();
  expect(visited).toEqual([candidate]);
});

test('accepts only verified brand metadata and does not pass secrets, insecure URLs, or guessed assets on', async () => {
  expect(homepageMatches('<head><meta content="Guard Fleet" property="og:site_name"></head>', 'GuardFleet')).toBe(true);
  expect(homepageMatches('<head><!-- <title>Guard Fleet</title> --><title>Other</title></head><body>Guard Fleet</body>', 'GuardFleet')).toBe(false);
  for (const url of ['http://guardfleet.dev/', 'https://127.0.0.1/', 'https://[::1]/', 'https://anything.local/', 'https://user@example.org/', 'https://guardfleet.dev:81/', 'data:image/svg+xml,abc', 'https://guardfleet.dev./']) expect(publicUrl(url)).toBeNull();
  const calls = [];
  const paidLookup = async (messages) => {
    calls.push(messages);
    return { json: { website_url: 'https://guardfleet.dev/wrong-path', logo_url: 'https://unknown.dev/possibly-made-up.svg' }, cost: 0.0002, model: 'fixture' };
  };
  const discover = async (url, opts) => {
    expect(url).toBe('https://guardfleet.dev/wrong-path');
    expect(opts.verifyPage('<meta name="application-name" content="Guard Fleet">')).toBe(true);
    return { websiteUrl: 'https://guardfleet.dev/', sourceUrl: 'https://guardfleet.dev/manifest-icon.svg' };
  };
  const result = await identifyLogo({ name: 'GuardFleet', projectName: 'Fixture', paidLookup, discover });
  expect(result).toEqual({ website: 'https://guardfleet.dev/', logo: 'https://guardfleet.dev/manifest-icon.svg', cost: 0.0002, model: 'fixture' });
  expect(calls).toHaveLength(1);
  expect(JSON.parse(calls[0][1].content)).toMatchObject({ competitor: 'GuardFleet', market_context: 'Fixture' });
  const foreign = await identifyLogo({ name: 'GuardFleet', projectName: 'Fixture', paidLookup, discover: async () => ({ websiteUrl: 'https://guardfleet.dev/', sourceUrl: 'https://unknown.dev/guess.svg' }) });
  expect(foreign.logo).toBeNull();
});
