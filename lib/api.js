const { enforceProjectCapacity } = require('./projectPlan');
// MentionMoth API: every /api/* route. Served by app/api/[...path]/route.ts (Next.js).
// Handlers receive a Web Request; `dispatch()` returns a Web Response.
const db = require('./db');
// On Vercel, runs whose function was stopped are found when someone looks at runs (at most once a minute per instance).
let lastSweep = 0;
async function staleSweep() {
  if (!process.env.VERCEL || Date.now() - lastSweep < 60_000) return;
  lastSweep = Date.now();
  await require('./schema').markStale(db).catch((e) => console.error('[runs] stale sweep:', e.message));
}
const or = require('./openrouter');
const tavily = require('./tavily');
const runner = require('./runner');
const free = require('./freeQuota');
const { cleanDomains } = require('./projectDomains');
const { features: billingFeatures } = require('./extensions/billing');
const R = require('./reports');
const ai = require('./ai');
const judge = require('./judge');
const auto = require('./automation');
const spot = require('./spot');
const actions = require('./actions');
const autofill = require('./autofill');
const MO = require('./modelOptions');
const { parseJSON } = require('./analyze');
const { listProjectOrganizations, projectOrganization } = require('./projectOwnership');
const ProjectAccess = require('./projectAccess');
const { handleProjectTransfer } = require('./projectTransfer');

async function notifications(ctx, sql) {
  const { filter, args } = await ProjectAccess.notificationScope(ctx, 'n');
  return db.prepare(sql.replace('/* scope */', filter)).all(...args);
}

const J = (s, f) => parseJSON(s, f);
const err = (status, message) => Object.assign(new Error(message), { status });

// ---------- helpers ----------
async function readBody(req, limit = 25 * 1024 * 1024) {
  const raw = await req.text();
  if (raw.length > limit) throw err(413, 'Request too large');
  if (!raw) return {};
  if ((req.headers.get('content-type') || '').startsWith('text/')) return { __text: raw };
  try { return JSON.parse(raw); } catch { throw err(400, 'Invalid JSON'); }
}
const cleanTerms = (arr) => [...new Set((arr || []).map((s) => String(s).trim()).filter(Boolean))];
function cleanCompetitors(arr) {
  return (arr || []).map((c) => {
    if (typeof c === 'string') c = { name: c };
    const name = String(c.name || '').trim();
    return name ? { name, terms: cleanTerms(c.terms?.length ? c.terms : [name]) } : null;
  }).filter(Boolean);
}
const csvCell = (v) => { if (v == null) return ''; const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
function filters(url) {
  const sp = url.searchParams;
  const f = { persona: sp.has('persona') ? sp.get('persona') : '' };
  if (sp.get('web')) f.web = sp.get('web');
  if (sp.get('tag')) f.tag = sp.get('tag');
  if (sp.get('models')) f.models = sp.get('models').split(',').filter(Boolean);
  return f;
}
const baseUrl = (req) => { const u = new URL(req.url); return `${req.headers.get('x-forwarded-proto') || u.protocol.replace(':', '')}://${req.headers.get('x-forwarded-host') || req.headers.get('host') || u.host}`; };
const keyHint = (k) => (k ? `${k.slice(0, 8)}…${k.slice(-4)}` : null);
const getProject = async (id) => { const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(id); if (!p) throw err(404, 'Project not found'); return p; };

// After every run: AI summary (#32) then alerts (#44)
runner.onRunFinished(async (runId) => {
  const run = await db.prepare('SELECT * FROM runs WHERE id=?').get(runId);
  if (run && run.completed - run.failed > 0 && (await or.getKey(run.project_id)).key && (await db.getSetting('auto_summary')) !== '0') {
    try { await ai.runSummary(runId); } catch (e) { console.warn('run summary:', e.message); }
  }
  try { await auto.evaluateAlerts(runId); } catch (e) { console.warn('alerts:', e.message); }
}, 'summary-and-alerts');

// ---------- routes ----------
const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  const resource = /^\/api\/([^/]+)\/:id(?:\/|$)/.exec(pattern)?.[1];
  routes.push({ method, re, keys, handler, resource: resource && ProjectAccess.isProjectResource(resource) ? resource : null,
    // These routes take only short database actions. Serialize with transfers,
    // but never hold a project row lock across long provider work or job launch.
    lockProject: method !== 'GET' && (resource === 'actions' || resource === 'action-notes' ||
      (resource === 'questions' && !pattern.includes('/ai/')) ||
      (resource === 'projects' && /\/:id(?:$|\/(?:archive|unarchive|duplicate|questions(?:\/import)?|competitors|shares)$|\/shares\/:sid$|\/answers\/:rid\/share$)/.test(pattern))) });
};

// --- status & settings ---
route('GET', '/api/status', async (_req, _params, _url, ctx) => {
  const orgId = free.configuredOrg() ? free.requireOrg(ctx) : null;
  const { key, source } = await or.getKey();
  return {
    key_configured: !!key, key_source: source, key_hint: orgId ? null : keyHint(key), key: key ? await or.keyInfo() : null,
    free_quota: orgId ? await free.quota(orgId) : null,
    // Hosted, the instance-wide key is only for platform admins (Settings no longer shows it).
    can_manage_key: orgId ? !!(ctx.admin || ctx.orgAdmin) : !process.env.VERCEL || !!ctx.admin,
    can_manage_free_quota: !!(orgId && ctx.admin),
    can_view_provider_costs: !!ctx.admin,
    // No spendable per-org ledger yet. Sandbox allowance is simulated, not a balance.
    org_check_credit_balance: null,
    // Switches from the billing provider (lib/extensions/billing.js); empty when self-hosted.
    features: billingFeatures(),
    concurrency: Number(process.env.MAX_CONCURRENCY || 4),
    hosted: !!process.env.VERCEL, // app.mentionmoth.com: no Start-at-login, schedules run from Vercel Cron
    unread: (await notifications(ctx, 'SELECT COUNT(*) n FROM notifications n WHERE read=0 AND /* scope */'))[0].n,
  };
});
route('PUT', '/api/settings/key', async (req, _params, _url, ctx) => {
  if (free.configuredOrg()) free.keyAdminOrg(ctx);
  const b = await readBody(req);
  const key = String(b.openrouter_api_key || '').trim();
  if (free.configuredOrg()) {
    if (key && !/^[A-Za-z0-9_-]{16,256}$/.test(key)) throw err(400, 'Enter a valid OpenRouter key.');
    if (key && (key === process.env.OPENROUTER_API_KEY || key === await db.getSetting('openrouter_api_key')
      || await db.prepare('SELECT 1 FROM projects WHERE openrouter_api_key=? LIMIT 1').get(key))) {
      throw err(400, 'Use a new, dedicated organization key rather than a legacy configured key.');
    }
    if (key) {
      const info = await or.keyInfo(key);
      if (info?.error) throw err(/401|403/.test(info.error) ? 400 : 503, 'OpenRouter could not verify that key. Check it or try again later.');
    }
    await free.saveKey(ctx, key);
    or.clearCatalogCache();
    return { saved: true, cleared: !key };
  }
  // Every project without its own key falls back to this one, so on the hosted app only platform admins may change it.
  if (process.env.VERCEL && !ctx?.admin) throw err(403, 'Only MentionMoth admins can change the shared OpenRouter key.');
  const previous = await db.getSetting('openrouter_api_key');
  await db.setSetting('openrouter_api_key', key || null);
  or.clearCatalogCache();
  if (!key) return { saved: true, cleared: true };
  const info = await or.keyInfo();
  if (info?.error && /401|403/.test(info.error)) { await db.setSetting('openrouter_api_key', previous); throw err(400, 'OpenRouter rejected that key — check it and try again'); }
  return { saved: true, key_hint: keyHint(key), key: info };
});
route('GET', '/api/admin/free-quota', async (_req, _params, _url, ctx) => free.quota(free.adminOrg(ctx)));
route('PUT', '/api/admin/free-quota', async (req, _params, _url, ctx) => {
  free.adminOrg(ctx);
  return free.updatePolicy(ctx, await readBody(req, 4096));
});
const SETTING_KEYS = ['judge_enabled', 'judge_model', 'assistant_model', 'auto_summary', 'slack_webhook_url', 'webhook_url', 'app_url', 'linear_team', 'linear_api_key', 'web_search_provider'];
route('GET', '/api/settings', async () => {
  const out = {};
  for (const k of SETTING_KEYS) out[k] = (await db.getSetting(k));
  out.linear_api_key = out.linear_api_key ? keyHint(out.linear_api_key) : null;
  out.judge_model ||= (await or.aiModel('judge'));
  out.assistant_model ||= (await or.aiModel('assistant'));
  // The saved choice, and the engine runs actually use (Tavily needs TAVILY_API_KEY on the server).
  out.web_search_provider ||= 'openrouter';
  out.web_search_engine = await tavily.webSearchEngine();
  out.tavily_available = tavily.available();
  out.autostart = auto.autostartStatus();
  return out;
});
route('PUT', '/api/settings', async (req) => {
  const b = await readBody(req);
  if ('judge_model' in b || 'assistant_model' in b) {
    let catalog = [];
    try { catalog = await or.getCatalog(); } catch {} // offline: accept as-is
    for (const k of ['judge_model', 'assistant_model']) if (k in b) b[k] = MO.assertKnownModel(b[k], catalog);
  }
  if ('web_search_provider' in b) {
    if (b.web_search_provider === null) b.web_search_provider = 'openrouter';
    if (!tavily.ENGINES.includes(b.web_search_provider)) throw err(400, `Web search must be one of: ${tavily.ENGINES.join(', ')}`);
    if (b.web_search_provider === 'tavily' && !tavily.available()) throw err(400, 'Tavily needs TAVILY_API_KEY set on the server.');
  }
  for (const k of SETTING_KEYS) if (k in b) {
    if (k === 'linear_api_key' && typeof b[k] === 'string' && b[k].includes('…')) continue; // masked echo
    await db.setSetting(k, b[k] === null ? null : String(b[k]));
  }
  return { ok: true };
});
route('POST', '/api/settings/test-webhook', async () => {
  await auto.postWebhook((await db.getSetting('slack_webhook_url')), { text: '*MentionMoth* — test alert ✅' });
  await auto.postWebhook((await db.getSetting('webhook_url')), { test: true, title: 'MentionMoth test alert' });
  return { ok: true };
});
route('PUT', '/api/settings/autostart', async (req) => await auto.setAutostart(!!(await readBody(req)).enabled));

// Per-project key overrides (OpenRouter + Linear). Empty string clears and falls back to the global setting.
route('GET', '/api/projects/:id/keys', async (req, { id }) => {
  const p = await getProject(id);
  const k = await or.getKey(id);
  return {
    openrouter: free.configuredOrg()
      ? { source: k.source, hint: null, own: false, organization_only: true }
      : { source: k.source, hint: keyHint(k.key), own: !!p.openrouter_api_key, info: k.key ? await or.keyInfo(k.key) : null },
    linear: { own: !!p.linear_api_key, hint: keyHint(p.linear_api_key), team: p.linear_team || '', global_team: (await db.getSetting('linear_team')) || '', global_set: !!(await db.getSetting('linear_api_key')) },
  };
});
route('PUT', '/api/projects/:id/keys', async (req, { id }, _url, ctx) => {
  const b = await readBody(req);
  await getProject(id);
  if ('openrouter_api_key' in b) {
    if (free.configuredOrg()) throw err(403, 'Manage the organization OpenRouter key in app Settings.');
    const key = String(b.openrouter_api_key || '').trim();
    if (key) {
      const info = await or.keyInfo(key);
      if (info?.error && /401|403/.test(info.error)) throw err(400, 'OpenRouter rejected that key — check it and try again');
    }
    b.openrouter_api_key = key || null;
  }
  await db.tx(async () => {
    const current = await ProjectAccess.requireProjectResource(ctx, 'projects', id, { lock: true });
    if (current && current.owned_organization_id !== ctx.authorizedProject?.owned_organization_id) {
      throw err(409, 'The project moved. Reload before changing its integrations.');
    }
    if ('openrouter_api_key' in b) await db.prepare('UPDATE projects SET openrouter_api_key=? WHERE id=?').run(b.openrouter_api_key, id);
    if ('linear_api_key' in b) await db.prepare('UPDATE projects SET linear_api_key=? WHERE id=?').run(String(b.linear_api_key || '').trim() || null, id);
    if ('linear_team' in b) await db.prepare('UPDATE projects SET linear_team=? WHERE id=?').run(String(b.linear_team || '').trim() || null, id);
  });
  return { ok: true };
});

// --- notifications ---
route('GET', '/api/notifications', (_req, _params, _url, ctx) =>
  notifications(ctx, 'SELECT n.* FROM notifications n WHERE /* scope */ ORDER BY seq DESC LIMIT 100'));
route('POST', '/api/notifications/read', async (_req, _params, _url, ctx) => {
  const { filter, args } = await ProjectAccess.notificationScope(ctx, 'n');
  await db.prepare(`UPDATE notifications n SET read=1 WHERE read=0 AND ${filter}`).run(...args);
  return { ok: true };
});

// --- home ---
route('GET', '/api/health', () => ({ ok: true }));
route('GET', '/api/home', async (_req, _params, url, ctx) => ({
  projects: await R.home({ ...await ProjectAccess.collectionScope(ctx, 'p'), ids: homeIds(url) }),
  unread: (await notifications(ctx, 'SELECT COUNT(*) n FROM notifications n WHERE read=0 AND /* scope */'))[0].n,
}));

// ?ids=prj_a,prj_b narrows the authorized projects to an organization's dashboard.
function homeIds(url) {
  const raw = url?.searchParams?.get('ids');
  if (raw == null) return null;
  return [...new Set(raw.split(',').map((x) => x.trim()).filter((x) => /^[A-Za-z0-9_-]{1,64}$/.test(x)))].slice(0, 200);
}

// --- projects ---
// Your order (drag in the sidebar), then name. Archived projects come last and the sidebar leaves them out.
route('GET', '/api/projects', async (_req, _params, _url, ctx) => {
  const { filter, args } = await ProjectAccess.collectionScope(ctx, 'p');
  return (await db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM questions q WHERE q.project_id=p.id) question_count
    FROM projects p WHERE ${filter} ORDER BY (p.archived_at IS NOT NULL), p.position NULLS LAST, p.seq`).all(...args)).map(R.projectOut);
});
route('POST', '/api/projects/:id/transfer', async (req, { id }, _url, ctx) =>
  handleProjectTransfer(req, await ctx.projectUserId?.(), id));
route('GET', '/api/projects/:id/icon', async (_req, { id }, url) => {
  const project = await getProject(id);
  const icon = project.target_domain && url.searchParams.get('site') === project.target_domain
    ? await require('./projectIcon').projectIcon(project.target_domain) : null;
  return new Response(icon?.body ?? null, {
    status: icon ? 200 : 404,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      ...(icon ? { 'Content-Type': icon.type } : {}),
    },
  });
});
route('PUT', '/api/projects/order', async (req, _params, _url, ctx) => {
  const ids = ((await readBody(req)).ids || []).map((x) => String(x || '')).filter(Boolean);
  if (!ids.length) throw err(400, 'Send the project ids in their new order');
  await db.tx(async () => {
    for (const id of [...new Set(ids)].sort()) await ProjectAccess.requireProjectResource(ctx, 'projects', id, { lock: true });
    for (let i = 0; i < ids.length; i++) await db.prepare('UPDATE projects SET position=? WHERE id=?').run(i, ids[i]);
  });
  return { ok: true };
});
route('POST', '/api/projects/:id/archive', async (req, { id }) => {
  await getProject(id);
  await db.prepare('UPDATE projects SET archived_at=now() WHERE id=? AND archived_at IS NULL').run(id);
  return R.projectOut(await getProject(id));
});
route('POST', '/api/projects/:id/unarchive', async (req, { id }) => {
  await getProject(id);
  // Archived projects already count toward capacity; restoring does not use a new slot.
  await db.prepare('UPDATE projects SET archived_at=NULL, position=(SELECT COALESCE(MAX(position),-1)+1 FROM projects WHERE archived_at IS NULL) WHERE id=?').run(id);
  return R.projectOut(await getProject(id));
});
function writeProject(b, p = {}) {
  const val = (k, f) => (k in b ? f(b[k]) : p[k]);
  return {
    name: String(val('name', (x) => x) || '').trim(), description: val('description', String) ?? '',
    brand_terms: 'brand_terms' in b ? JSON.stringify(cleanTerms(b.brand_terms)) : p.brand_terms ?? '[]',
    competitor_terms: 'competitor_terms' in b ? JSON.stringify(cleanCompetitors(b.competitor_terms)) : p.competitor_terms ?? '[]',
    system_prompt: val('system_prompt', String) ?? '', target_domain: (val('target_domain', String) ?? '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''),
    extra_domains: 'extra_domains' in b || 'target_domain' in b
      ? JSON.stringify(cleanDomains('extra_domains' in b ? b.extra_domains : J(p.extra_domains, []), val('target_domain', String) ?? ''))
      : p.extra_domains ?? '[]',
    facts: val('facts', String) ?? '', exclude_terms: 'exclude_terms' in b ? JSON.stringify(cleanTerms(b.exclude_terms)) : p.exclude_terms ?? '[]',
    personas: 'personas' in b ? JSON.stringify((b.personas || []).filter((x) => x?.name?.trim()).map((x) => ({ name: x.name.trim(), prompt: String(x.prompt || '').trim() }))) : p.personas ?? '[]',
    schedule: 'schedule' in b ? JSON.stringify(b.schedule || {}) : p.schedule ?? '{}',
    alerts: 'alerts' in b ? JSON.stringify(b.alerts || {}) : p.alerts ?? '{}',
    budget_run: 'budget_run' in b ? Number(b.budget_run) || 0 : p.budget_run ?? 0,
    budget_month: 'budget_month' in b ? Number(b.budget_month) || 0 : p.budget_month ?? 0,
  };
}
const PCOLS = ['name', 'description', 'brand_terms', 'competitor_terms', 'system_prompt', 'target_domain', 'extra_domains', 'facts', 'exclude_terms', 'personas', 'schedule', 'alerts', 'budget_run', 'budget_month'];
// New-project form: draft name, description, brand terms, competitors and facts from a domain.
route('POST', '/api/ai/project-autofill', async (req) => await autofill.autofillProject((await readBody(req)).domain));
route('GET', '/api/project-organizations', (_req, _params, _url, ctx) => listProjectOrganizations(ctx));
route('POST', '/api/projects', async (req, _params, _url, ctx) => {
  const b = await readBody(req);
  if (typeof b.name !== 'string' || !b.name.trim()) throw err(400, 'Name is required');
  if (!b.brand_terms?.length) b.brand_terms = [b.name];
  const v = writeProject(b);
  return db.tx(async () => {
    const org = await projectOrganization(ctx, b.organizationId);
    if (!ctx.localProjectAccess) await enforceProjectCapacity(org);
    const id = (await db.prepare(`INSERT INTO projects (owned_organization_id,${PCOLS.join(',')}) VALUES (?,${PCOLS.map(() => '?').join(',')})`).run(org, ...PCOLS.map((k) => v[k]))).lastInsertRowid;
    return R.projectOut((await getProject(id)));
  });
});
route('PUT', '/api/projects/:id', async (req, { id }) => {
  const b = await readBody(req);
  const p = await getProject(id);
  const v = writeProject(b, p);
  await db.prepare(`UPDATE projects SET ${PCOLS.map((k) => `${k}=?`).join(',')} WHERE id=?`).run(...PCOLS.map((k) => v[k]), id);
  const rescored = ['brand_terms', 'competitor_terms', 'exclude_terms', 'target_domain', 'extra_domains'].some((k) => k in b) ? (await runner.reanalyzeProject(id)) : 0;
  return { ...R.projectOut((await getProject(id))), rescored, next_run_at: auto.nextRunAt(J((await getProject(id)).schedule, {})) };
});
route('DELETE', '/api/projects/:id', async (req, { id }) => { await db.prepare('DELETE FROM projects WHERE id=?').run(id); return { ok: true }; });
// Templates (#48): duplicate, export, import
route('POST', '/api/projects/:id/duplicate', async (req, { id }, _url, ctx) => {
  const b = await readBody(req);
  return db.tx(async () => {
    const p = await db.prepare('SELECT id,name,owned_organization_id FROM projects WHERE id=? FOR SHARE').get(id);
    if (!p) throw err(404, 'Project not found');
    if (!p.owned_organization_id && !ctx.localProjectAccess) throw err(409, 'Ask an admin to assign this project to an organization first.');
    const org = await projectOrganization(ctx, p.owned_organization_id);
    if (!ctx.localProjectAccess) await enforceProjectCapacity(org);
    const newId = (await db.prepare(`INSERT INTO projects (owned_organization_id,${PCOLS.join(',')}) SELECT ?,${PCOLS.map((k) => (k === 'name' ? '?' : k)).join(',')} FROM projects WHERE id=?`)
      .run(org, b.name || `${p.name} (copy)`, id)).lastInsertRowid;
    if (b.include_questions !== false) {
      await db.prepare(`INSERT INTO questions (project_id, text, tags, active, target_url, ignored) SELECT ?, text, tags, active, target_url, ignored FROM questions WHERE project_id=? AND parent_id IS NULL`).run(newId, id);
    }
    return R.projectOut((await getProject(newId)));
  });
});
route('GET', '/api/projects/:id/export.json', async (req, { id }) => {
  const p = R.projectOut((await getProject(id)));
  const questions = await db.prepare('SELECT text, tags, active, target_url, ignored FROM questions WHERE project_id=? AND parent_id IS NULL ORDER BY seq').all(id);
  const { id: _i, owned_organization_id: _org, created_at, last_scheduled_at, ...rest } = p;
  return { __raw: JSON.stringify({ format: 'ai-question-tracker/project@1', project: rest, questions }, null, 2), __type: 'application/json', __file: `${p.name}.project.json` };
});
route('POST', '/api/projects/import', async (req, _params, _url, ctx) => {
  const b = await readBody(req);
  const src = b.project || b;
  if (typeof src?.name !== 'string' || !src.name.trim()) throw err(400, 'Not a project export');
  const v = writeProject({ ...src, name: b.name || src.name });
  return db.tx(async () => {
    let choice = b.organizationId;
    if (b.sourceProjectId) {
      await ProjectAccess.requireProjectResource(ctx, 'projects', b.sourceProjectId, { lock: true });
      const source = await db.prepare('SELECT owned_organization_id FROM projects WHERE id=? FOR SHARE').get(b.sourceProjectId);
      if (!source) throw err(404, 'Project not found');
      if (!source.owned_organization_id && !ctx.localProjectAccess) throw err(409, 'Ask an admin to assign this project to an organization first.');
      choice = source.owned_organization_id;
    }
    const org = await projectOrganization(ctx, choice);
    if (!ctx.localProjectAccess) await enforceProjectCapacity(org);
    const id = (await db.prepare(`INSERT INTO projects (owned_organization_id,${PCOLS.join(',')}) VALUES (?,${PCOLS.map(() => '?').join(',')})`).run(org, ...PCOLS.map((k) => v[k]))).lastInsertRowid;
    const ins = db.prepare('INSERT INTO questions (project_id, text, tags, active, target_url, ignored) VALUES (?,?,?,?,?,?)');
    for (const q of b.questions || []) if (q.text) await ins.run(id, q.text, q.tags || '', q.active === 0 ? 0 : 1, q.target_url || '', q.ignored ? 1 : 0);
    return R.projectOut((await getProject(id)));
  });
});

// --- reports (#1–#15) ---
route('GET', '/api/projects/:id/summary', async (req, { id }, url) => {
  const s = await R.summary(id, filters(url));
  return { ...s, next_run_at: auto.nextRunAt(s.project.schedule), month_spend: (await runner.monthSpend(id)) };
});
route('GET', '/api/projects/:id/reports/diff', async (req, { id }, url) => {
  const runs = await db.prepare(`SELECT id, settings FROM runs WHERE project_id=? AND status IN ('done','cancelled','interrupted') ORDER BY seq DESC`).all(id);
  // Runs are newest first: default to the latest run (b) against the one before it (a).
  const b = url.searchParams.get('b') || runs[0]?.id;
  const a = url.searchParams.get('a') || runs[runs.findIndex((r) => r.id === b) + 1]?.id;
  const left = runs.find((r) => r.id === a), right = runs.find((r) => r.id === b);
  if (!left || !right) return { empty: true };
  const pair = J(left.settings, {}).searchComparison;
  const paired = !!pair && pair.offRunId === a && pair.onRunId === b;
  return await R.diff(id, a, b, { ...filters(url), persona: url.searchParams.get('persona') ?? '*', paired });
});
const simple = { gaps: R.gaps, 'by-tag': R.byTag, positions: R.positions, 'web-compare': R.webCompare, citations: R.citations, framing: R.framing,
  accuracy: R.accuracy, discovery: R.discovery, 'competitor-trend': R.competitorTrend, heatmap: R.heatmap };
for (const [name, fn] of Object.entries(simple)) route('GET', `/api/projects/:id/reports/${name}`, (req, { id }, url) => fn(id, filters(url)));
route('GET', '/api/projects/:id/reports/cost', async (_req, { id }, _url, ctx) => {
  if (!ctx.admin) throw err(403, 'Provider cost reports are for platform admins.');
  const project = await getProject(id);
  return { ...(await R.cost(id)), month_spend: await runner.monthSpend(id),
    budget: { run: project.budget_run, month: project.budget_month } };
});
route('GET', '/api/projects/:id/reports/head-to-head', async (req, { id }, url) => await R.headToHead(id, url.searchParams.get('competitor') || '', filters(url)));
route('GET', '/api/projects/:id/reports/digest', async (req, { id }, url) => await R.digest(id, Number(url.searchParams.get('days') || 7)));
// A public answer link is explicit and scoped to a single project/answer pair.
route('GET', '/api/projects/:id/answers/:rid/share', (_req, { id, rid }, _u, ctx) => require('./answerShares').status(id, rid, ctx));
route('POST', '/api/projects/:id/answers/:rid/share', async (req, { id, rid }, _u, ctx) =>
  require('./answerShares').publish(id, rid, await readBody(req, 2048), ctx));
route('PATCH', '/api/projects/:id/answers/:rid/share', async (req, { id, rid }, _u, ctx) =>
  require('./answerShares').updateProjectContext(id, rid, await readBody(req, 2048), ctx));
route('DELETE', '/api/projects/:id/answers/:rid/share', async (req, { id, rid }, _u, ctx) =>
  require('./answerShares').revoke(id, rid, (await readBody(req, 2048))?.token, ctx));

// Shareable report (lib/shares.js): the report itself, and the public links to it.
route('GET', '/api/projects/:id/report', async (req, { id }) => { await getProject(id); return require('./shares').reportData(id); });
route('GET', '/api/projects/:id/shares', async (req, { id }) => { await getProject(id); return require('./shares').list(id); });
route('POST', '/api/projects/:id/shares', async (req, { id }, _u, ctx) => require('./shares').create(id, await readBody(req), ctx?.email));
route('DELETE', '/api/projects/:id/shares/:sid', async (req, { id, sid }) => require('./shares').revoke(id, sid));
route('GET', '/api/projects/:id/reports/competitor-history', async (_req, { id }, url, ctx) => ({
  ...await require('./competitorHistory').history(id, { range: url.searchParams.get('days') || '90', selected: url.searchParams.get('competitor') }),
  can_research_logos: !!(ctx.admin || ctx.orgAdmin),
}));
route('GET', '/api/projects/:id/competitors/:name', async (req, { id, name }, url) => await R.competitorProfile(id, name, filters(url)));

// --- questions ---
route('GET', '/api/projects/:id/questions', async (req, { id }) => await db.prepare('SELECT q.* FROM questions q LEFT JOIN questions pq ON pq.id = q.parent_id WHERE q.project_id=? ORDER BY COALESCE(pq.seq, q.seq), q.seq').all(id));
route('POST', '/api/projects/:id/questions', async (req, { id }) => {
  const b = await readBody(req);
  const items = b.items || (b.texts || [b.text]).map((text) => ({ text, tags: b.tags, target_url: b.target_url }));
  const ins = db.prepare('INSERT INTO questions (project_id, text, tags, target_url) VALUES (?,?,?,?)');
  let added = 0;
  for (const it of items) { const t = String(it?.text || '').trim(); if (t) { await ins.run(id, t, it.tags || '', it.target_url || ''); added++; } }
  if (!added) throw err(400, 'Question text is required');
  return { added };
});
route('PUT', '/api/questions/:id', async (req, { id }) => {
  const b = await readBody(req);
  const q = await db.prepare('SELECT * FROM questions WHERE id=?').get(id);
  if (!q) throw err(404, 'Not found');
  await db.prepare('UPDATE questions SET text=?, tags=?, active=?, target_url=?, ignored=? WHERE id=?').run(b.text ?? q.text, b.tags ?? q.tags,
    b.active === undefined ? q.active : (b.active ? 1 : 0), b.target_url ?? q.target_url, b.ignored === undefined ? q.ignored : (b.ignored ? 1 : 0), id);
  return await db.prepare('SELECT * FROM questions WHERE id=?').get(id);
});
route('POST', '/api/questions/bulk', async (req, _params, _url, ctx) => db.tx(async () => {
  const b = await readBody(req);
  const ids = (b.ids || []).map(String);
  // Validate every row before changing any, in stable project order.
  const targets = new Map();
  for (const id of new Set(ids)) {
    const project = await ProjectAccess.requireProjectResource(ctx, 'questions', id);
    if (project) targets.set(id, project.id);
  }
  for (const [id] of [...targets].sort((a, b) => a[1].localeCompare(b[1]))) {
    await ProjectAccess.requireProjectResource(ctx, 'questions', id, { lock: true });
  }
  if (b.action === 'delete') { for (const i of ids) await db.prepare('DELETE FROM questions WHERE id=?').run(i); }
  else if (b.action === 'activate' || b.action === 'deactivate') { for (const i of ids) await db.prepare('UPDATE questions SET active=? WHERE id=?').run(b.action === 'activate' ? 1 : 0, i); }
  else if (b.action === 'ignore' || b.action === 'unignore') { for (const i of ids) await db.prepare('UPDATE questions SET ignored=? WHERE id=?').run(b.action === 'ignore' ? 1 : 0, i); }
  else if (b.action === 'tag') { for (const i of ids) { const q = await db.prepare('SELECT tags FROM questions WHERE id=?').get(i); if (q) await db.prepare('UPDATE questions SET tags=? WHERE id=?').run(cleanTerms([...q.tags.split(','), ...String(b.tag || '').split(',')]).join(', '), i); } }
  else throw err(400, 'Unknown action');
  return { ok: true, count: ids.length };
}));
route('DELETE', '/api/questions/:id', async (req, { id }) => { await db.prepare('DELETE FROM questions WHERE id=?').run(id); return { ok: true }; });
route('GET', '/api/questions/:id', async (req, { id }) => await R.questionDetail(id));
route('GET', '/api/projects/:id/questions.csv', async (req, { id }) => {
  const rows = await db.prepare('SELECT text, tags, target_url, active, ignored FROM questions WHERE project_id=? AND parent_id IS NULL ORDER BY seq').all(id);
  return { __raw: ['text,tags,target_url,active,ignored', ...rows.map((r) => [r.text, r.tags, r.target_url, r.active, r.ignored].map(csvCell).join(','))].join('\n'), __type: 'text/csv; charset=utf-8', __file: 'questions.csv' };
});
route('POST', '/api/projects/:id/questions/import', async (req, { id }) => {
  const b = await readBody(req);
  const rows = parseCsv(b.csv || b.__text || '');
  if (!rows.length) throw err(400, 'Empty CSV');
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const hasHeader = header.includes('text') || header.includes('question');
  const col = (name, fallback) => { const i = header.indexOf(name); return hasHeader ? i : fallback; };
  const ti = hasHeader ? (col('text') >= 0 ? col('text') : col('question')) : 0, gi = col('tags', 1), ui = col('target_url', 2), ai_ = col('active', -1), ii = col('ignored', -1);
  const existing = new Set((await db.prepare('SELECT text FROM questions WHERE project_id=?').all(id)).map((q) => q.text.trim().toLowerCase()));
  const ins = db.prepare('INSERT INTO questions (project_id, text, tags, target_url, active, ignored) VALUES (?,?,?,?,?,?)');
  let added = 0, skipped = 0;
  for (const r of rows.slice(hasHeader ? 1 : 0)) {
    const text = (r[ti] || '').trim();
    if (!text || existing.has(text.toLowerCase())) { skipped++; continue; }
    await ins.run(id, text, (r[gi] || '').trim(), (r[ui] || '').trim(), ai_ >= 0 && r[ai_] === '0' ? 0 : 1, ii >= 0 && r[ii] === '1' ? 1 : 0);
    existing.add(text.toLowerCase()); added++;
  }
  return { added, skipped };
});

// --- models ---
route('GET', '/api/catalog', async (req, params, url) => {
  const models = await or.getCatalog(url.searchParams.get('refresh') === '1');
  const popular = or.pickPopular(models);
  const MS = require('./modelSets');
  return { models, popular: popular.map((m) => m.id), latest: or.latestSet(models), new_models: (await or.newModels(models)).slice(0, 40),
    sets: MS.curatedSets(models, popular).map(({ models: _m, ...s }) => s), companies: MS.companies(models) };
});
// Past answers per model (tokens, cost) and how many questions a full run asks, for the Models page estimates.
route('GET', '/api/models/usage', async () => ({
  ...(await runner.modelUsage()),
  active_questions: (await db.prepare(`SELECT COUNT(*)::int n FROM questions q JOIN projects p ON p.id=q.project_id WHERE q.active=1 AND q.ignored=0`).get()).n,
}));
route('POST', '/api/catalog/ack', async () => { await or.acknowledgeNew(); return { ok: true }; });
// Settings → AI features model pickers
route('GET', '/api/ai-model-options', async () => {
  const current = [(await or.aiModel('judge')), (await or.aiModel('assistant'))];
  let catalog = [], error = null;
  try { catalog = await or.getCatalog(); } catch (e) { error = e.message; }
  return { groups: MO.modelOptions(catalog, { current }), judge_model: current[0], assistant_model: current[1], error };
});
route('GET', '/api/models', async () => await db.prepare('SELECT * FROM tracked_models ORDER BY id').all());
route('PUT', '/api/models', async (req) => {
  const b = await readBody(req);
  const list = (b.models || []).filter((m) => m.id);
  const prevModes = Object.fromEntries((await db.prepare('SELECT id, web_mode FROM tracked_models').all()).map((m) => [m.id, m.web_mode]));
  await db.tx(async () => {
    await db.prepare('DELETE FROM tracked_models').run();
    const ins = db.prepare('INSERT INTO tracked_models (id, name, prompt_price, completion_price, enabled, web_mode) VALUES (?,?,?,?,?,?)');
    for (const m of list) {
      const mode = m.web_mode || prevModes[m.id] || (/^~?perplexity\//.test(m.id) || m.id === 'auto:perplexity' ? 'native' : 'tool');
      await ins.run(m.id, m.name || m.id, Number(m.prompt_price || 0), Number(m.completion_price || 0), m.enabled === false ? 0 : 1, mode);
    }
  });
  return await db.prepare('SELECT * FROM tracked_models ORDER BY id').all();
});
route('PATCH', '/api/models/:id', async (req, { id }) => {
  const b = await readBody(req);
  const m = await db.prepare('SELECT * FROM tracked_models WHERE id=?').get(id);
  if (!m) throw err(404, 'Not tracked');
  await db.prepare('UPDATE tracked_models SET web_mode=?, enabled=? WHERE id=?').run(b.web_mode ?? m.web_mode, b.enabled === undefined ? m.enabled : (b.enabled ? 1 : 0), id);
  return await db.prepare('SELECT * FROM tracked_models WHERE id=?').get(id);
});

// --- runs ---
const searchMode = (b) => {
  const mode = b.search_mode ?? (b.web_search ? 'on' : 'off');
  if (!['off', 'on', 'both'].includes(mode)) throw err(400, 'Choose no web search, web search, or both.');
  return mode;
};
const runOpts = (b) => ({
  questionIds: b.question_ids?.map(String), modelIds: b.model_ids, tags: b.tags, gapsOnly: !!b.gaps_only, personas: b.personas,
  samples: b.samples, temperature: b.temperature === '' ? null : b.temperature, maxTokens: b.max_tokens, webSearch: searchMode(b) === 'on', force: !!b.force,
});
route('POST', '/api/projects/:id/runs/estimate', async (req, { id }, _url, ctx) => {
  const b = await readBody(req);
  const opts = runOpts(b);
  const est = searchMode(b) === 'both' ? await runner.estimateComparison(id, opts) : await runner.estimate(id, opts);
  const p = await getProject(id);
  const spend = await runner.monthSpend(id);
  const caps = {
    exceeds_run_cap: p.budget_run > 0 && (est.breakdown || [est]).some((run) => run.cost > p.budget_run),
    exceeds_month_cap: p.budget_month > 0 && spend + est.cost > p.budget_month,
  };
  if (ctx.admin) return { ...est, ...caps, month_spend: spend, budget_run: p.budget_run, budget_month: p.budget_month };
  // Include only the fields the customer needs. Cost and its inputs stay on the server.
  const memberQuote = ({ calls, questions, models, personas, samples, tokens, estimated_check_credits, estimated_credit_breakdown, mode }) =>
    ({ calls, questions, models, personas, samples, tokens, estimated_check_credits, estimated_credit_breakdown, mode });
  return {
    ...memberQuote(est), ...caps, skipped_models: est.skipped_models,
    ...(est.breakdown && { breakdown: est.breakdown.map(memberQuote) }),
  };
});
route('POST', '/api/projects/:id/runs', async (req, { id }, _url, ctx) => {
  if (free.configuredOrg()) free.requireOrg(ctx);
  const b = await readBody(req);
  const opts = { ...runOpts(b), trigger: 'manual', requestKey: req.headers.get('idempotency-key'),
    expectedOrganizationId: ctx.authorizedProject?.owned_organization_id };
  if (searchMode(b) === 'both') {
    const { runs, replayed } = await runner.startComparison(id, opts);
    return { runs: runs.map((r) => ({ mode: r.mode, run_id: r.runId, run_number: r.number, total: r.total })),
      total: runs.reduce((sum, r) => sum + r.total, 0), replayed: !!replayed };
  }
  const { runId, number, total, replayed } = await runner.startRun(id, opts);
  return { run_id: runId, run_number: number, total, replayed: !!replayed };
});
route('GET', '/api/projects/:id/runs', async (req, { id }) => (await staleSweep(), await db.prepare('SELECT * FROM runs WHERE project_id=? ORDER BY seq DESC LIMIT 300').all(id)).map((r) => ({ ...r, settings: J(r.settings, {}) })));
route('GET', '/api/runs/:id', async (req, { id }) => {
  await staleSweep();
  const run = await db.prepare('SELECT * FROM runs WHERE id=?').get(id);
  if (!run) throw err(404, 'Not found');
  const names = Object.fromEntries((await db.prepare('SELECT id, name FROM tracked_models').all()).map((m) => [m.id, m.name]));
  const responses = (await db.prepare(`SELECT r.id, r.question_id, q.text question, r.model_id, r.status, r.error, r.brand_mentioned, r.brand_position,
    r.competitors, r.cost, r.judge_cost, r.latency_ms, r.persona, r.sample_idx, r.resolved_model, r.sentiment, r.recommended, r.inaccurate, r.brand_cited
    FROM responses r JOIN questions q ON q.id=r.question_id WHERE r.run_id=? ORDER BY r.seq`).all(id))
    .map((r) => ({ ...r, competitors: J(r.competitors, []), model: names[r.model_id] || r.model_id }));
  return { run: { ...run, settings: J(run.settings, {}) }, responses };
});
route('GET', '/api/runs/:id/competitors', async (_req, { id }) => require('./competitorHistory').forRun(id));
route('POST', '/api/runs/:id/cancel', async (req, { id }) => { await runner.cancelRun(id); return { ok: true }; });
// Ask one failed answer again, in place, even while the rest of its run is still going.
// Competitors in one answer (AI), then add the ones you pick to its project.
route('POST', '/api/responses/:id/ai/competitors', async (req, { id }) => require('./competitors').fromAnswer(id));
route('POST', '/api/projects/:id/competitors', async (req, { id }) => {
  const b = await readBody(req);
  if (!Array.isArray(b.competitors) || !b.competitors.length) throw err(400, 'Pick at least one competitor');
  return require('./competitors').addToProject(id, b.competitors);
});
route('POST', '/api/responses/:id/retry', async (req, { id }, _url, ctx) => {
  const r = await db.prepare('SELECT run_id, status FROM responses WHERE id=?').get(id);
  if (!r) throw err(404, 'Answer not found');
  if (r.status !== 'error') throw err(400, r.status === 'pending' ? 'This answer is already being asked' : 'Only failed answers can be retried');
  const out = await runner.retryResponses(r.run_id, [id], ctx.authorizedProject?.owned_organization_id);
  return { run_id: out.runId, response_id: id, retrying: out.retrying, engine: out.engine };
});
route('POST', '/api/runs/:id/retry', async (req, { id }, _url, ctx) => { const r = await runner.retryFailed(id, ctx.authorizedProject?.owned_organization_id); return { run_id: r.runId, retrying: r.retrying, engine: r.engine }; });
route('POST', '/api/runs/:id/summary', async (req, { id }) => ({ summary: await ai.runSummary(id) }));

// --- responses ---
route('GET', '/api/responses/:id', async (req, { id }) => {
  const r = await db.prepare(`SELECT r.*, q.text question, q.target_url, ru.web_search, ru.number run_number FROM responses r JOIN questions q ON q.id=r.question_id JOIN runs ru ON ru.id=r.run_id WHERE r.id=?`).get(id);
  if (!r) throw err(404, 'Not found');
  const siblings = await db.prepare(`SELECT id, sample_idx, persona, brand_mentioned FROM responses WHERE run_id=? AND question_id=? AND model_id=? ORDER BY sample_idx`).all(r.run_id, r.question_id, r.model_id);
  const previous = await db.prepare(`SELECT x.id, x.run_id, ru.number run_number, x.created_at FROM responses x JOIN runs ru ON ru.id=x.run_id WHERE x.question_id=? AND x.model_id=? AND x.status='ok' AND x.seq < (SELECT seq FROM responses WHERE id=?) AND x.persona=? ORDER BY x.seq DESC LIMIT 20`).all(r.question_id, r.model_id, r.id, r.persona);
  const runModels = await runner.modelRows(r);
  const currentModel = runModels.find((row) => row.id === r.id);
  return { ...r, model: currentModel?.model || r.model_id, supplemental: !!currentModel?.supplemental,
    competitors: J(r.competitors, []), citations: J(r.citations, []), judge: J(r.judge, null), answer_urls: J(r.answer_urls, []),
    tools_mentioned: J(r.tools_mentioned, []), project: R.projectOut((await getProject(r.project_id))), siblings, previous, run_models: runModels };
});
route('GET', '/api/responses/:id/model-options', async (_req, { id }, _url, ctx) => {
  if (free.configuredOrg()) free.requireOrg(ctx);
  return { groups: await runner.additionalModelOptions(id) };
});
route('POST', '/api/responses/:id/models', async (req, { id }, _url, ctx) => {
  if (free.configuredOrg()) free.requireOrg(ctx);
  const b = await readBody(req, 2048);
  const result = await runner.askAdditionalModel(id, b?.model_id, ctx.authorizedProject?.owned_organization_id);
  return { response_id: result.responseId, existing: result.existing };
});
route('POST', '/api/responses/:id/judge', async (req, { id }) => ({ judge: await judge.judgeResponse(id) }));

// --- AI scoring jobs (#25) ---
route('POST', '/api/projects/:id/judge', async (req, { id }) => await judge.rejudgeProject(id, { onlyUnjudged: !(await readBody(req)).all }));
route('GET', '/api/projects/:id/judge', async (req, { id }) => await judge.judgeStatus(id));

// --- AI features (#26–#35) ---
route('POST', '/api/projects/:id/ai/suggest-field', async (req, { id }) => { await getProject(id); const b = await readBody(req); return await require('./fieldSuggest').suggestField(id, String(b.field || ''), b.draft || {}); });
route('POST', '/api/projects/:id/ai/suggest-questions', async (req, { id }) => { const b = await readBody(req); return await ai.suggestQuestions(id, Math.min(30, Number(b.count) || 15), b.focus || ''); });
route('POST', '/api/questions/:id/ai/variants', async (req, { id }) => await ai.variants(id, Math.min(5, Number((await readBody(req)).count) || 3)));
route('POST', '/api/questions/:id/ai/brief', async (req, { id }) => await ai.brief(id));
route('POST', '/api/projects/:id/ai/why-not-us', async (req, { id }) => await ai.whyNotUs(id, (await readBody(req)).question_id || null));
route('GET', '/api/projects/:id/insights', async (req, { id }, url) => await db.prepare(`SELECT * FROM insights WHERE project_id=? ${url.searchParams.get('kind') ? 'AND kind=?' : ''} ORDER BY seq DESC LIMIT 50`)
  .all(...[id, url.searchParams.get('kind')].filter((x) => x != null)));
route('POST', '/api/projects/:id/ai/chat', async (req, { id }) => await ai.chat(id, (await readBody(req)).messages || []));
route('POST', '/api/projects/:id/ai/actions', async (req, { id }) => await ai.generateActions(id));
route('GET', '/api/projects/:id/actions', async (req, { id }) => await actions.list(id));
route('POST', '/api/projects/:id/actions', async (req, { id }) => { await getProject(id); return await actions.create(id, await readBody(req)); });
route('GET', '/api/actions/:id', async (req, { id }) => await actions.get(id));
route('PUT', '/api/actions/:id', async (req, { id }) => await actions.update(id, await readBody(req)));
route('DELETE', '/api/actions/:id', async (req, { id }) => { await actions.remove(id); return { ok: true }; });
route('POST', '/api/actions/:id/notes', async (req, { id }) => await actions.addNote(id, (await readBody(req)).body));
route('DELETE', '/api/action-notes/:id', async (req, { id }) => { await actions.deleteNote(id); return { ok: true }; });

// --- exports ---
route('GET', '/api/projects/:id/export.csv', async (_req, { id }, _url, ctx) => {
  const rows = await db.prepare(`SELECT r.created_at, r.run_id, q.text question, q.tags, r.model_id, r.resolved_model, r.persona, r.sample_idx, r.status, r.brand_mentioned,
    r.brand_position, r.recommended, r.sentiment, r.brand_cited, r.inaccurate, r.competitors, r.prompt_tokens, r.completion_tokens, r.cost, r.judge_cost,
    r.latency_ms, r.generation_id, r.content, r.error FROM responses r JOIN questions q ON q.id=r.question_id WHERE r.project_id=? ORDER BY r.seq`).all(id);
  const cols = Object.keys(rows[0] || { created_at: 1 }).filter((key) => ctx.admin || !['cost', 'judge_cost'].includes(key));
  return { __raw: [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n'), __type: 'text/csv; charset=utf-8', __file: 'answers.csv' };
});

// --- /admin: people and admins (admins only) ---
const adminGuard = (ctx) => { if (!ctx?.admin) throw err(403, 'Admins only.'); };
// Default access (who may sign in without being added one by one); lib/accessPolicy.js.
route('GET', '/api/admin/access-policy', async (_r, _p, _u, ctx) => {
  adminGuard(ctx);
  const policy = await require('./accessPolicy').load({ fresh: true });
  return { ...policy, environment: require('./access').allowList() };
});
route('PUT', '/api/admin/access-policy', async (req, _p, _u, ctx) => { adminGuard(ctx); return require('./accessPolicy').save(await readBody(req)); });
route('GET', '/api/admin/users', async (_r, _p, _u, ctx) => {
  adminGuard(ctx);
  const [people, orgs] = await Promise.all([require('./members').list(), require('./memberOrganizations').organizationsByEmail()]);
  return people.map((m) => ({ ...m, organizations: orgs.get(m.email) || [] }));
});
route('GET', '/api/admin/users/:email', async (_r, { email }, _u, ctx) => { adminGuard(ctx); return require('./memberOrganizations').detail(email); });
route('PUT', '/api/admin/users/:email/organizations/:org', async (req, { email, org }, _u, ctx) => { adminGuard(ctx); return require('./memberOrganizations').setMembership(email, org, await readBody(req)); });
route('DELETE', '/api/admin/users/:email/organizations/:org', async (_r, { email, org }, _u, ctx) => { adminGuard(ctx); return require('./memberOrganizations').removeMembership(email, org); });
route('POST', '/api/admin/users', async (req, _p, _u, ctx) => { adminGuard(ctx); return require('./members').add(await readBody(req), ctx.email); });
route('PUT', '/api/admin/users/:email', async (req, { email }, _u, ctx) => { adminGuard(ctx); return require('./members').update(email, await readBody(req), ctx.email); });
route('DELETE', '/api/admin/users/:email', async (_r, { email }, _u, ctx) => { adminGuard(ctx); return require('./members').remove(email, ctx.email); });

// Links from before prefixed ids (#/p/1/runs/42): map each old number to its new id.
const LEGACY_TABLES = { p: 'projects', runs: 'runs', q: 'questions', a: 'responses', actions: 'actions' };
route('GET', '/api/legacy-path', async (req, _p, url) => {
  const parts = String(url.searchParams.get('path') || '').replace(/^#?\/?/, '').split('/');
  for (let i = 1; i < parts.length; i++) if (LEGACY_TABLES[parts[i - 1]] && /^\d+$/.test(parts[i])) parts[i] = await db.currentId(LEGACY_TABLES[parts[i - 1]], parts[i]);
  return { path: '#/' + parts.join('/') };
});

// --- live updates (Neon Realtime): seal a live query for the browser; see lib/realtime.js ---
route('POST', '/api/realtime/seal', async (req, _p, _u, ctx) => {
  const b = await readBody(req);
  const rt = require('./realtime');
  if (rt.TOPICS[b.topic]?.adminOnly) adminGuard(ctx);
  // Prefer the existing polling fallback if hosted membership cannot be verified.
  return rt.seal(String(b.topic || ''), b.id, ProjectAccess.scoped(ctx) ? await ProjectAccess.actor(ctx) : null);
});

// --- prompt-this-spot backend ---


// Prompt this spot is for admins only (owners in MM_ADMIN_EMAILS, admins flagged at /admin). Its "Send feedback" tool is off;
// the feedback endpoint stays for admins so the inbox's existing entries keep their links.
const adminOnly = (ctx) => { if (!ctx?.admin) throw err(403, 'Only admins can use Prompt this spot.'); };
route('POST', '/api/spot/screenshot', async (req, _p, _u, ctx) => { adminOnly(ctx); return spot.saveScreenshot((await readBody(req)).dataUrl, baseUrl(req)); });
route('POST', '/api/spot/feedback', async (req, _p, _u, ctx) => { adminOnly(ctx); return spot.saveFeedback(await readBody(req)); });
route('POST', '/api/spot/linear-issue', async (req, _p, _u, ctx) => { adminOnly(ctx); return spot.createLinearIssue(await readBody(req), baseUrl(req)); });
route('GET', '/api/feedback', async () => (await db.prepare('SELECT id, category, message, pathname, prompt_text, status, created_at, payload FROM feedback ORDER BY seq DESC LIMIT 200').all())
  .map((f) => ({ ...f, screenshots: (J(f.payload, {}).screenshots || []).map((s) => s.url || s).filter((u) => typeof u === 'string'), payload: undefined })));
route('PUT', '/api/feedback/:id', async (req, { id }) => { await db.prepare('UPDATE feedback SET status=? WHERE id=?').run((await readBody(req)).status || 'open', id); return { ok: true }; });

// ---------- dispatch ----------
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
/** @param {Request} req
 * @param {{admin: boolean, email?: string, orgId?: string, orgAdmin?: boolean, localProjectAccess?: boolean, projectUserId?: () => Promise<string|null>}} ctx
 */
async function dispatch(req, ctx = { admin: false, email: '' }) {
  const url = new URL(req.url);
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = r.re.exec(url.pathname);
    if (!m) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    try {
      const handle = async () => {
        const authorizedProject = r.resource && !url.pathname.endsWith('/transfer')
          ? await ProjectAccess.requireProjectResource(ctx, r.resource, params.id, { lock: r.lockProject }) : null;
        return r.handler(req, params, url, { ...ctx, ...(authorizedProject && { authorizedProject }) });
      };
      const out = r.lockProject && ProjectAccess.scoped(ctx) ? await db.tx(handle) : await handle();
      if (out instanceof Response) return out;
      if (out && out.__raw !== undefined) {
        return new Response(out.__raw, { status: 200, headers: { 'Content-Type': out.__type, 'Cache-Control': 'no-store',
          ...(out.__file && url.searchParams.get('download') !== '0' ? { 'Content-Disposition': `attachment; filename="${out.__file.replace(/[^\w.\- ]/g, '_')}"` } : {}) } });
      }
      return json(200, out ?? { ok: true });
    } catch (e) {
      if (!e.status || (e.status >= 500 && e.status !== 503)) console.error(e);
      const message = url.pathname.endsWith('/transfer') && !e.status ? 'Could not transfer the project. Try again shortly.'
        : e.budget && !ctx.admin ? 'The selection exceeds a project budget limit.' : (e.message || String(e));
      return json(e.status && e.status < 600 ? e.status : 500, { error: message, budget: e.budget || undefined, projectLimit: e.projectLimit });
    }
  }
  return json(404, { error: 'Not found' });
}

module.exports = { dispatch, routes };
