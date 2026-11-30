import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReportAnswers } from '../../src/components/ReportAnswers';
import { siteUrl, type ReportAppendix } from '../../src/lib/evidence';
import { parseReportMarkdown } from '../../src/lib/markdown';

test('evidence Markdown keeps emphasis, lists, line breaks, tables and code', () => {
  const html = parseReportMarkdown([
    '## Recommendation', '', 'Choose **Example** for *reviews*.', 'A separate line.', '',
    '1. Check each repo', '2. Open `README.md`', '', '| Tool | Use |', '| --- | --- |', '| Example | Reviews |', '',
    '```text', 'one line', 'another line', '```',
  ].join('\n'));
  expect(html).toContain('<h5>Recommendation</h5>');
  expect(html).toContain('<strong>Example</strong> for <em>reviews</em>.<br>A separate line.');
  expect(html).toContain('<li>Open <code>README.md</code></li>');
  expect(html).toContain('<td>Reviews</td>');
  expect(html).toContain('one line\nanother line\n</code></pre>');
});

test('report rendering retains text but does not emit raw HTML or image loads', () => {
  const html = parseReportMarkdown('Keep <span>this text</span> and ![Chart caption](https://example.test/chart.png).\n\n![ ](https://example.test/diagram.png)');
  expect(html).toContain('&lt;span&gt;this text&lt;/span&gt;');
  expect(html).toContain('Chart caption');
  expect(html).toContain('[Image]');
  expect(html).not.toContain('<img');
  expect(html).not.toContain('.png');
});

test('an evidence header links the normalized project website or omits it', () => {
  const data: ReportAppendix = {
    models: [{ id: 'm', name: 'Fixture' }],
    questions: [{ id: 'q', text: 'What is Example?', cells: [{
      mentions: 0, samples: 1, position: null, cited: false, inaccurate: false,
      competitors: [], answers: [{ id: 'a', content: null }],
    }] }],
  };
  const header = (domain: string) => renderToStaticMarkup(<ReportAnswers data={data} brand="Example" site={siteUrl(domain)} />).match(/<header[\s\S]*?<\/header>/)?.[0];
  expect(header('example.test/guides/overview')).toMatch(/href="https:\/\/example\.test\/guides\/overview"[^>]*>https:\/\/example\.test\/guides\/overview<\/a>/);
  for (const domain of ['', 'no website']) {
    expect(header(domain)).toContain(' · Example</div>');
    expect(header(domain)).not.toContain('href=');
  }
});
