import { createRoot } from 'react-dom/client';
import { RequestApprovalButton } from '../../../src/components/RequestApprovalButton';

createRoot(document.getElementById('fixture')!).render(<main><h1>Your account isn&apos;t approved yet</h1><RequestApprovalButton /></main>);
