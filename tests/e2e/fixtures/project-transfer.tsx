import { createRoot } from 'react-dom/client';
import { ProjectTransferCard } from '../../../src/components/ProjectTransferCard';

const container = document.getElementById('fixture')!;
createRoot(container).render(<ProjectTransferCard {...JSON.parse(container.dataset.props!)} />);
