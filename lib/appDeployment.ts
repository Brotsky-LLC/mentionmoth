import { getVercelDeploymentIdentity } from '@brotskyllc/vercel-deployment-refresh/server';
import { getAppVersion } from './appVersion';

export function getAppDeployment(env: NodeJS.ProcessEnv = process.env) {
  const deployment = getVercelDeploymentIdentity(env);
  if (deployment || env.VERCEL_ENV || env.VERCEL_TARGET_ENV) return deployment;

  const id = getAppVersion(env);
  return id ? { id, scope: 'local' } : null;
}
