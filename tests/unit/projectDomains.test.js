import { expect, test } from 'bun:test';
const { normalizeDomain, cleanDomains, projectDomains, ownsHost } = require('../../lib/projectDomains');
const { analyze } = require('../../lib/analyze');

test('domains normalize to bare hostnames', () => {
  expect(normalizeDomain('https://www.PRLane.com/pricing?x=1')).toBe('prlane.com');
  expect(normalizeDomain('docs.prlane.com:443')).toBe('docs.prlane.com');
  expect(normalizeDomain('not a domain')).toBe('');
  expect(normalizeDomain('localhost')).toBe('');
});

test('extra domains drop blanks, duplicates and the primary', () => {
  expect(cleanDomains(['prlane.io', 'PRLANE.io', 'prlane.com', '', 'junk', 'https://help.prlane.com/x'], 'prlane.com')).toEqual(['prlane.io', 'help.prlane.com']);
  expect(cleanDomains('a.com, b.com  c.com')).toEqual(['a.com', 'b.com', 'c.com']);
});

test('a project owns its primary and extra domains, and their subdomains only', () => {
  const domains = projectDomains({ target_domain: 'prlane.com', extra_domains: '["prlane.io"]' });
  expect(domains).toEqual(['prlane.com', 'prlane.io']);
  expect(ownsHost('docs.prlane.io', domains)).toBe(true);
  expect(ownsHost('www.prlane.com', domains)).toBe(true);
  expect(ownsHost('notprlane.com', domains)).toBe(false);
  expect(projectDomains({ target_domain: '' })).toEqual([]);
});

test('a citation on an extra domain counts as the brand cited', () => {
  const project = { name: 'PRLane', target_domain: 'prlane.com', extra_domains: '["prlane.io"]', brand_terms: '["Zzz"]', competitor_terms: '[]', exclude_terms: '[]' };
  expect(analyze('Some answer.', project, [{ url: 'https://blog.prlane.io/post', title: 'Post' }]).brand_cited).toBe(1);
  expect(analyze('Some answer.', project, [{ url: 'https://other.com/', title: 'Other' }]).brand_cited).toBe(0);
});
