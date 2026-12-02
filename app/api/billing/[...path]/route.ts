import { extensionRoutes } from '../../../../lib/extensions/routes';

// Billing provider routes (lib/extensions/billing.js). Self-hosted installs answer 404.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const { GET, POST, PUT, PATCH, DELETE } = extensionRoutes('billing');
