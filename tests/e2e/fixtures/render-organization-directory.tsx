import { renderToStaticMarkup } from 'react-dom/server';
import { OrganizationDirectory } from '../../../src/components/OrganizationDirectory';

const project = JSON.parse(process.argv[2]);
const active = { name: 'Brotsky fixture', slug: 'brotsky-fixture', role: 'member' as const };
process.stdout.write(renderToStaticMarkup(
  <OrganizationDirectory organizations={[active]} active={active} projects={[project]} verified trackerAccess backLink />,
));
