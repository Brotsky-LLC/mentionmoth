import { createRoot } from 'react-dom/client';
import { PlansAndUsage } from '../../../src/views/PlansAndUsage';

const el = document.getElementById('fixture')!;
const slug = el.dataset.slug!;
createRoot(el).render(<PlansAndUsage organization={{
  slug, name: slug === 'brotsky' ? 'Brotsky' : 'AEGIS', role: el.dataset.role === 'member' ? 'member' : 'owner',
  usage: { plan: 'free', used: 2, limit: 1 },
}} />);
