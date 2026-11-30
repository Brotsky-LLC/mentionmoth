// Evidence pages (src/lib/evidence.ts): one page per AI answer after the report's first page.
import { expect, test } from 'bun:test';
import { answerMeta, answerVerdicts, evidencePages, siteUrl, type ReportAppendix } from '../../src/lib/evidence';

const cell = (ids: string[]) => ({ mentions: 1, samples: ids.length, position: 1, cited: false, inaccurate: false, competitors: [], answers: ids.map((id) => ({ id, content: id })) });

test('every answer gets its own numbered page, in question, assistant, sample order', () => {
  const data: ReportAppendix = {
    models: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }],
    questions: [
      { id: 'q1', text: 'First?', cells: [cell(['q1a0', 'q1a1']), cell(['q1b0'])] },
      { id: 'q2', text: 'Second?', cells: [null, cell(['q2b0'])] },
      { id: 'q3', text: 'Unanswered?', cells: [null, null] },
    ],
  };
  const pages = evidencePages(data);
  expect(pages.map((p) => [p.number, p.question, p.model.name, p.answer.id])).toEqual([
    [1, 'First?', 'Alpha', 'q1a0'], [2, 'First?', 'Alpha', 'q1a1'], [3, 'First?', 'Beta', 'q1b0'], [4, 'Second?', 'Beta', 'q2b0'],
  ]);
  expect(new Set(pages.map((p) => p.key)).size).toBe(4);
  expect(evidencePages({ models: [], questions: [] })).toEqual([]);
});

test('verdicts say whether the brand was named, recommended and cited', () => {
  expect(answerVerdicts({ id: 'x', content: '', brand_mentioned: true, brand_position: 2, recommended: true, brand_cited: true })).toEqual([
    { label: 'Brand named', value: 'Yes, #2 in the list', tone: 'hit' },
    { label: 'Recommended', value: 'Yes', tone: 'hit' },
    { label: 'Cited as source', value: 'Yes', tone: 'hit' },
  ]);
  expect(answerVerdicts({ id: 'x', content: '', brand_mentioned: true, recommended: false }).map((v) => [v.value, v.tone])).toEqual([['Yes', 'hit'], ['No', 'miss'], ['No', 'miss']]);
  expect(answerVerdicts({ id: 'x', content: '' }).map((v) => v.value)).toEqual(['No', 'Not judged', 'No']);
});

test('page meta names the resolved model only when it differs from the assistant', () => {
  const model = { id: 'a', name: 'Alpha' };
  const when = () => 'Nov 30';
  expect(answerMeta({ id: 'x', content: '', resolved_model: 'alpha-2026', run_number: 3, sample_idx: 0, created_at: 'z', web_search: 1 }, model, when))
    .toBe('alpha-2026 · Run #3 · Sample 1 · Nov 30 · Web search on');
  expect(answerMeta({ id: 'x', content: '', resolved_model: 'Alpha', web_search: 0 }, model, when)).toBe('Web search off');
});

test('the project domain becomes a followable https link, or nothing', () => {
  expect(siteUrl('prlane.com')).toBe('https://prlane.com/');
  expect(siteUrl(' https://www.prlane.com/about ')).toBe('https://www.prlane.com/about');
  expect(siteUrl('http://x.io')).toBe('http://x.io/');
  for (const bad of ['', null, undefined, 'localhost', 'not a domain', 'javascript:alert(1)']) expect(siteUrl(bad)).toBeNull();
});
