import { useEffect } from 'react';
import { AlertTriangle, Info, XCircle } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { useLive } from '../lib/realtime';
import { ago } from '../lib/format';
import { cn } from '../lib/cn';
import { Card, Empty, Loading, PageHead } from '../components/ui';

export function Notifications({ onRead }: { onRead: () => void }) {
  const { data, reload } = useApi<any[]>('/notifications');
  useLive('notifications', null, () => reload(true)); // new alerts appear without a refresh
  useEffect(() => { if (data?.some((n) => !n.read)) api('/notifications/read', { body: {} }).then(onRead); }, [data]);
  if (!data) return <Loading />;
  return (
    <>
      <PageHead title="Alerts" sub="Visibility drops, new competitors, inaccurate claims, scheduled runs and new models. Configure rules per project; send them to Slack from Settings." />
      {!data.length ? <Empty title="No alerts yet" mote="sleep" /> : (
        <Card className="p-0">
          {data.map((n) => (
            <a key={n.id} href={n.link || '#'} className={cn('flex gap-3 border-b border-border px-4 py-3 no-underline last:border-0 hover:bg-muted/60', !n.read && 'bg-accent/40')}>
              {n.level === 'warn' ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-comp" /> : n.level === 'error' ? <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" /> : <Info className="mt-0.5 size-4 shrink-0 text-info" />}
              <div className="min-w-0 flex-1"><div className="font-medium">{n.title}</div>{n.body && <div className="text-sm text-muted-foreground">{n.body}</div>}</div>
              <div className="shrink-0 text-xs text-muted-foreground">{ago(n.created_at)}</div>
            </a>
          ))}
        </Card>
      )}
    </>
  );
}
