const nameMax = 100;
const slugMax = 63;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reservedSlugs = new Set(['local-workspace', 'brotsky-llc']);

function suggestOrganizationSlug(name) {
  const candidate = name.normalize('NFKD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, slugMax).replace(/-+$/g, '');
  return candidate.length === 1 || reservedSlugs.has(candidate) ? candidate.slice(0, slugMax - 4) + '-org' : candidate;
}

function validateOrganizationInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).length !== 2 || typeof input.name !== 'string' || typeof input.slug !== 'string') {
    return { ok: false, field: null, message: 'Provide only an organization name and URL slug.' };
  }
  const name = input.name.trim();
  const slug = input.slug.trim().toLowerCase();
  if (!name || name.length > nameMax || /[\p{Cc}\p{Cs}]/u.test(name)) {
    return { ok: false, field: 'name', message: 'Enter an organization name of 1–100 characters without control characters.' };
  }
  if (slug.length < 2 || slug.length > slugMax || !slugPattern.test(slug)) {
    return { ok: false, field: 'slug', message: 'Use 2–63 letters, numbers, or single hyphens for the URL slug.' };
  }
  if (reservedSlugs.has(slug)) return { ok: false, field: 'slug', message: 'That URL slug is reserved. Choose another.' };
  return { ok: true, name, slug };
}

module.exports = { nameMax, slugMax, suggestOrganizationSlug, validateOrganizationInput };
