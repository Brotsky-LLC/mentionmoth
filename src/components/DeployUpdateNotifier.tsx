'use client';

import { type DeploymentIdentity, useDeploymentRefresh } from '@brotskyllc/vercel-deployment-refresh';
import { Info, X } from 'lucide-react';
import { Button } from './ui';

export function DeployUpdateNotifier({ deployment }: { deployment: DeploymentIdentity | null }) {
  const { availableDeployment, dismiss, reload } = useDeploymentRefresh({
    current: deployment,
    endpoint: '/api/version',
  });
  if (!availableDeployment) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-[100] flex justify-center px-4 print:hidden">
      <section aria-label="App update" data-testid="deploy-update-notice"
        className="pointer-events-auto flex w-full max-w-xl items-start gap-3 rounded-xl border border-border bg-card p-3 text-card-foreground shadow-lg sm:p-4"
        onKeyDown={(event) => { if (event.key === 'Escape') dismiss(); }}>
        <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div role="status" className="min-w-0 flex-1">
            <p className="text-sm font-semibold">A new version of MentionMoth is available</p>
            <p className="text-xs text-muted-foreground">Refresh your browser to get the latest updates.</p>
          </div>
          <Button type="button" size="sm" className="self-start sm:self-auto" onClick={reload}>Refresh</Button>
        </div>
        <Button type="button" size="sm" variant="ghost" aria-label="Dismiss update notice" onClick={dismiss}>
          <X aria-hidden className="size-4" />
        </Button>
      </section>
    </div>
  );
}
