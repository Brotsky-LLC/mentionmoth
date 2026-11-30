const { test, expect } = require('bun:test');
const { discoverProjectIcon, publicIPv4, rasterType } = require('../../lib/projectIcon');

const page = (html) => ({ statusCode: 200, headers: { 'content-type': 'text/html; charset=UTF-8' }, body: Buffer.from(html) });
const png = Buffer.from('89504e470d0a1a0a', 'hex');

test('reads relative, uppercase and unquoted icon metadata, preferring a practical size', async () => {
  const visited = [];
  const get = async (url) => {
    visited.push(url.href);
    if (visited.length === 1) return { statusCode: 302, headers: { location: 'https://www.shipyard.dev/marketing/index.html' } };
    if (visited.length === 2) return page(`<head>
      <link rel="icon" sizes="16x16" href="/too-small.png">
      <!-- <link rel="icon" sizes="48x48" href="/comment.png"> -->
      <script>const markup = '<link rel="icon" sizes="48x48" href="/script.png">';</script>
      <link rel="icon" sizes="48x48" href="https://images.other.dev/logo.png">
      <link rel="icon" sizes="48x48" href="/vector.svg">
      <LINK sizes=48x48 href='icon.png?a=1&amp;b=2' REL="Shortcut ICON">
      </head>`);
    return { statusCode: 200, headers: { 'content-type': 'image/png' }, body: png };
  };
  expect(await discoverProjectIcon('shipyard.dev', { get })).toEqual({ body: png, type: 'image/png' });
  expect(visited).toEqual(['https://shipyard.dev/', 'https://www.shipyard.dev/marketing/index.html', 'https://www.shipyard.dev/marketing/icon.png?a=1&b=2']);
});

test('fails closed when a site has no supported icon', async () => {
  const visits = [];
  const get = async (url) => {
    visits.push(url.host);
    return { statusCode: 302, headers: { location: 'https://cdn.elsewhere.dev/' } };
  };
  expect(await discoverProjectIcon('shipyard.dev', { get })).toBeNull();
  expect(visits).toEqual(['shipyard.dev', 'www.shipyard.dev']);
  expect(await discoverProjectIcon('', { get })).toBeNull();
  expect(await discoverProjectIcon('shipyard.dev', { get: async () => page('<head></head>') })).toBeNull();
});

test('requires raster bytes that agree with the advertised type', () => {
  expect(rasterType('image/png', png)).toBe('image/png');
  expect(rasterType('image/png', Buffer.from('<html>'))).toBeNull();
  expect(rasterType('image/svg+xml', Buffer.from('<svg/>'))).toBeNull();
  expect(rasterType('text/html', png)).toBeNull();
  expect(rasterType('image/vnd.microsoft.icon', Buffer.from('00000100', 'hex'))).toBe('image/x-icon');
});

test('accepts routable IPv4 addresses only', () => {
  expect(publicIPv4('8.8.8.8')).toBe(true);
  for (const ip of ['127.0.0.1', '10.1.0.0', '172.31.0.3', '192.168.1.1', '100.100.100.200', '169.254.169.254', '192.0.2.1', '0.0.0.0', '240.0.0.0', '::1']) {
    expect(publicIPv4(ip)).toBe(false);
  }
});

test('returns a fallback when discovery exceeds its deadline', async () => {
  expect(await discoverProjectIcon('shipyard.dev', { get: () => new Promise(() => {}), deadline: 5 })).toBeNull();
});
