import { createRoot } from 'react-dom/client';
import { OwnedStripeSandboxBilling } from '../../../src/views/StripeSandboxBilling';

const el = document.getElementById('fixture')!;
createRoot(el).render(<OwnedStripeSandboxBilling orgSlug={el.dataset.slug!} />);
