import { createRoot } from 'react-dom/client';
import { OrganizationDirectory } from '../../../src/components/OrganizationDirectory';

// Clerk is absent in the local suite: mount the real directory with membership data from the page.
const container = document.getElementById('fixture')!;
const { organizations, active, projects } = JSON.parse(container.dataset.config!);
createRoot(container).render(
  <OrganizationDirectory organizations={organizations} active={active} projects={projects} verified trackerAccess backLink />,
);
