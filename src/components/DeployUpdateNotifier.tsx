'use client';

import { Info, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { availableVersion } from '../../lib/appVersion';
import { Button } from './ui';

const pollMs = 5 * 60 * 1000;

export function DeployUpdateNotifier({ loadedVersion }: { loadedVersion: string | null }) {
  const [offered, setOffered] = useState<string | null>(null);
  const offeredRef = useRef<string | null>(null);
  const dismissed = useRef<string | null>(null);

  useEffect(() => {
    if (!loadedVersion) return;
    const controller = new AbortController();
    let pending = false;

    async function check() {
      if (!loadedVersion || pending || offeredRef.current || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const response = await fetch('/api/version', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (controller.signal.aborted) return;
        const newest = availableVersion(loadedVersion, data?.version, dismissed.current);
        if (newest) {
          offeredRef.current = newest;
          setOffered(newest);
        }
      } catch {
        // A failed poll should never obstruct the app or trigger a reload.
      } finally {
        pending = false;
      }
    }

    void check();
    const timer = window.setInterval(check, pollMs);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [loadedVersion]);

  if (!offered) return null;
  const dismiss = () => {
    dismissed.current = offered;
    offeredRef.current = null;
    setOffered(null);
  };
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
          <Button type="button" size="sm" className="self-start sm:self-auto" onClick={() => window.location.reload()}>Refresh</Button>
        </div>
        <Button type="button" size="sm" variant="ghost" aria-label="Dismiss update notice" onClick={dismiss}>
          <X aria-hidden className="size-4" />
        </Button>
      </section>
    </div>
  );
}
