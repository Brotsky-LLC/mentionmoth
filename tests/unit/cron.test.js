import { describe, expect, test } from 'bun:test';
const db = require('../../lib/db');
const { resumeOne, MAX_RESUMES, INTERRUPTED } = require('../../lib/cron');

async function interruptedRun(name, { settings = {}, running = false } = {}) {
  const pid = (await db.prepare('INSERT INTO projects (name) VALUES (?)').run(name)).lastInsertRowid;
  const q = (await db.prepare(`INSERT INTO questions (project_id, text) VALUES (?, 'q?')`).run(pid)).lastInsertRowid;
  const run = (await db.prepare(`INSERT INTO runs (project_id, status, settings) VALUES (?, 'interrupted', ?)`).run(pid, JSON.stringify(settings))).lastInsertRowid;
  await db.prepare(`INSERT INTO responses (run_id, project_id, question_id, model_id, status, error) VALUES (?, ?, ?, 'm', 'error', ?)`).run(run, pid, q, INTERRUPTED);
  if (running) await db.prepare(`INSERT INTO runs (project_id, status) VALUES (?, 'running')`).run(pid);
  return { pid, run };
}
const fakeRunner = () => { const calls = []; return { calls, retryFailed: async (id) => { calls.push(id); await db.prepare(`UPDATE runs SET status='running' WHERE id=?`).run(id); return { retrying: 1 }; } }; };

describe('cron: resuming runs cut off by the time limit', () => {
  test('retries the unfinished answers of an interrupted run and counts the resume', async () => {
    const { run } = await interruptedRun('Resume Co');
    const runner = fakeRunner();
    const r = await resumeOne(runner);
    expect(runner.calls).toEqual([run]);
    expect(r).toEqual({ runId: run, retrying: 1, resume: 1 });
    expect(db.json((await db.prepare('SELECT settings FROM runs WHERE id=?').get(run)).settings, {}).resumes).toBe(1);
  });
  test(`gives up after ${MAX_RESUMES} resumes, and never resumes while the project has a run going`, async () => {
    await db.prepare(`UPDATE runs SET status='done' WHERE status IN ('running','interrupted')`).run();
    await interruptedRun('Tired Co', { settings: { resumes: MAX_RESUMES } });
    await interruptedRun('Busy Co', { running: true });
    const runner = fakeRunner();
    expect(await resumeOne(runner)).toBeNull();
    expect(runner.calls).toEqual([]);
  });
});
