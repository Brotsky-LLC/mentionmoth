// Derive the public label from the immutable answer, never from a newer rerun.
const { analyze, parseJSON } = require('./analyze');
const { normalizeDomain } = require('./autofill');

function projectHomepage(raw) {
  if (typeof raw !== 'string') return null;
  const input = raw.trim();
  if (!input || /[\s\\]/.test(input)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    normalizeDomain(url.hostname);
    // Publish only the public homepage, not potentially sensitive paths, queries, or fragments.
    return url.origin + '/';
  } catch { return null; }
}

function answerShareProject(row, content) {
  const configured = parseJSON(row.brand_terms, []);
  const terms = Array.isArray(configured) ? configured.filter((term) => typeof term === 'string') : [];
  const { brand_mentioned } = analyze(content, {
    brand_terms: JSON.stringify([row.project_name, ...terms]),
    exclude_terms: row.exclude_terms,
  });
  return { name: row.project_name, website: projectHomepage(row.target_domain), mentioned: brand_mentioned === 1 };
}

module.exports = { answerShareProject, projectHomepage };
