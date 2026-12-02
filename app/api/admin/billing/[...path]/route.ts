import { extensionRoutes } from '../../../../../lib/extensions/routes';

// Billing provider admin routes. economics/ and ai-requests/ are core routes and take precedence.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const { GET, POST, PUT, PATCH, DELETE } = extensionRoutes('admin');
