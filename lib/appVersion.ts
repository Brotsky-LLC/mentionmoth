// A deployment ID also changes when Vercel redeploys the same commit.
const deploymentId = /^dpl_[A-Za-z0-9]{1,120}$/;
const gitSha = /^[a-f0-9]{40}$/i;

export function getAppVersion(env: NodeJS.ProcessEnv = process.env): string | null {
  const id = env.VERCEL_DEPLOYMENT_ID;
  if (id && deploymentId.test(id)) return id;
  const sha = env.VERCEL_GIT_COMMIT_SHA;
  return sha && gitSha.test(sha) ? sha.toLowerCase() : null;
}

export function availableVersion(loaded: string, latest: unknown, dismissed: string | null): string | null {
  if (typeof latest !== 'string' || latest === loaded || latest === dismissed) return null;
  // Don't compare one kind of ID with another; a missing env config isn't an update.
  return (deploymentId.test(loaded) && deploymentId.test(latest)) || (gitSha.test(loaded) && gitSha.test(latest))
    ? latest : null;
}
