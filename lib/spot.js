// Backend for @brotskyllc/prompt-this-spot: screenshot storage, feedback inbox, Linear tickets.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('./db');

// Hosted (BLOB_READ_WRITE_TOKEN set by the linked Vercel Blob store): screenshots go to Blob as public, unguessable URLs
// that Claude, Linear and teammates can open directly. Locally they go to data/screenshots and are served by
// app/spot/screenshots/[name]. Without Blob on Vercel they fall back to /tmp (lost when the instance stops).
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const BLOB_PREFIX = 'spot-screenshots/';
const blobApi = () => module.exports.blobClient || require('@vercel/blob'); // tests swap in a fake client
const SHOT_DIR = process.env.VERCEL
  ? path.join(require('node:os').tmpdir(), 'mentionmoth-screenshots')
  : path.join(path.dirname(process.env.DB_PATH || path.join(__dirname, '..', 'data', 'tracker.db')), 'screenshots');
try { fs.mkdirSync(SHOT_DIR, { recursive: true }); } catch (e) { console.error('[spot] screenshots disabled:', e.message); }
const RETENTION_DAYS = 30;

// Table: feedback (lib/schema.js).

async function saveScreenshot(dataUrl, baseUrl) {
  const prefix = 'data:image/png;base64,';
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) throw Object.assign(new Error('Expected a PNG.'), { status: 400 });
  const png = Buffer.from(dataUrl.slice(prefix.length), 'base64');
  if (png.length > 15 * 1024 * 1024) throw Object.assign(new Error('Screenshot too large.'), { status: 413 });
  const name = `${crypto.randomUUID()}.png`;
  const expires = new Date(Date.now() + RETENTION_DAYS * 86400000).toISOString();
  if (useBlob()) {
    const { put } = blobApi();
    const blob = await put(`${BLOB_PREFIX}${name}`, png, { access: 'public', contentType: 'image/png', addRandomSuffix: false, cacheControlMaxAge: 86400 });
    return { url: blob.url, expiresAt: expires };
  }
  fs.writeFileSync(path.join(SHOT_DIR, name), png);
  return { url: `${baseUrl}/spot/screenshots/${name}`, expiresAt: expires };
}

function screenshotPath(name) {
  if (!/^[0-9a-f-]{36}\.png$/.test(name)) return null;
  const p = path.join(SHOT_DIR, name);
  return fs.existsSync(p) ? p : null;
}

/** Delete screenshots older than RETENTION_DAYS (Blob when linked, else the local folder). Returns how many. */
async function pruneScreenshots() {
  const cutoff = Date.now() - RETENTION_DAYS * 86400000;
  let n = 0;
  if (useBlob()) {
    const { list, del } = blobApi();
    let cursor;
    do {
      const page = await list({ prefix: BLOB_PREFIX, cursor, limit: 1000 });
      const old = page.blobs.filter((b) => new Date(b.uploadedAt).getTime() < cutoff).map((b) => b.url);
      if (old.length) { await del(old); n += old.length; }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return n;
  }
  for (const f of fs.readdirSync(SHOT_DIR)) {
    const p = path.join(SHOT_DIR, f);
    try { if (fs.statSync(p).mtimeMs < cutoff) { fs.unlinkSync(p); n++; } } catch {}
  }
  return n;
}

async function saveFeedback(sub) {
  const id = (await db.prepare('INSERT INTO feedback (category, message, pathname, prompt_text, payload) VALUES (?,?,?,?,?)').run(
    String(sub.category || ''), String(sub.message || ''), String(sub.pathname || ''), String(sub.promptText || ''), JSON.stringify(sub))).lastInsertRowid;
  await db.notify(null, 'info', `New feedback: ${String(sub.category || 'other')}`, String(sub.message || '').slice(0, 200), '#/feedback');
  return { id };
}

// Linear: the package's server entry. Next.js transpiles it (next.config transpilePackages).
let linearMod = null;
async function loadLinear() {
  if (linearMod) return linearMod;
  try { linearMod = await import('@brotskyllc/prompt-this-spot/server'); } catch { linearMod = null; }
  return linearMod;
}
// The ticket's page URL (e.g. http://127.0.0.1:3737/#/p/3/…) says which project it came from.
async function projectFromDraft(draft) {
  const m = /#\/p\/([a-z]+_[A-Za-z0-9]{8})/.exec(`${draft?.pageUrl || ''} ${draft?.description || ''}`);
  return m ? (await db.prepare('SELECT id, linear_api_key, linear_team FROM projects WHERE id=?').get(m[1])) : null;
}
async function createLinearIssue(draft, baseUrl) {
  const p = await projectFromDraft(draft);
  const apiKey = p?.linear_api_key || (await db.getSetting('linear_api_key'));
  const team = p?.linear_team || (await db.getSetting('linear_team'));
  if (!apiKey || !team) throw Object.assign(new Error("Linear isn't set up for this app yet. Add a key and team in Settings."), { status: 503 });
  const mod = await loadLinear();
  if (!mod?.createLinearIssue) throw Object.assign(new Error("Linear support couldn't be loaded."), { status: 503 });
  // Our Blob store's origin (its subdomain is the store id), taken from this draft's own screenshot URLs.
  const blobOrigins = [...new Set((draft?.screenshots || []).map((s) => /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\//i.exec(s?.url || '')?.[0]).filter(Boolean))];
  return mod.createLinearIssue(draft, { apiKey, team, copyScreenshotsFrom: [`${baseUrl}/spot/screenshots/`, ...blobOrigins.map((o) => `${o}${BLOB_PREFIX}`)] });
}

module.exports = { saveScreenshot, screenshotPath, pruneScreenshots, saveFeedback, createLinearIssue, loadLinear, projectFromDraft };
