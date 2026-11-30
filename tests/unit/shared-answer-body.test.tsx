import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SharedAnswerBody } from '../../src/components/SharedAnswerBody';

test('public answer Markdown renders formatted text and links, without creating remote media or HTML', () => {
  const html = renderToStaticMarkup(<SharedAnswerBody content={[
    '# My answer', '', '**Strong** and *emphasis*.', '', '- [Documentation](https://example.test/docs)',
    '- ![Diagram caption](https://example.test/diagram.png)', '', 'Literal <span>answer HTML</span>.',
  ].join('\n')} />);
  expect(html).toContain('<h2>My answer</h2>');
  expect(html).toContain('<strong>Strong</strong> and <em>emphasis</em>');
  expect(html).toContain('href="https://example.test/docs"');
  expect(html).toContain('referrerPolicy="no-referrer"');
  expect(html).toContain('noopener noreferrer nofollow');
  expect(html).toContain('Diagram caption');
  expect(html).toContain('&lt;span&gt;answer HTML&lt;/span&gt;');
  expect(html).not.toContain('diagram.png');
  expect(html).not.toContain('<img');
});
