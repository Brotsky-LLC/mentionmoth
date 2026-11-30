// Options for the Settings model pickers (scoring + assistant), built from the live OpenRouter catalog.
const { POPULAR_PROVIDERS, providerLabel } = require('./openrouter');

const perM = (p) => { const n = p * 1e6; return n > 0 ? `$${n < 10 ? n.toFixed(2) : n.toFixed(0)}` : '$0'; };
const priceLabel = (m) => (m.prompt_price || m.completion_price ? `${perM(m.prompt_price)} in · ${perM(m.completion_price)} out /M` : 'free');

/**
 * Groups: "Always newest" (~…-latest aliases), then one group per provider (popular providers first, newest models first).
 * The current value is always present, even if it has left the catalog.
 */
function modelOptions(catalog, { current = [], includeFree = false } = {}) {
  const models = (catalog || []).filter((m) => m && m.id && (includeFree || !/:free$/.test(m.id)));
  const item = (m) => ({ id: m.id, name: m.name || m.id, price: priceLabel(m), provider: m.provider || m.id.replace(/^~/, '').split('/')[0] });
  const groups = [];
  const aliases = models.filter((m) => m.alias || m.id.startsWith('~')).sort((a, b) => a.id.localeCompare(b.id));
  if (aliases.length) groups.push({ label: 'Always newest (auto-updating)', items: aliases.map(item) });
  const byProv = {};
  for (const m of models) if (!(m.alias || m.id.startsWith('~'))) (byProv[item(m).provider] ||= []).push(m);
  const rank = (p) => { const i = (POPULAR_PROVIDERS || []).indexOf(p); return i < 0 ? 999 : i; };
  for (const p of Object.keys(byProv).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
    groups.push({ label: providerLabel ? providerLabel(p) : p, items: byProv[p].sort((a, b) => (b.created || 0) - (a.created || 0) || a.id.localeCompare(b.id)).map(item) });
  }
  const known = new Set(models.map((m) => m.id));
  const missing = [...new Set(current.filter(Boolean))].filter((id) => !known.has(id));
  if (missing.length) groups.unshift({ label: 'Current (not in catalog)', items: missing.map((id) => ({ id, name: id, price: '', provider: '' })) });
  return groups;
}

/** Throw a 400 when a model id isn't in the catalog. An empty catalog (offline) accepts anything. */
function assertKnownModel(id, catalog) {
  const v = String(id || '').trim();
  if (!v) throw Object.assign(new Error('Pick a model'), { status: 400 });
  if (catalog?.length && !catalog.some((m) => m.id === v)) throw Object.assign(new Error(`"${v}" isn't an OpenRouter model`), { status: 400 });
  return v;
}

module.exports = { modelOptions, assertKnownModel, priceLabel };
