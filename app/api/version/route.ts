import { deploymentIdentityResponse } from '@brotskyllc/vercel-deployment-refresh/server';
import { getAppDeployment } from '../../../lib/appDeployment';
import { getAppVersion } from '../../../lib/appVersion';

export const dynamic = 'force-dynamic';

export function GET() {
  const deployment = getAppDeployment();
  return Response.json(
    { version: getAppVersion(), ...deployment },
    { headers: deploymentIdentityResponse(deployment).headers },
  );
}
