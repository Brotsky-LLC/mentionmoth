import { runNumberLabel } from '../../lib/runLabels';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { fmtDay, pct } from '../lib/format';

export const SERIES = ['#2f7d5b', '#c47a1c', '#4a6fb5', '#9b4a9a', '#b5483c', '#3f8f9b', '#7a7f2b', '#6b5bd2', '#8a6347', '#2b5d8f', '#c0569b'];

export function Bars({ rows, max, format = pct, tone }: { rows: { key: string; label: ReactNode; value: number | null; href?: string; you?: boolean; sub?: ReactNode }[]; max?: number; format?: (v: number | null) => string; tone?: (r: any) => 'hit' | 'comp' }) {
  const m = max ?? Math.max(1e-9, ...rows.map((r) => r.value ?? 0));
  return (
    <div className="flex flex-col gap-2">
      {rows.map((r) => {
        const label = r.href ? <a href={r.href} className="no-underline hover:underline">{r.label}</a> : r.label;
        const t = tone ? tone(r) : r.you === false ? 'comp' : 'hit';
        return (
          <div key={r.key} className="grid grid-cols-[minmax(110px,210px)_1fr_56px] items-center gap-2.5 text-sm">
            <span className={cn('truncate', r.you && 'font-semibold')} title={typeof r.label === 'string' ? r.label : undefined}>{label}{r.sub && <span className="ml-1 text-muted-foreground">{r.sub}</span>}</span>
            <div className="h-2 overflow-hidden rounded bg-secondary"><div className={cn('h-full rounded', t === 'hit' ? 'bg-hit' : 'bg-warning/70')} style={{ width: `${((r.value ?? 0) / m) * 100}%` }} /></div>
            <span className="text-right tabular-nums text-muted-foreground">{format(r.value)}</span>
          </div>
        );
      })}
    </div>
  );
}

type Pt = { x: string; detail?: string; at?: number; y: number | null; marker?: string; id?: string };
/** Multi-series line chart, 0–100% y axis, optional vertical markers (#38 model version changes). */
export function LineChart({ series, height = 190, onPoint, maxValue = 1, valueFormat = pct, label }: { series: { name: string; points: Pt[]; color?: string; bold?: boolean }[]; height?: number; onPoint?: (p: Pt) => void; maxValue?: number; valueFormat?: (v: number) => string; label?: string }) {
  const W = 820, H = height, L = 44, Rr = 14, T = 10, B = 26;
  const xs = series[0]?.points.map((p) => p.x) || [];
  const n = Math.max(1, xs.length - 1);
  const points = series[0]?.points || [];
  const first = points[0]?.at;
  const last = points.at(-1)?.at;
  const x = (i: number) => {
    const at = points[i]?.at;
    const position = at != null && first != null && last != null && first < last ? (at - first) / (last - first) : i / n;
    return L + position * (W - L - Rr);
  };
  const y = (v: number) => T + (1 - v / maxValue) * (H - T - B);
  const ticks = maxValue === 1 && valueFormat === pct ? [0, 0.25, 0.5, 0.75, 1]
    : [...new Set(Array.from({ length: 5 }, (_, i) => Math.round(maxValue * i / 4)))];
  let previousLabelX = -Infinity;
  const markers = series[0]?.points.map((p, i) => (p.marker ? { i, text: p.marker } : null)).filter(Boolean) as { i: number; text: string }[] || [];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={label}>
      {ticks.map((g) => (
        <g key={g}><line x1={L} x2={W - Rr} y1={y(g)} y2={y(g)} stroke="#eeece6" /><text x={L - 6} y={y(g) + 3.5} fontSize="10" textAnchor="end" fill="#7b847e">{valueFormat(g)}</text></g>
      ))}
      {markers.map((m) => (
        <g key={m.i}><line x1={x(m.i)} x2={x(m.i)} y1={T} y2={H - B} stroke="var(--ai)" strokeDasharray="3 3" /><title>{m.text}</title>
          <circle cx={x(m.i)} cy={T + 4} r={4} fill="var(--ai)" /></g>
      ))}
      {xs.map((label, i) => {
        const pos = x(i);
        if (first != null && i !== 0 && i !== xs.length - 1 && (pos - previousLabelX < 66 || x(xs.length - 1) - pos < 66)) return null;
        if (first == null && n >= 14 && i % Math.ceil(n / 12) !== 0) return null;
        previousLabelX = pos;
        return <text key={i} x={pos} y={H - 8} fontSize="10" textAnchor={i === 0 ? 'start' : i === xs.length - 1 ? 'end' : 'middle'} fill="#7b847e">{label}</text>;
      })}
      {series.map((s, si) => {
        const color = s.color || SERIES[si % SERIES.length];
        const segs: string[] = [];
        let d = '';
        s.points.forEach((p, i) => { if (p.y == null) { if (d) segs.push(d); d = ''; return; } d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)} `; });
        if (d) segs.push(d);
        return (
          <g key={s.name}>
            {segs.map((dd, k) => <path key={k} d={dd} fill="none" stroke={color} strokeWidth={s.bold ? 2.6 : 1.7} />)}
            {s.points.map((p, i) => p.y != null && (
              <circle key={i} cx={x(i)} cy={y(p.y)} r={s.bold ? 3.6 : 2.6} fill={color} className={onPoint ? 'cursor-pointer' : ''} onClick={() => onPoint?.(p)}>
                <title>{`${s.name} · ${p.detail || p.x} · ${valueFormat(p.y)}${p.marker ? `\n${p.marker}` : ''}`}</title>
              </circle>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
export const Legend = ({ items }: { items: { name: string; color: string; bold?: boolean }[] }) => (
  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
    {items.map((i) => <span key={i.name} className={cn('inline-flex items-center gap-1.5', i.bold && 'font-semibold text-foreground')}><i className="inline-block size-2.5 rounded-sm" style={{ background: i.color }} />{i.name}</span>)}
  </div>
);

export function Sparkline({ values, width = 120, height = 30 }: { values: (number | null)[]; width?: number; height?: number }) {
  const vs = values.filter((v): v is number => v != null);
  if (vs.length < 2) return <span className="text-xs text-muted-foreground">—</span>;
  const d = vs.map((v, i) => `${i ? 'L' : 'M'}${((i / (vs.length - 1)) * (width - 4) + 2).toFixed(1)},${(height - 3 - v * (height - 6)).toFixed(1)}`).join(' ');
  return <svg width={width} height={height}><path d={d} fill="none" stroke="#2f7d5b" strokeWidth="1.8" /></svg>;
}

/** Rows × columns heatmap of 0..1 values (#6). */
export function Heatmap({ rows, cols, value, cellHref, cellTitle }: { rows: { key: string; label: ReactNode }[]; cols: { key: string; label: ReactNode }[]; value: (r: string, c: string) => number | null; cellHref?: (r: string, c: string) => string | undefined; cellTitle?: (r: string, c: string) => string | undefined }) {
  const color = (v: number | null) => (v == null ? '#f5f4f0' : `rgba(47,125,91,${0.08 + v * 0.82})`);
  return (
    <div className="overflow-auto rounded-2xl border bg-card">
      <table className="w-full border-collapse text-xs">
        <thead><tr><th className="sticky left-0 bg-muted px-2.5 py-2 text-left font-semibold">&nbsp;</th>{cols.map((c) => <th key={c.key} className="min-w-[64px] bg-muted px-1.5 py-2 text-center font-semibold">{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-border/60">
              <td className="sticky left-0 whitespace-nowrap bg-card px-2.5 py-1.5 font-medium">{r.label}</td>
              {cols.map((c) => {
                const v = value(r.key, c.key);
                const h = cellHref?.(r.key, c.key);
                const inner = <span className={cn('block rounded px-1 py-1.5 text-center tabular-nums', v != null && v > 0.55 ? 'text-white' : 'text-foreground')} style={{ background: color(v) }} title={cellTitle?.(r.key, c.key)}>{v == null ? '·' : pct(v)}</span>;
                return <td key={c.key} className="p-0.5">{h ? <a href={h} className="no-underline">{inner}</a> : inner}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Horizontal 100% stacked bar (#8 position distribution). */
export function StackBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div>
      <div className="flex h-5 overflow-hidden rounded">{parts.map((p) => p.value > 0 && <div key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} title={`${p.label}: ${p.value}`} />)}</div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">{parts.map((p) => <span key={p.label} className="inline-flex items-center gap-1"><i className="inline-block size-2.5 rounded-sm" style={{ background: p.color }} />{p.label} {p.value}</span>)}</div>
    </div>
  );
}

export const runLabel = (r: { number?: number | null; created_at: string }) =>
  [runNumberLabel(r.number, ''), fmtDay(r.created_at)].filter(Boolean).join(' ') || 'Run';
