import { createRoot } from 'react-dom/client';
import { OrganizationDirectory, type DirectoryProject } from '../../../src/components/OrganizationDirectory';

const active = { name: 'Brotsky fixture', slug: 'brotsky-fixture', role: 'member' as const };
const container = document.getElementById('fixture')!;
const projects: DirectoryProject[] = JSON.parse(container.dataset.projects!);
createRoot(container).render(
  <OrganizationDirectory organizations={[active]} active={active} projects={projects} verified trackerAccess backLink />,
);
