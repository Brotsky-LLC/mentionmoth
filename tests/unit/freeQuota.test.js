import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { db, makeProject, makeQuestion } from './helpers';
import free from '../../lib/freeQuota';
import or from '../../lib/openrouter';
import runner from '../../lib/runner';
import { dispatch } from '../../lib/api';

const org = 'org_TestVerified',
  member = { orgId: org, admin: false, orgAdmin: false },
  owner = { orgId: org, admin: false, orgAdmin: true },
  admin = { orgId: org, admin: true, orgAdmin: false };
const dedicated = 'synthetic_dedicated_org_key';
const legacy = 'synthetic_legacy_service_key';
const originalFetch = globalThis.fetch;
const envs = ['MM_FREE_BYOK_ORG_ID', 'MM_BYOK_ENCRYPTION_KEY', 'OPENROUTER_API_KEY'];
const originalEnv = Object.fromEntries(envs.map((k) => [k, process.env[k]]));
const idempotencyKey = (i) => 'quota-test-' + i;
const api = (path, { method = 'GET', body, key } = {}, ctx = {}) => dispatch(new Request('http://localhost' + path, {
  method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...(key && { 'Idempotency-Key': key }) }, ...(body && { body: JSON.stringify(body) }),
}), ctx);

beforeEach(async () => {
  process.env.MM_FREE_BYOK_ORG_ID = org;
  process.env.MM_BYOK_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  process.env.OPENROUTER_API_KEY = legacy;
  await db.query('DELETE FROM free_quota_admissions; DELETE FROM free_quota_orgs; DELETE FROM free_quota_instance; UPDATE free_quota_policy SET default_limit=10;');
});
afterEach(async () => {
  globalThis.fetch = originalFetch;
  for (const k of envs) if (originalEnv[k] === undefined) delete process.env[k]; else process.env[k] = originalEnv[k];
});
afterAll(async () => { globalThis.fetch = originalFetch; });

const insert = (proj) => async () => {
  const r = await db.prepare('INSERT INTO runs(project_id,total) VALUES (?,1)').run(proj);
  return { runId: r.lastInsertRowid, total: 1 };
};
const admit = (proj, i, options = {}) => free.admit(org, idempotencyKey(i), free.requestFingerprint(proj, options), insert(proj));
const assertError = async (promise, status) => {
  try {
    await promise;
    throw new Error('Expected rejection');
  } catch (e) { expect(e.status).toBe(status); }
};

describe('free-tier policy and admission', () => {
  test('restricts administration to a verified platform admin in the bound organization', async () => {
    expect(free.matchingOrg(org)).toBe(true);
    expect(free.matchingOrg(undefined)).toBe(false);
    expect(free.matchingOrg('org_other')).toBe(false);
    const path = '/api/admin/free-quota';
    for (const ctx of [member, owner, { ...admin, orgId: 'org_other' }, { admin: true }]) {
      expect((await api(path, {}, ctx)).status).toBe(403);
      expect((await api(path, { method: 'PUT', body: { defaultLimit: 100 } }, ctx)).status).toBe(403);
    }
    expect(await (await api(path, {}, admin)).json()).toMatchObject({ defaultLimit: 10, overrideLimit: null, limit: 10, remaining: 10 });
    const result = await api(path, { method: 'PUT', body: { defaultLimit: 12, overrideLimit: 100 } }, admin);
    expect(await result.json()).toMatchObject({ defaultLimit: 12, overrideLimit: 100, limit: 100, remaining: 100 });
    expect((await api(path, { method: 'PUT', body: { overrideLimit: -1 } }, admin)).status).toBe(400);
    expect(await (await api(path, { method: 'PUT', body: { overrideLimit: null } }, admin)).json()).toMatchObject({ limit: 12, overrideLimit: null });
    process.env.MM_FREE_BYOK_ORG_ID = 'org_other';
    await assertError(free.bindConfiguredOrg(), 503);
    await assertError(free.updatePolicy({ ...admin, orgId: 'org_other' }, { overrideLimit: 100 }), 503);
  });

  test('serializes concurrent admissions across projects and deduplicates the same request after exhaustion', async () => {
    await free.saveKey(owner, dedicated);
    const a = await makeProject(), b = await makeProject();
    const attempts = await Promise.allSettled(Array.from({ length: 16 }, (_, i) => admit(i % 2 ? a : b, i)));
    expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    expect(attempts.filter((r) => r.status === 'rejected').every((r) => r.reason.status === 429)).toBe(true);
    expect(await free.quota(org)).toMatchObject({ limit: 10, used: 10, remaining: 0 });
    const winner = attempts.findIndex((r) => r.status === 'fulfilled');
    const proj = winner % 2 ? a : b;
    expect(await admit(proj, winner)).toMatchObject({ ...attempts[winner].value, replayed: true });
    await assertError(admit(proj, winner, { samples: 2 }), 409);
    await assertError(free.admit('org_wrong', idempotencyKey('other'), 'any', insert(a)), 403);
    expect((await free.quota('org_wrong')).used).toBe(0);
    await db.prepare('DELETE FROM runs WHERE id=?').run(attempts[winner].value.runId);
    expect((await free.quota(org)).used).toBe(10);
    await assertError(admit(proj, winner), 410);
    expect((await free.updatePolicy(admin, { overrideLimit: 100 })).remaining).toBe(90);
  });

  test('concurrent duplicate and rolled-back durable writes count once, and retries use the admitted run', async () => {
    await free.saveKey(owner, dedicated);
    const p = await makeProject();
    const opts = { webSearch: false };
    const fingerprint = free.requestFingerprint(p, opts);
    try {
      await free.admit(org, idempotencyKey('rollback'), fingerprint, async () => {
        await insert(p)();
        throw new Error('Synthetic insert failure');
      });
    } catch (e) { expect(e.message).toBe('Synthetic insert failure'); }
    expect((await free.quota(org)).used).toBe(0);
    expect((await db.prepare('SELECT COUNT(*) n FROM runs WHERE project_id=?').get(p)).n).toBe(0);
    const both = await Promise.all([admit(p, 0), admit(p, 0)]);
    expect(new Set(both.map((r) => r.runId)).size).toBe(1);
    expect(both.filter((r) => r.replayed)).toHaveLength(1);
    await free.assertAdmittedRun(both[0].runId);
    const historical = await insert(p)();
    await assertError(free.assertAdmittedRun(historical.runId), 409);
    expect((await free.quota(org)).used).toBe(1);
    await free.updatePolicy(admin, { overrideLimit: 0 });
    await assertError(admit(p, 1), 429);
  });
});

describe('free-tier credential guard', () => {
  test('never does a provider call using a legacy service/app/project key and filters diagnostics', async () => {
    await db.setSetting('openrouter_api_key', legacy);
    const projectId = await makeProject({ openrouter_api_key: legacy });
    const authHeaders = [];
    globalThis.fetch = async (url, init) => {
      authHeaders.push(init.headers.Authorization);
      if (url.endsWith('/key')) return Response.json({ data: { usage: 0, limit: 1, label: dedicated, secret: dedicated } });
      return Response.json({ error: { message: dedicated } }, { status: 401 });
    };
    try {
      expect(await or.getKey(projectId)).toEqual({ key: null, source: null });
      await assertError(or.chat({ projectId, model: 'test/model', question: 'Question?' }), 400);
      expect(authHeaders).toEqual([]);
      expect((await api('/api/settings/key', { method: 'PUT', body: { openrouter_api_key: dedicated } }, member)).status).toBe(403);
      expect((await api('/api/settings/key', { method: 'PUT', body: { openrouter_api_key: legacy } }, owner)).status).toBe(400);
      expect((await api('/api/settings/key', { method: 'PUT', body: { openrouter_api_key: dedicated } }, owner)).status).toBe(200);
      expect(await or.getKey(projectId)).toEqual({ key: dedicated, source: 'organization' });
      const storage = await db.prepare('SELECT encrypted_key FROM free_quota_orgs WHERE org_id=?').get(org);
      expect(storage.encrypted_key).not.toContain(dedicated);
      expect(await or.keyInfo()).toEqual({ usage: 0, limit: 1, limit_remaining: null });
      try { await or.chat({ projectId, model: 'test/model', question: 'Question?' }); }
      catch (e) { expect(e.message).toBe('OpenRouter 401 request failed'); }
      expect(authHeaders.every((value) => value === 'Bearer ' + dedicated)).toBe(true);
      const status = await (await api('/api/status', {}, member)).json();
      expect(status).toMatchObject({ key_source: 'organization', key_hint: null, can_manage_key: false });
      expect(JSON.stringify(status)).not.toContain(dedicated);
      expect((await api(`/api/projects/${projectId}/keys`, { method: 'PUT', body: { openrouter_api_key: dedicated } }, owner)).status).toBe(403);
      await free.saveKey(owner, '');
      expect(await or.getKey(projectId)).toEqual({ key: null, source: null });
    } finally { await db.setSetting('openrouter_api_key', null); }
  });

  test('manual run route and background completions stay on the org credential; duplicate API requests reuse one run', async () => {
    await free.saveKey(owner, dedicated);
    await db.setSetting('judge_enabled', '0');
    await db.setSetting('auto_summary', '0');
    const projectId = await makeProject();
    await makeQuestion(projectId);
    const model = 'quota-unit/model';
    const calls = [];
    globalThis.fetch = async (_url, init) => {
      calls.push(init.headers.Authorization);
      return Response.json({ choices: [{ message: { content: 'Synthetic answer' } }], usage: { cost: 0 } });
    };
    await db.prepare('INSERT INTO tracked_models (id,name) VALUES (?,?)').run(model, model);
    try {
      const path = `/api/projects/${projectId}/runs`;
      const body = { model_ids: [model] };
      const first = await api(path, { method: 'POST', body, key: idempotencyKey('manual') }, member);
      expect(first.status).toBe(200);
      const admitted = await first.json();
      expect(admitted).toMatchObject({ run_number: 1, replayed: false });
      const second = await api(path, { method: 'POST', body, key: idempotencyKey('manual') }, member);
      expect(await second.json()).toMatchObject({ ...admitted, replayed: true });
      expect((await api(path, { method: 'POST', body }, member)).status).toBe(400);
      for (let i = 0; i < 50; i++) {
        if ((await db.prepare('SELECT status FROM runs WHERE id=?').get(admitted.run_id)).status === 'done') break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(calls).toEqual(['Bearer ' + dedicated]);
      const response = await db.prepare('SELECT id,status FROM responses WHERE run_id=?').get(admitted.run_id);
      expect(response.status).toBe('ok');
      await db.prepare("UPDATE responses SET status='error' WHERE id=?").run(response.id);
      await db.prepare('UPDATE runs SET failed=1 WHERE id=?').run(admitted.run_id);
      const retry = await runner.retryFailed(admitted.run_id);
      await retry.done;
      expect(calls).toEqual(['Bearer ' + dedicated, 'Bearer ' + dedicated]);
      expect((await free.quota(org)).used).toBe(1);
    } finally {
      await db.prepare('DELETE FROM tracked_models WHERE id=?').run(model);
      await db.setSetting('judge_enabled', null);
      await db.setSetting('auto_summary', null);
    }
  });
});

test('a comparison consumes exactly two allowances atomically, and a replay does not relaunch', async () => {
  const project = await makeProject();
  await makeQuestion(project, 'Same question for both modes?');
  await db.prepare("INSERT INTO tracked_models(id,name,enabled,web_mode) VALUES ('test/quota-pair','Pair model',1,'tool') ON CONFLICT DO NOTHING").run();
  await free.saveKey(owner, dedicated);
  await free.updatePolicy(admin, { overrideLimit: 1 });
  const opts = { requestKey: 'two-run-quota-atomic', force: true, modelIds: ['test/quota-pair'] };
  await assertError(runner.startComparison(project, opts), 429);
  expect((await free.quota(org)).used).toBe(0);
  expect(await db.prepare('SELECT COUNT(*) n FROM runs WHERE project_id=?').get(project)).toEqual({ n: 0 });
  await free.updatePolicy(admin, { overrideLimit: 2 });
  const beforeWorkflow = process.env.MM_WORKFLOW;
  const beforeLaunch = globalThis.__mmLaunchWorkflow;
  process.env.MM_WORKFLOW = '1';
  let launches = 0;
  globalThis.__mmLaunchWorkflow = async () => { launches++; return 'fakeQuotaComparisonWorkflow'; };
  try {
    const result = await runner.startComparison(project, opts);
    const second = await runner.startComparison(project, opts);
    expect(second.replayed).toBe(true);
    expect(second.runs.map((r) => r.runId)).toEqual(result.runs.map((r) => r.runId));
    for (const run of result.runs) await free.assertAdmittedRun(run.runId);
    expect(await free.quota(org)).toMatchObject({ used: 2, remaining: 0 });
    expect(launches).toBe(1);
  } finally {
    if (beforeWorkflow === undefined) delete process.env.MM_WORKFLOW; else process.env.MM_WORKFLOW = beforeWorkflow;
    if (beforeLaunch === undefined) delete globalThis.__mmLaunchWorkflow; else globalThis.__mmLaunchWorkflow = beforeLaunch;
  }
});
