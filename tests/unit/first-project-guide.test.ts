import { expect, test } from 'bun:test';
import { onboardingProgress } from '../../src/lib/onboardingProgress';

test('progress starts with the project and uses only active nonignored questions', () => {
  expect(onboardingProgress([{ active: true, ignored: true }, { active: 0 }], [], []))
    .toMatchObject({ hasQuestions: false, hasModels: false, completed: 1 });
  expect(onboardingProgress([{ active: 1 }], ['example/model'], []))
    .toMatchObject({ hasQuestions: true, hasModels: true, completed: 3 });
});

test('failed and running jobs are recoverable, not counted as reports', () => {
  expect(onboardingProgress([], [], [
    { id: 'active', status: 'running', completed: 0, failed: 0 },
    { id: 'failed', status: 'done', completed: 2, failed: 2 },
  ])).toMatchObject({ running: { id: 'active' }, failed: { id: 'failed' }, report: undefined });
});

test('a historical successful run remains complete after models or questions are edited', () => {
  expect(onboardingProgress([], [], [
    { id: 'actual', status: 'done', completed: 2, failed: 1 },
  ])).toMatchObject({ report: { id: 'actual' }, completed: 5 });
});
