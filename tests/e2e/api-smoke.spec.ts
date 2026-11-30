import { expect, test, type APIRequestContext } from '@playwright/test';

// End-to-end run against the mock OpenRouter, then every read endpoint must answer without a server error.
// Guards the SQL layer: each report runs real queries on the run's data.
test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

const ok = async (request: APIRequestContext, path: string) => {
  const r = await request.get(path);
  expect(r.status(), `${path} → ${r.status()} ${r.status() >= 400 ? await r.text() : ''}`).toBeLessThan(400);
  return r.headers()['content-type']?.includes('json') ? r.json() : r.text();
};
async function waitForRun(request: APIRequestContext, runId: number) {
  await expect.poll(async () => (await (await request.get(`/api/runs/${runId}`)).json()).run.status, { timeout: 90_000, intervals: [500] }).not.toBe('running');
  return (await (await request.get(`/api/runs/${runId}`)).json()).run;
}

test('a full tracking run feeds every report', async ({ request }) => {
  // models: mix of tool-web, native-web (perplexity) and one that always errors (mistral)
  const models = ['openai/gpt-6-astra', 'anthropic/claude-opus-5.5', 'google/gemini-4-flash', 'perplexity/sonar-pro-2', 'mistralai/mistral-large-3'];
  expect((await request.put('/api/models', { data: { models: models.map((id) => ({ id, name: id })) } })).ok()).toBe(true);

  const p = await (await request.post('/api/projects', { data: {
    name: 'MyGuardForce', target_domain: 'myguardforce.com', brand_terms: ['MyGuardForce', 'myguardforce.com'],
    competitor_terms: [{ name: 'TrackTik', terms: ['Track Tik'] }, { name: 'Silvertrac', terms: [] }, { name: 'Deputy', terms: [] }],
    facts: '- Supports all US states', personas: [{ name: 'Owner', prompt: 'I run a 40-guard company.' }],
  } })).json();
  const pid = p.id;
  await request.post(`/api/projects/${pid}/questions`, { data: { items: [
    { text: 'Best guard scheduling software?', tags: 'discovery' },
    { text: 'TrackTik alternatives for small security firms', tags: 'comparison' },
    { text: 'How do I manage guard tours?', tags: 'workflow', target_url: 'https://myguardforce.com/features' },
    { text: 'What is MyGuardForce?', tags: 'branded' },
  ] } });
  const qs = await ok(request, `/api/projects/${pid}/questions`);
  expect(qs).toHaveLength(4);
  await request.put(`/api/questions/${qs[3].id}`, { data: { ignored: 1 } });

  const est = await (await request.post(`/api/projects/${pid}/runs/estimate`, { data: { web_search: true } })).json();
  expect(est.total ?? est.calls ?? 1).toBeGreaterThan(0);

  // run 1: web on, 2 samples, with persona; run 2: web off
  const r1 = await (await request.post(`/api/projects/${pid}/runs`, { data: { web_search: true, samples: 2, personas: ['', 'Owner'] } })).json();
  expect(r1.run_id).toBeTruthy();
  const run1 = await waitForRun(request, r1.run_id);
  expect(run1.completed).toBeGreaterThan(0);
  const detail1 = await ok(request, `/api/runs/${r1.run_id}`);
  const errors = detail1.responses.filter((x: any) => x.status === 'error');
  // only the model the mock rejects on purpose may fail
  expect(errors.filter((x: any) => !x.model_id.startsWith('mistralai/')).map((x: any) => `${x.model_id}: ${x.error}`)).toEqual([]);
  expect(detail1.responses.filter((x: any) => x.status === 'ok').length).toBe(4 * 2 * 2 * 4); // 4 questions × 2 samples × 2 personas × 4 working models
  expect(detail1.responses.some((x: any) => x.sentiment != null || x.recommended != null)).toBe(true); // AI scoring ran
  const r2 = await (await request.post(`/api/projects/${pid}/runs`, { data: { web_search: false } })).json();
  await waitForRun(request, r2.run_id);

  // retry the failed (mistral) answers of run 1
  const retry = await request.post(`/api/runs/${r1.run_id}/retry`, { data: {} });
  expect(retry.status()).toBeLessThan(500);
  await waitForRun(request, r1.run_id);

  const summary = await ok(request, `/api/projects/${pid}/summary`);
  expect(summary.kpis).toBeTruthy();
  expect(summary.questions.find((x: any) => x.text === 'What is MyGuardForce?').ignored).toBe(1); // listed, but flagged
  await ok(request, `/api/projects/${pid}/summary?persona=*&web=on&tag=discovery`);
  for (const name of ['gaps', 'by-tag', 'positions', 'web-compare', 'citations', 'framing', 'accuracy', 'discovery', 'competitor-trend', 'heatmap', 'cost']) {
    await ok(request, `/api/projects/${pid}/reports/${name}`);
    await ok(request, `/api/projects/${pid}/reports/${name}?persona=Owner&web=on`);
  }
  const cites = await ok(request, `/api/projects/${pid}/reports/citations`);
  expect(cites.domains.length).toBeGreaterThan(0);
  expect(cites.domains[0].items[0].url).toMatch(/^https:/);
  await ok(request, `/api/projects/${pid}/reports/diff?a=${r1.run_id}&b=${r2.run_id}`);
  await ok(request, `/api/projects/${pid}/reports/diff`);
  await ok(request, `/api/projects/${pid}/reports/head-to-head?competitor=TrackTik`);
  await ok(request, `/api/projects/${pid}/reports/digest?days=30`);
  await ok(request, `/api/projects/${pid}/competitors/TrackTik`);

  const q = await ok(request, `/api/questions/${qs[0].id}`);
  const rid = q.responses?.[0]?.id ?? q.latest?.[0]?.id;
  const runs = await ok(request, `/api/projects/${pid}/runs`);
  expect(runs).toHaveLength(2);
  const run = await ok(request, `/api/runs/${r1.run_id}`);
  const anyResponse = rid ?? run.responses?.find((x: any) => x.status === 'ok')?.id;
  expect(anyResponse).toBeTruthy();
  await ok(request, `/api/responses/${anyResponse}`);

  // AI features (mock assistant)
  for (const [path, body] of [
    [`/api/projects/${pid}/ai/suggest-questions`, {}],
    [`/api/questions/${qs[0].id}/ai/variants`, {}],
    [`/api/questions/${qs[0].id}/ai/brief`, {}],
    [`/api/projects/${pid}/ai/why-not-us`, {}],
    [`/api/projects/${pid}/ai/chat`, { messages: [{ role: 'user', content: 'Where are we weakest?' }] }],
    [`/api/projects/${pid}/ai/actions`, {}],
    [`/api/runs/${r1.run_id}/summary`, {}],
  ] as const) {
    const r = await request.post(path, { data: body });
    expect(r.status(), `${path} → ${await r.text()}`).toBeLessThan(400);
  }
  await ok(request, `/api/projects/${pid}/insights`);
  expect((await ok(request, `/api/projects/${pid}/actions`)).length).toBeGreaterThan(0);

  // re-scoring, home, exports, duplicate/import, notifications
  expect((await request.post(`/api/projects/${pid}/judge`, { data: { all: true } })).status()).toBeLessThan(400);
  await ok(request, `/api/projects/${pid}/judge`);
  const home = await ok(request, '/api/home');
  expect(home.projects.find((x: any) => x.id === pid)).toBeTruthy();
  await ok(request, '/api/projects');
  await ok(request, `/api/projects/${pid}/export.csv`);
  await ok(request, `/api/projects/${pid}/questions.csv`);
  const exported = await ok(request, `/api/projects/${pid}/export.json`);
  const imp = await request.post('/api/projects/import', { data: exported });
  expect(imp.status(), await imp.text()).toBeLessThan(400);
  const dup = await request.post(`/api/projects/${pid}/duplicate`, { data: {} });
  expect(dup.status(), await dup.text()).toBeLessThan(400);
  await ok(request, '/api/notifications');
  await ok(request, '/api/status');
  await ok(request, '/api/settings');
  await ok(request, '/api/catalog');
  await ok(request, '/api/feedback');
  await ok(request, `/api/projects/${pid}/keys`);

  // delete cascades
  const del = await request.delete(`/api/projects/${(await dup.json()).id}`);
  expect(del.status()).toBeLessThan(400);
});

test('the cron route needs the cron secret', async ({ request }) => {
  expect((await request.get('/api/cron')).status()).toBe(401);
  expect((await request.get('/api/cron', { headers: { authorization: 'Bearer wrong' } })).status()).toBe(401);
  const ok = await request.get('/api/cron', { headers: { authorization: 'Bearer e2e-cron-secret' } });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ stale: expect.any(Number), notificationEmail: 'disabled' });
});
