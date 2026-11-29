// Every /api/* request goes to the shared route table in lib/api.js.
import { dispatch } from '../../../lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const handle = (req: Request) => dispatch(req);
export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
