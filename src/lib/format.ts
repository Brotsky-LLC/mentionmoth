export const pct = (v: number | null | undefined, digits = 0) => (v == null || Number.isNaN(v) ? '—' : `${(v * 100).toFixed(digits)}%`);
export const money = (v: number | null | undefined) =>
  v == null ? '—' : v === 0 ? '$0' : v < 0.01 ? `$${v.toFixed(4)}` : v < 10 ? `$${v.toFixed(2)}` : `$${v.toFixed(0)}`;
export const num = (v: number | null | undefined, d = 1) => (v == null ? '—' : v.toFixed(d));
export const shortModel = (id: string) => id.replace(/^~/, '').replace(/^auto:/, 'auto/').split('/').pop() || id;
export const toDate = (s?: string | null) => (s ? new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z') : null);
export const fmtDate = (s?: string | null) =>
  toDate(s)?.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) ?? '';
export const fmtDay = (s?: string | null) => toDate(s)?.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) ?? '';
export const ago = (s?: string | null) => {
  const d = toDate(s);
  if (!d) return '';
  const m = Math.round((Date.now() - d.getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
};
export const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
export const favicon = (u: string) => `https://www.google.com/s2/favicons?sz=32&domain=${encodeURIComponent(hostOf(u))}`;
export const delta = (a?: number | null, b?: number | null) => (a == null || b == null ? null : (b - a) * 100);
export const download = (url: string) => { const a = document.createElement('a'); a.href = url; a.click(); };
export const copy = async (text: string) => { await navigator.clipboard.writeText(text); };
