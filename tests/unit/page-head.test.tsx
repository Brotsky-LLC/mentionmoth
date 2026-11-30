import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageHead } from '../../src/components/ui';
import { ProjectIcon } from '../../src/components/ProjectIcon';

test('PageHead places the decorative project icon beside the accessible heading', () => {
  const icon = <ProjectIcon project={{ id: 'prj_test', name: 'Missing logo' }} />;
  const html = renderToStaticMarkup(<PageHead title="Missing logo" icon={icon} sub="Description" />);
  expect(html).toMatch(/<span data-testid="project-icon" aria-hidden="true"[^>]*><span data-testid="project-icon-fallback">M<\/span><\/span><h1[^>]*>Missing logo<\/h1>/);
  expect(html).toContain('Description');
});

test('PageHead still renders a standard heading without an icon', () => {
  const html = renderToStaticMarkup(<PageHead title="All projects" />);
  expect(html).toMatch(/<h1[^>]*>All projects<\/h1>/);
  expect(html).not.toContain('project-icon');
});
