const { describe, test, expect, beforeEach } = require('bun:test');
const { db, makeProject, makeQuestion } = require('./helpers');
const A = require('../../lib/actions');

let pid;
beforeEach(async () => { pid = (await makeProject()); });

describe('status + impact normalization', () => {
  test('accepts known statuses in loose formats', () => {
    expect(A.normalizeStatus('open')).toBe('open');
    expect(A.normalizeStatus('In Progress')).toBe('in_progress');
    expect(A.normalizeStatus('in-progress')).toBe('in_progress');
    expect(A.normalizeStatus(' DONE ')).toBe('done');
  });
  test('rejects unknown statuses with a 400', () => {
    try { A.normalizeStatus('finished'); throw new Error('should have thrown'); }
    catch (e) { expect(e.status).toBe(400); expect(e.message).toContain('finished'); }
  });
  test('impact must be high/medium/low', () => {
    expect(A.normalizeImpact('HIGH')).toBe('high');
    expect(() => A.normalizeImpact('urgent')).toThrow(/Unknown impact/);
  });
  test('done and dismissed are closed', () => {
    expect(A.isClosed('done')).toBe(true);
    expect(A.isClosed('dismissed')).toBe(true);
    expect(A.isClosed('blocked')).toBe(false);
  });
});

describe('create / get', () => {
  test('creates with defaults and returns notes + linked question', async () => {
    const qid = await makeQuestion(pid, 'Best PR tool?');
    const a = await A.create(pid, { title: '  Write a comparison page  ', question_id: qid });
    expect(a.title).toBe('Write a comparison page');
    expect(a.status).toBe('open');
    expect(a.impact).toBe('medium');
    expect(a.kind).toBe('manual');
    expect(a.question).toEqual({ id: qid, text: 'Best PR tool?' });
    expect(a.notes).toEqual([]);
    expect(a.note_count).toBe(0);
  });
  test('requires a title', async () => {
    await expect(A.create(pid, { title: '   ' })).rejects.toThrow('Title required');
  });
  test('get of a missing action is a 404', async () => {
    try { await A.get(999999); throw new Error('should have thrown'); } catch (e) { expect(e.status).toBe(404); }
  });
});

describe('update', () => {
  test('edits fields and bumps updated_at', async () => {
    const a = await A.create(pid, { title: 'Old' });
    await db.prepare(`UPDATE actions SET updated_at='2000-01-01 00:00:00' WHERE id=?`).run(a.id);
    const b = await A.update(a.id, { title: 'New', detail: 'Body', impact: 'high', kind: 'content' });
    expect(b).toMatchObject({ title: 'New', detail: 'Body', impact: 'high', kind: 'content' });
    expect(b.updated_at > '2000-01-01 00:00:00').toBe(true);
  });
  test('status changes are logged in the thread and set/clear closed_at', async () => {
    const a = await A.create(pid, { title: 'Ship it' });
    const b = await A.update(a.id, { status: 'in_progress' });
    expect(b.closed_at).toBeNull();
    const c = await A.update(a.id, { status: 'done' });
    expect(c.closed_at).toBeTruthy();
    const d = await A.update(a.id, { status: 'open' });
    expect(d.closed_at).toBeNull();
    expect(d.notes.filter((n) => n.kind === 'status').map((n) => n.body)).toEqual([
      'Status: Open → In progress', 'Status: In progress → Done', 'Status: Done → Open',
    ]);
    // status log entries are not counted as notes
    expect(d.note_count).toBe(0);
  });
  test('same status does not add a log entry', async () => {
    const a = await A.create(pid, { title: 'X' });
    expect((await A.update(a.id, { status: 'open', title: 'Y' })).notes).toHaveLength(0);
  });
  test('only patched fields change; question can be unlinked', async () => {
    const qid = await makeQuestion(pid);
    const a = await A.create(pid, { title: 'T', detail: 'keep me', question_id: qid });
    const b = await A.update(a.id, { question_id: null });
    expect(b.detail).toBe('keep me');
    expect(b.question_id).toBeNull();
    expect(b.question).toBeNull();
  });
  test('rejects a bad status or empty title without writing', async () => {
    const a = await A.create(pid, { title: 'T' });
    await expect(A.update(a.id, { status: 'nope' })).rejects.toThrow();
    await expect(A.update(a.id, { title: '' })).rejects.toThrow('Title required');
    expect((await A.get(a.id))).toMatchObject({ title: 'T', status: 'open' });
  });
});

describe('notes', () => {
  test('add, count, delete', async () => {
    const a = await A.create(pid, { title: 'T' });
    const n1 = await A.addNote(a.id, 'Talked to the docs team');
    await A.addNote(a.id, 'Draft is up');
    expect((await A.get(a.id)).note_count).toBe(2);
    expect((await A.list(pid)).find((x) => x.id === a.id).note_count).toBe(2);
    await A.deleteNote(n1.id);
    expect((await A.get(a.id)).notes.map((n) => n.body)).toEqual(['Draft is up']);
  });
  test('empty notes and missing actions are rejected', async () => {
    const a = await A.create(pid, { title: 'T' });
    await expect(A.addNote(a.id, '  ')).rejects.toThrow('Note is empty');
    await expect(A.addNote(999999, 'hi')).rejects.toThrow('Action not found');
  });
  test('status log entries cannot be deleted as notes', async () => {
    const a = await A.create(pid, { title: 'T' });
    const log = (await A.update(a.id, { status: 'blocked' })).notes[0];
    await A.deleteNote(log.id);
    expect((await A.get(a.id)).notes).toHaveLength(1);
  });
  test('deleting an action removes its notes', async () => {
    const a = await A.create(pid, { title: 'T' });
    await A.addNote(a.id, 'note');
    await A.remove(a.id);
    expect((await db.prepare('SELECT COUNT(*) n FROM action_notes WHERE action_id=?').get(a.id)).n).toBe(0);
  });
});

describe('list ordering', () => {
  test('active work first, then by impact, closed last', async () => {
    const low = await A.create(pid, { title: 'low open', impact: 'low' });
    const high = await A.create(pid, { title: 'high open', impact: 'high' });
    const done = await A.create(pid, { title: 'done', impact: 'high' }); await A.update(done.id, { status: 'done' });
    const wip = await A.create(pid, { title: 'wip', impact: 'low' }); await A.update(wip.id, { status: 'in_progress' });
    const blocked = await A.create(pid, { title: 'blocked' }); await A.update(blocked.id, { status: 'blocked' });
    const dismissed = await A.create(pid, { title: 'dismissed' }); await A.update(dismissed.id, { status: 'dismissed' });
    expect((await A.list(pid)).map((a) => a.title)).toEqual(['wip', 'blocked', 'high open', 'low open', 'done', 'dismissed']);
    expect(low.id).toMatch(/^act_[A-Za-z0-9]{8}$/); expect(high.id).toMatch(/^act_[A-Za-z0-9]{8}$/);
  });
  test('is scoped to the project', async () => {
    await A.create(pid, { title: 'mine' });
    await A.create((await makeProject({ name: 'Other' })), { title: 'theirs' });
    expect((await A.list(pid)).map((a) => a.title)).toEqual(['mine']);
  });
});

describe('clearUntouchedSuggestions (plan regeneration)', () => {
  test('deletes only open AI suggestions without notes', async () => {
    const ins = async (title, kind, status = 'open') => (await db.prepare('INSERT INTO actions (project_id, title, kind, status) VALUES (?,?,?,?)').run(pid, title, kind, status)).lastInsertRowid;
    await ins('untouched ai', 'content');
    await ins('untouched ai no kind', null);
    const noted = await ins('ai with note', 'outreach'); await A.addNote(noted, 'working on it');
    await ins('ai in progress', 'content', 'in_progress');
    await ins('ai done', 'content', 'done');
    await ins('ai dismissed', 'content', 'dismissed');
    await A.create(pid, { title: 'my own' });
    expect((await A.clearUntouchedSuggestions(pid))).toBe(2);
    expect((await A.list(pid)).map((a) => a.title).sort()).toEqual(['ai dismissed', 'ai done', 'ai in progress', 'ai with note', 'my own']);
  });
  test('a status change back to open still counts as touched (it has a log entry)', async () => {
    const id = (await db.prepare(`INSERT INTO actions (project_id, title, kind) VALUES (?,?,?)`).run(pid, 'reopened', 'content')).lastInsertRowid;
    await A.update(id, { status: 'done' }); await A.update(id, { status: 'open' });
    expect((await A.clearUntouchedSuggestions(pid))).toBe(0);
  });
});
