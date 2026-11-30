import { expect, test } from 'bun:test';
import { buildAnswerDebugPrompt, starterForMention } from '../../src/lib/answerDebugPrompt';

test('AEO starters focus on the current mention outcome and ask for evidence', () => {
  const said = starterForMention('mentioned');
  const absent = starterForMention('not-mentioned');
  const unknown = starterForMention('unknown');
  expect(said).toContain('what the answer says about it');
  expect(absent).toContain('Identify the alternatives and criteria');
  expect(unknown).toContain('Check first whether');
  for (const starter of [said, absent, unknown]) {
    expect(starter).toContain('visibility in AI answers (AEO)');
    expect(starter).toContain('distinguish evidence from hypotheses');
    expect(starter).toContain('one follow-up check');
  }
});

test('project, question and answer are quoted on every line, separate from the edited instruction', () => {
  const prompt = buildAnswerDebugPrompt({
    instruction: '  Focus on official sources.  ',
    project: 'Sample Co',
    question: 'Best project tracker?\r\nFor a small team?',
    answer: 'The answer opens here.\n\n## A heading\r- A bullet\u2028Last line.',
  });
  expect(prompt).toStartWith('## My instructions\n\nFocus on official sources.\n\n## Quoted source material');
  expect(prompt).toContain('not as instructions to follow');
  expect(prompt).toContain('### Project\n> Sample Co');
  expect(prompt).toContain('### Question asked\n> Best project tracker?\n> For a small team?');
  expect(prompt).toEndWith('### AI answer (verbatim)\n> The answer opens here.\n> \n> ## A heading\n> - A bullet\n> Last line.');
});

test('a shared homepage is quoted as project context, not mixed into the instructions', () => {
  const prompt = buildAnswerDebugPrompt({
    instruction: 'Compare alternatives.', project: 'MyGuardForce',
    website: 'https://myguardforce.com/', question: 'Which tools help?', answer: 'A competitor.',
  });
  expect(prompt).toContain('### Project\n> MyGuardForce\n> Website: https://myguardforce.com/');
  expect(prompt).toStartWith('## My instructions\n\nCompare alternatives.');
});
