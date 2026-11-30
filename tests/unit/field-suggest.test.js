// AI "Suggest" buttons on the project settings card (lib/fieldSuggest.js).
const { describe, test, expect } = require('bun:test');
const F = require('../../lib/fieldSuggest');
const { db, makeProject, makeQuestion } = require('./helpers');

const cur = (over = {}) => ({
  name: 'Shipyard', description: '', target_domain: 'shipyard.dev', brand_terms: ['Shipyard', 'shipyard.dev'], exclude_terms: [],
  competitors: [{ name: 'Graphite', terms: ['Graphite', 'graphite.dev'] }], system_prompt: '', facts: '', ...over,
});

describe('competitor text', () => {
  test('parses and formats the settings textarea format', () => {
    const cs = F.parseCompetitorsText('Graphite: graphite.dev, Graphite.dev\n\n  Mergify  \nAviator:aviator.co');
    expect(cs).toEqual([
      { name: 'Graphite', terms: ['Graphite', 'graphite.dev', 'Graphite.dev'] },
      { name: 'Mergify', terms: ['Mergify'] },
      { name: 'Aviator', terms: ['Aviator', 'aviator.co'] },
    ]);
    expect(F.formatCompetitorsText(cs)).toBe('Graphite: graphite.dev, Graphite.dev\nMergify\nAviator: aviator.co');
  });
});

describe('currentValues', () => {
  const stored = { name: 'Old', description: 'd', target_domain: 'old.dev', brand_terms: '["Old"]', exclude_terms: '[]',
    competitor_terms: '[{"name":"A","terms":["A"]}]', system_prompt: '', facts: '- fact' };
  test('uses stored values when there is no draft', () => {
    expect(F.currentValues(stored)).toMatchObject({ name: 'Old', brand_terms: ['Old'], competitors: [{ name: 'A', terms: ['A'] }], facts: '- fact' });
  });
  test('unsaved form edits win, including comma and textarea strings', () => {
    const v = F.currentValues(stored, { name: 'New', brand_terms: 'New, new.dev, , NEW', competitors: 'B: b.com', description: '' });
    expect(v.name).toBe('New');
    expect(v.description).toBe('');
    expect(v.brand_terms).toEqual(['New', 'new.dev']);
    expect(v.competitors).toEqual([{ name: 'B', terms: ['B', 'b.com'] }]);
    expect(v.target_domain).toBe('old.dev');
  });
});

describe('normalizeFieldSuggestion', () => {
  test('text fields are trimmed strings; junk becomes empty', () => {
    expect(F.normalizeFieldSuggestion('name', { value: '  Shipyard\n HQ ', why: 'From the domain.' }, cur())).toEqual({ value: 'Shipyard HQ', added: [], why: 'From the domain.' });
    expect(F.normalizeFieldSuggestion('description', { value: 42 }, cur()).value).toBe('');
    expect(F.normalizeFieldSuggestion('system_prompt', null, cur())).toEqual({ value: '', added: [], why: '' });
  });
  test('domain is normalized to a bare hostname, and a bad one is dropped', () => {
    expect(F.normalizeFieldSuggestion('target_domain', { value: 'https://www.Shipyard.dev/pricing' }, cur()).value).toBe('shipyard.dev');
    expect(F.normalizeFieldSuggestion('target_domain', { value: 'localhost' }, cur()).value).toBe('');
  });
  test('brand terms keep yours, add new ones, and never add a competitor', () => {
    const out = F.normalizeFieldSuggestion('brand_terms', { value: ['shipyard', 'ShipYard HQ', 'graphite.dev', 'Ship-yard HQ', ''] }, cur());
    expect(out.value).toBe('Shipyard, shipyard.dev, ShipYard HQ');
    expect(out.added).toEqual(['ShipYard HQ']);
  });
  test('exclude phrases never include a bare brand term', () => {
    const out = F.normalizeFieldSuggestion('exclude_terms', { value: ['naval shipyard', 'Shipyard'] }, cur({ exclude_terms: ['old phrase'] }));
    expect(out).toMatchObject({ value: 'old phrase, naval shipyard', added: ['naval shipyard'] });
  });
  test('competitors merge into the list without the brand or duplicates', () => {
    const out = F.normalizeFieldSuggestion('competitors', { value: [
      { name: 'Graphite', aliases: ['Graphite Dev', 'Graphite Inc'] }, { name: 'Mergify', aliases: ['mergify.com', 'shipyard.dev'] }, 'Aviator', { name: 'Shipyard' }, { name: '' },
    ] }, cur());
    expect(out.value).toBe('Graphite: graphite.dev, Graphite Inc\nMergify: mergify.com\nAviator');
    expect(out.added).toEqual(['Mergify', 'Aviator']);
  });
  test('a malformed list reply leaves the field as it is', () => {
    expect(F.normalizeFieldSuggestion('competitors', { value: 'Graphite' }, cur())).toMatchObject({ value: 'Graphite: graphite.dev', added: [] });
  });
});

describe('buildMessages', () => {
  test('includes the project data and the field ask', () => {
    const [sys, user] = F.buildMessages('competitors', cur(), { questions: ['Best merge queue?'], tools: ['Mergify (3)'], domains: ['github.com (2)'], snippets: [], answers: 4 });
    expect(sys.content).toContain('JSON');
    expect(user.content).toContain('Field to fill: Competitors');
    expect(user.content).toContain('Competitors: Graphite: graphite.dev');
    expect(user.content).toContain('- Best merge queue?');
    expect(user.content).toContain('Products named in 4 stored AI answers');
    expect(user.content).toContain('"value": [{"name": string');
  });
});

describe('suggestField', () => {
  test('reads questions and answers, calls the model and records the cost', async () => {
    const pid = await makeProject({ name: 'Shipyard', brand_terms: ['Shipyard'], target_domain: 'shipyard.dev' });
    const qid = await makeQuestion(pid, 'What is the best merge queue for GitHub?');
    const run = (await db.prepare("INSERT INTO runs (project_id, status) VALUES (?, 'done')").run(pid)).lastInsertRowid;
    await db.prepare(`INSERT INTO responses (run_id, project_id, question_id, model_id, status, content, competitors, tools_mentioned, citations)
      VALUES (?,?,?,?,'ok',?,?,?,?)`).run(run, pid, qid, 'openai/x', 'Try Mergify or Shipyard for merge queues.', '["Mergify"]', '["Mergify","Aviator"]', '[{"url":"https://www.mergify.com/docs"}]');
    let sent;
    const complete = async (o) => { sent = o; return { json: { value: [{ name: 'Mergify', aliases: ['mergify.com'] }], why: 'Named in answers.' }, cost: 0.0012, model: 'm' }; };
    const out = await F.suggestField(pid, 'competitors', { competitors: '' }, { complete });
    expect(out).toEqual({ field: 'competitors', value: 'Mergify: mergify.com', added: ['Mergify'], why: 'Named in answers.', cost: 0.0012 });
    expect(sent.projectId).toBe(pid);
    const prompt = sent.messages[1].content;
    expect(prompt).toContain('What is the best merge queue for GitHub?');
    expect(prompt).toContain('Mergify (1), Aviator (1)');
    expect(prompt).toContain('mergify.com (1)');
    expect(prompt).toContain('Try Mergify or Shipyard');
    const ins = await db.prepare("SELECT ref, cost FROM insights WHERE project_id=? AND kind='field_suggestion'").get(pid);
    expect(ins).toMatchObject({ ref: 'competitors', cost: 0.0012 });
  });
  test('rejects unknown fields and projects, and an empty model reply', async () => {
    const pid = await makeProject();
    await expect(F.suggestField(pid, 'budget_run', {}, { complete: async () => ({}) })).rejects.toMatchObject({ status: 400 });
    await expect(F.suggestField('prj_missing', 'name', {}, { complete: async () => ({}) })).rejects.toMatchObject({ status: 404 });
    await expect(F.suggestField(pid, 'name', {}, { complete: async () => ({ json: null }) })).rejects.toMatchObject({ status: 502 });
  });
});

describe('fact sheet and persona suggestions', () => {
  test('facts reproduce selected project details, skip existing lines and reject model-authored claims', () => {
    const draft = cur({ description: 'Reviews active PRs.', facts: '- Website: shipyard.dev\n- Existing fact' });
    const out = F.normalizeFieldSuggestion('facts', { value: ['target_domain', 'description', 'name', 'description', 'Every plan costs $0'], why: 'Invented rationale' }, draft);
    expect(out).toEqual({ value: '- Product: Shipyard\n- Description: Reviews active PRs.', added: [], why: 'Drafted from your project details. Verify before saving.' });
    expect(F.normalizeFieldSuggestion('facts', { value: 'Every plan costs $0' }, draft).value).toBe('');
  });
  test('fact prompt does not treat answers, questions, or citations as verifiable facts', () => {
    const [_, user] = F.buildMessages('facts', cur({ facts: '- Already confirmed' }), { questions: ['Unverified question?'], tools: ['Unverified tool'], domains: ['unverified.test'], snippets: ['Unverified answer'], answers: 1 });
    expect(user.content).toContain('Domain: shipyard.dev');
    expect(user.content).toContain('Already confirmed');
    expect(user.content).not.toMatch(/Unverified|unverified/);
  });
  test('persona suggestions are limited, usable, and deduped by normalized name or prompt', () => {
    const current = F.currentValues({ personas: '[]' }, { personas: [{ name: 'Eng Lead', prompt: 'I run a team.' }] });
    const out = F.normalizeFieldSuggestion('personas', { value: [
      { name: 'eng-lead', prompt: 'Another prompt.' }, { name: 'Another lead', prompt: 'I run a team' },
      { name: ' Release lead  ', prompt: '  I manage releases.  ' }, { name: 'Release LEAD', prompt: 'I work here.' },
      { name: 'OSS Maintainer', prompt: 'I maintain an OSS repo.' }, { name: null, prompt: 'Invalid' },
      { name: 'QA lead', prompt: 'I care about test coverage.' }, { name: 'Fourth valid', prompt: 'Do not include me.' },
    ] }, current);
    expect(out.personas).toEqual([
      { name: 'Release lead', prompt: 'I manage releases.' },
      { name: 'OSS Maintainer', prompt: 'I maintain an OSS repo.' },
      { name: 'QA lead', prompt: 'I care about test coverage.' },
    ]);
    expect(out.added).toEqual(['Release lead', 'OSS Maintainer', 'QA lead']);
    const [_, user] = F.buildMessages('personas', current, { questions: ['What should I use?'], tools: [], domains: [], snippets: [], answers: 0 });
    expect(user.content).toContain('Eng Lead');
    expect(user.content).toContain('What should I use?');
  });
});
