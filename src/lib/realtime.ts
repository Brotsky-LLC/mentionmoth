// Live updates with Neon Realtime (see lib/realtime.js). A view calls useLive(topic, id, reload): when the topic's rows
// change in Postgres, `reload` runs (throttled), so the view refetches through the normal API. useLive returns whether
// the subscription is live; views keep polling only while it isn't (realtime off locally, connecting, or failed).
import { useEffect, useRef, useState } from 'react';
import { api } from './api';

type Sealed = { capability: string; expiresAt: number; queryFingerprint: string };
type SealResponse = { enabled: false } | { enabled: true; url: string; sealed: Sealed };
export type LiveTopic = 'project-runs' | 'run' | 'response' | 'project-scoring' | 'notifications' | 'projects' | 'members';

let disabled = false; // the server said realtime is off: stop asking for this page load
let clientPromise: Promise<any> | null = null;
let clientUrl = '';

const seal = (topic: LiveTopic, id?: number | null) =>
  api<SealResponse>('/realtime/seal', { body: { topic, id: id ?? undefined } });

async function getClient(url: string) {
  if (!clientPromise || clientUrl !== url) {
    clientUrl = url;
    clientPromise = import('@neon/realtime/client').then(({ createRealtimeClient }) => createRealtimeClient({ url }));
  }
  return clientPromise;
}
/** Drop a client that failed for good (all its subscriptions are in error); the next subscribe makes a new one. */
function resetClient(c: any) {
  clientPromise?.then((current) => { if (current === c) { clientPromise = null; try { c.close(); } catch { /* already closed */ } } });
}

/**
 * Subscribe to a live topic. `onChange` runs when its rows change (at most about once a second while they keep
 * changing). Pass `enabled: false` (or a null id for an id topic) to stay idle.
 */
export function useLive(topic: LiveTopic, id: number | null | undefined, onChange: () => void, enabled = true) {
  const [live, setLive] = useState(false);
  const cb = useRef(onChange);
  cb.current = onChange;
  const needsId = topic !== 'notifications' && topic !== 'projects' && topic !== 'members';

  useEffect(() => {
    if (!enabled || disabled || (needsId && !id)) { setLive(false); return; }
    let stopped = false;
    let sub: any = null;
    let controller: any = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;

    // Throttle: fire now, then at most once per second while changes keep coming.
    let last = 0;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const fire = () => {
      const wait = 1000 - (Date.now() - last);
      if (wait <= 0) { last = Date.now(); cb.current(); return; }
      if (!pending) pending = setTimeout(() => { pending = undefined; last = Date.now(); cb.current(); }, wait);
    };

    const start = async () => {
      try {
        const first = await seal(topic, id);
        if (stopped) return;
        if (!first.enabled) { disabled = true; return; }
        const [client, { QueryRefreshController }] = await Promise.all([getClient(first.url), import('@neon/realtime/client')]);
        if (stopped) return;
        sub = client.subscribe(first.sealed);
        // Fire when the rows change (the first live result too: it covers changes between the page's fetch and the
        // subscription). Status-only updates, such as a renewal, keep the same rows and don't refetch.
        let lastData: unknown;
        sub.onChange((snap: any) => {
          if (snap.status !== 'live' || snap.data === undefined || snap.data === lastData) return;
          lastData = snap.data;
          failures = 0;
          fire();
        });
        sub.onStateChange((state: any) => {
          const status = state.status;
          setLive(status === 'live');
          if (status === 'error' && !stopped) {
            failures++;
            if (failures >= 2) resetClient(client);
            restart();
          }
        });
        controller = new QueryRefreshController({
          query: first.sealed,
          refreshQuery: async () => {
            const next = await seal(topic, id);
            if (!next.enabled) throw new Error('Realtime turned off');
            return next.sealed;
          },
          renewSubscription: (q: any) => sub.renew(q),
          onRefreshExhausted: () => restart(),
          subscription: sub,
        });
        controller.start();
      } catch {
        if (!stopped) { failures++; restart(); }
      }
    };
    const cleanup = () => {
      try { controller?.stop(); } catch { /* ignore */ }
      try { sub?.unsubscribe(); } catch { /* ignore */ }
      controller = null; sub = null;
    };
    const restart = () => {
      cleanup();
      setLive(false);
      clearTimeout(retry);
      retry = setTimeout(() => { if (!stopped) start(); }, Math.min(30_000, 2000 * 2 ** Math.min(failures, 4)));
    };

    start();
    return () => { stopped = true; clearTimeout(retry); clearTimeout(pending); cleanup(); setLive(false); };
  }, [topic, id, enabled, needsId]);

  return live;
}
