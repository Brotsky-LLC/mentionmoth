import { useMemo } from 'react';
import { Copy } from 'lucide-react';
import { api, useApi } from '../lib/api';
import { copy, fmtDate } from '../lib/format';
import { Table } from '../components/Table';
import { Button, Loading, PageHead, Pill, useToast } from '../components/ui';

// Inbox for "Send feedback" reports from @brotskyllc/prompt-this-spot
export function Feedback() {
  const { data, reload } = useApi<any[]>('/feedback');
  const toast = useToast();
  const rows = useMemo(() => (data || []).map((f) => ({ ...f, id: String(f.id), fid: f.id })), [data]);
  if (!data) return <Loading />;
  return (
    <>
      <PageHead title="Feedback inbox" sub="Reports sent with the “Send feedback” button (bottom corner of every page). Each one carries a ready-made AI prompt." />
      <Table label="Feedback" rows={rows} expand={(f) => (
        <div className="space-y-3 px-4 py-3">
          {f.screenshots?.length > 0 && <div className="flex flex-wrap gap-2">{f.screenshots.map((u: string) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="h-28 rounded border border-border" /></a>)}</div>}
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 font-mono text-[12px]">{f.prompt_text}</pre>
          <Button size="sm" icon={<Copy className="size-3.5" />} onClick={() => copy(f.prompt_text).then(() => toast({ title: 'Prompt copied' }))}>Copy AI prompt</Button>
        </div>
      )} columns={[
        { key: 'created_at', header: 'When', sortable: true, render: (v) => fmtDate(v), width: 140 },
        { key: 'category', header: 'Type', sortable: true, render: (v) => <Pill tone={v === 'bug' ? 'err' : v === 'idea' ? 'ai' : 'default'}>{v}</Pill> },
        { key: 'message', header: 'Message' },
        { key: 'pathname', header: 'Page', render: (v) => <span className="font-mono text-[12px] text-muted-foreground">{v}</span> },
        { key: 'status', header: 'Status', sortable: true, render: (v, f) => (
          <Button size="sm" variant={v === 'done' ? 'ghost' : 'default'} onClick={(e) => { e.stopPropagation(); api(`/feedback/${f.fid}`, { method: 'PUT', body: { status: v === 'done' ? 'open' : 'done' } }).then(() => reload(true)); }}>{v === 'done' ? 'Done ✓' : 'Mark done'}</Button>
        ) },
      ]} empty={<div className="py-8 text-center text-muted-foreground">No feedback yet.</div>} />
    </>
  );
}
