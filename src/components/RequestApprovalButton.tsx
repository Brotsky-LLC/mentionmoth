'use client';

import { useState } from 'react';

/** On the not-approved page: asks the MentionMoth admins again. The server rate-limits it. */
export function RequestApprovalButton() {
  const [state, setState] = useState<{ busy: boolean; message: string; ok: boolean }>({ busy: false, message: '', ok: false });
  async function send() {
    if (state.busy) return;
    setState({ busy: true, message: '', ok: false });
    try {
      const response = await fetch('/api/access-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Couldn’t send your request. Try again in a moment.');
      setState({ busy: false, ok: true, message: 'Request sent. A MentionMoth admin will get an email.' });
    } catch (error) {
      setState({ busy: false, ok: false, message: error instanceof Error ? error.message : 'Couldn’t send your request.' });
    }
  }
  return <div className="mt-5">
    <button type="button" onClick={() => void send()} disabled={state.busy}
      className="h-10 w-full rounded-lg border border-[#6246CE] font-semibold text-[#6246CE] text-sm disabled:opacity-60">
      {state.busy ? 'Sending…' : 'Re-send approval request'}
    </button>
    {state.message && <p role={state.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${state.ok ? 'text-[#4A4560]' : 'text-[#B42318]'}`}>{state.message}</p>}
  </div>;
}
