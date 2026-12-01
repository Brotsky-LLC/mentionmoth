import { expect, test } from 'bun:test';
import { defaultProjectOrganization, mergeProjectDraft, projectDomain } from '../../src/views/ProjectSettings';

test('locks scoped creation to its org and keeps an explicit choice only when unscoped', () => {
  const first = { id: 'first', name: 'First', slug: 'first-slug' };
  const second = { id: 'second', name: 'Second', slug: 'second-slug' };
  const organizations = [first, second];
  expect(defaultProjectOrganization(organizations, '', 'second-slug')).toEqual(second);
  expect(defaultProjectOrganization(organizations, 'first', 'second-slug')).toEqual(second);
  expect(defaultProjectOrganization(organizations, 'first')).toEqual(first);
  expect(defaultProjectOrganization(organizations, '')).toBeUndefined();
  expect(defaultProjectOrganization(organizations, 'removed', 'second-slug')).toEqual(second);
  expect(defaultProjectOrganization(organizations, '', 'unavailable')).toBeUndefined();
  expect(defaultProjectOrganization([first], '')).toEqual(first);
  expect(defaultProjectOrganization([first], 'first', 'unavailable')).toBeUndefined();
  expect(defaultProjectOrganization([], '')).toBeUndefined();
});

test('website input accepts a hostname or URL, can be blank, and rejects non-web or ambiguous input', () => {
  expect(projectDomain('https://WWW.Company.com/pricing')).toBe('company.com');
  expect(projectDomain('company.com?ref=abc')).toBe('company.com');
  expect(projectDomain('')).toBe('');
  expect(projectDomain('not a domain')).toBeNull();
  expect(projectDomain('ftp://company.com')).toBeNull();
  expect(projectDomain('https://person@company.com')).toBeNull();
});

test('draft suggestions preserve user edits, including fields deliberately cleared', () => {
  const draft = { name: 'Brand', description: '', target_domain: 'https://www.brand.com/about', brand: 'Old suggestion', comps: '', facts: '' };
  const suggestions = { name: 'AI Brand', description: 'Suggested description', target_domain: 'brand.com', brand: 'New suggestion', comps: 'Competitor 1', facts: '' };
  expect(mergeProjectDraft(draft, suggestions, new Set(['name', 'description']))).toEqual({
    ...suggestions, name: 'Brand', description: '',
  });
});
