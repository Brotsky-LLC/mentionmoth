// Per-project OpenRouter / Linear keys (changed this round).
const { describe, test, expect, afterEach } = require('bun:test');
const { db, makeProject } = require('./helpers');
const or = require('../../lib/openrouter');
const spot = require('../../lib/spot');
const reports = require('../../lib/reports');

afterEach(async () => {
  await db.prepare(`DELETE FROM settings WHERE key IN ('openrouter_api_key','linear_api_key','linear_team')`).run();
  delete process.env.OPENROUTER_API_KEY;
});

describe('openrouter.getKey', () => {
  test('nothing configured', async () => {
    expect((await or.getKey())).toEqual({ key: null, source: null });
  });
  test('falls back env → app → project', async () => {
    const pid = await makeProject();
    process.env.OPENROUTER_API_KEY = 'env-key';
    expect((await or.getKey(pid))).toEqual({ key: 'env-key', source: 'env' });
    await db.setSetting('openrouter_api_key', 'app-key');
    expect((await or.getKey(pid))).toEqual({ key: 'app-key', source: 'app' });
    await db.prepare('UPDATE projects SET openrouter_api_key=? WHERE id=?').run('proj-key', pid);
    expect((await or.getKey(pid))).toEqual({ key: 'proj-key', source: 'project' });
    // other projects and project-less calls keep using the global key
    expect((await or.getKey((await makeProject())))).toEqual({ key: 'app-key', source: 'app' });
    expect((await or.getKey())).toEqual({ key: 'app-key', source: 'app' });
  });
  test('an empty project key means "use global"', async () => {
    const pid = await makeProject({ openrouter_api_key: '' });
    await db.setSetting('openrouter_api_key', 'app-key');
    expect((await or.getKey(pid)).source).toBe('app');
  });
});

describe('spot.projectFromDraft (which project a Linear ticket belongs to)', () => {
  test('reads the project id from the page URL', async () => {
    const pid = await makeProject({ linear_api_key: 'lin_proj', linear_team: 'ENG' });
    expect((await spot.projectFromDraft({ pageUrl: `http://127.0.0.1:3737/#/p/${pid}/actions` }))).toMatchObject({ id: pid, linear_api_key: 'lin_proj', linear_team: 'ENG' });
  });
  test('falls back to a URL inside the description', async () => {
    const pid = await makeProject();
    expect((await spot.projectFromDraft({ description: `Page URL: http://x/#/p/${pid}/reports/citations` }))?.id).toBe(pid);
  });
  test('no project in the URL → null', async () => {
    expect((await spot.projectFromDraft({ pageUrl: 'http://x/#/settings' }))).toBeNull();
    expect((await spot.projectFromDraft(undefined))).toBeNull();
  });
  test('createLinearIssue without any key explains how to set it up', async () => {
    const pid = await makeProject();
    await expect(spot.createLinearIssue({ pageUrl: `http://x/#/p/${pid}` }, 'http://x')).rejects.toThrow(/Linear isn't set up/);
  });
});

describe('secrets never leave the API', () => {
  test('projectOut strips keys and exposes only hints', async () => {
    const pid = await makeProject({ openrouter_api_key: 'sk-or-v1-supersecretvalue', linear_api_key: 'lin_api_supersecret' });
    const p = await db.prepare('SELECT * FROM projects WHERE id=?').get(pid);
    const out = reports.projectOut(p);
    expect(out.openrouter_api_key).toBeUndefined();
    expect(out.linear_api_key).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain('supersecret');
    expect(out.openrouter_key_hint).toBeTruthy();
  });
});

test('the staged platform key cannot reach OpenRouter on Vercel, even from legacy storage or explicit use', async () => {
  const vars = ['VERCEL', 'VERCEL_ENV', 'VERCEL_TARGET_ENV'];
  const original = Object.fromEntries(vars.map((name) => [name, process.env[name]]));
  const originalFetch = globalThis.fetch;
  const platform = 'staged-platform-secret-fixture';
  let providerCalls = 0;
  try {
    for (const name of vars) delete process.env[name];
    process.env.OPENROUTER_API_KEY = platform;
    const pid = await makeProject();
    expect(await or.getKey(pid)).toEqual({ key: platform, source: 'env' });
    globalThis.fetch = async (_url, init) => {
      providerCalls++;
      expect(init.headers.Authorization).toBe('Bearer surviving-legacy-fixture');
      return Response.json({ data: { usage: 0, limit: 1 } });
    };
    for (const name of vars) {
      process.env[name] = name === 'VERCEL' ? '1' : 'production';
      expect(await or.getKey(pid)).toEqual({ key: null, source: null });
      await or.keyInfo(platform);
      delete process.env[name];
    }
    process.env.VERCEL = '1';
    await db.setSetting('openrouter_api_key', platform);
    await db.prepare('UPDATE projects SET openrouter_api_key=? WHERE id=?').run(platform, pid);
    expect(await or.getKey(pid)).toEqual({ key: null, source: null });
    await or.keyInfo();
    expect(providerCalls).toBe(0);

    await db.setSetting('openrouter_api_key', 'surviving-legacy-fixture');
    expect(await or.getKey(pid)).toEqual({ key: 'surviving-legacy-fixture', source: 'app' });
    expect(await or.keyInfo()).toMatchObject({ usage: 0, limit: 1 });
    expect(providerCalls).toBe(1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const name of vars) {
      if (original[name] === undefined) delete process.env[name];
      else process.env[name] = original[name];
    }
  }
});

describe('global OpenRouter key on the hosted app', () => {
  const { dispatch } = require('../../lib/api');
  const put = (ctx, key) => dispatch(new Request('http://localhost/api/settings/key', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ openrouter_api_key: key }),
  }), ctx);
  const status = async (ctx) => (await dispatch(new Request('http://localhost/api/status'), ctx)).json();
  const vercel = process.env.VERCEL;
  afterEach(() => { if (vercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = vercel; });

  test('only platform admins can replace or remove it, and status says who can manage it', async () => {
    process.env.VERCEL = '1';
    await db.setSetting('openrouter_api_key', 'app-key');
    for (const ctx of [{}, { orgId: 'org_x', orgAdmin: true }]) {
      expect((await put(ctx, '')).status).toBe(403);
      expect((await status(ctx))).toMatchObject({ hosted: true, can_manage_key: false });
    }
    expect(await db.getSetting('openrouter_api_key')).toBe('app-key');
    expect((await put({ admin: true }, '')).status).toBe(200);
    expect(await db.getSetting('openrouter_api_key')).toBeFalsy();
    expect((await status({ admin: true })).can_manage_key).toBe(true);
  });

  test('self-hosted installs still set it from Settings', async () => {
    delete process.env.VERCEL;
    await db.setSetting('openrouter_api_key', 'app-key');
    expect((await status({}))).toMatchObject({ hosted: false, can_manage_key: true });
    expect((await put({}, '')).status).toBe(200);
    expect(await db.getSetting('openrouter_api_key')).toBeFalsy();
  });
});
