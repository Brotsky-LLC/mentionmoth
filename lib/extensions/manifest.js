// Static facts from the installed billing provider, readable without loading provider code
// (proxy.ts uses this). Self-hosted installs have none.
function loadManifest() {
  if (process.env.MM_BILLING_PROVIDER === 'none') return {};
  try {
    return require('mm-billing/manifest');
  } catch (e) {
    if (e?.code === 'MODULE_NOT_FOUND') return {};
    throw e;
  }
}

// Only exact /api/billing/ paths may skip sign-in; each must verify its own request signature.
function publicPathsOf(manifest) {
  return Object.freeze((Array.isArray(manifest?.publicPaths) ? manifest.publicPaths : [])
    .filter((p) => typeof p === 'string' && /^\/api\/billing\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(p)));
}

const publicPaths = publicPathsOf(loadManifest());

module.exports = { publicPaths, publicPathsOf };
