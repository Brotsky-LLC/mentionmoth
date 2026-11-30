// Project schedules, shared by the server (lib/automation.js decides when to start runs) and the browser (the
// Settings preview), so "next run" always means the same thing. No imports. All times are wall-clock times in the
// schedule's own time zone (IANA name, e.g. America/Los_Angeles), DST included.

export type Freq = 'off' | 'hours' | 'daily' | 'weekdays' | 'days' | 'weekly' | 'monthly';
export type Schedule = {
  freq?: Freq;
  every?: number; // 'hours': every N hours (1, 2, 3, 4, 6, 8, 12), starting at midnight
  hour?: number; // 0–23
  minute?: number; // 0, 15, 30, 45
  days?: number[]; // 'days': 0 = Sunday … 6 = Saturday
  dow?: number; // 'weekly' (older schedules): one day
  dom?: number; // 'monthly': day of month 1–28, or 0 = last day
  tz?: string; // IANA zone. Older schedules have none: they ran in UTC on the server, so that stays the default.
  paused?: boolean;
  web?: boolean | 'both'; // false = off, true = on, 'both' = one run each way
  samples?: number;
  tags?: string[];
  model_ids?: string[];
  gaps_only?: boolean;
  personas?: string[];
};

export const HOUR_STEPS = [1, 2, 3, 4, 6, 8, 12];
const DAY_MS = 86_400_000;

/** Offset of `tz` from UTC at instant `t`, in ms (positive east of UTC). */
function offset(t: number, tz: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(t)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return asUtc - Math.floor(t / 1000) * 1000;
}
/** The instant when the wall clock in `tz` reads y-m-d h:min (a time skipped by DST moves forward an hour). */
function zoned(y: number, m: number, d: number, h: number, min: number, tz: string) {
  const guess = Date.UTC(y, m, d, h, min);
  let t = guess - offset(guess, tz);
  t = guess - offset(t, tz);
  return t;
}
/** Calendar date in `tz` at instant `t`: { y, m (0-based), d, dow }. */
function dateIn(t: number, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' })
    .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month - 1, d: +p.day, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

export function validZone(tz?: string) {
  if (!tz) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}
const zoneOf = (s: Schedule) => (validZone(s.tz) ? s.tz! : 'UTC');
export const isActive = (s?: Schedule | null) => !!s && !s.paused && !!s.freq && s.freq !== 'off'
  && (s.freq !== 'days' || !!s.days?.length);

/** Does this calendar day get runs? */
function dayMatches(s: Schedule, y: number, m: number, d: number, dow: number) {
  switch (s.freq) {
    case 'hours': case 'daily': return true;
    case 'weekdays': return dow >= 1 && dow <= 5;
    case 'days': return (s.days || []).includes(dow);
    case 'weekly': return dow === Number(s.dow ?? 1);
    case 'monthly': {
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const want = Number(s.dom ?? 1);
      return d === (want <= 0 ? last : Math.min(want, last));
    }
    default: return false;
  }
}
/** Hours of the day that get a run. */
function hoursOf(s: Schedule) {
  if (s.freq === 'hours') {
    const every = HOUR_STEPS.includes(Number(s.every)) ? Number(s.every) : 4;
    return Array.from({ length: 24 / every }, (_, i) => i * every);
  }
  return [Math.min(23, Math.max(0, Number(s.hour ?? 9)))];
}

/** Scheduled instants (ms) from `from` (exclusive) going forward, at most `count`. */
export function upcoming(s: Schedule, from: number, count = 5): number[] {
  if (!isActive(s)) return [];
  const tz = zoneOf(s);
  const minute = [0, 15, 30, 45].includes(Number(s.minute)) ? Number(s.minute) : 0;
  const out: number[] = [];
  for (let i = 0; i < 400 && out.length < count; i++) {
    const { y, m, d, dow } = dateIn(from + i * DAY_MS, tz);
    if (!dayMatches(s, y, m, d, dow)) continue;
    for (const h of hoursOf(s)) {
      const t = zoned(y, m, d, h, minute, tz);
      if (t > from && !out.includes(t)) out.push(t);
    }
    out.sort((a, b) => a - b);
  }
  return out.slice(0, count);
}

/** The latest scheduled instant at or before `now`, within the last ~35 days (null if none). */
export function previous(s: Schedule, now: number): number | null {
  if (!isActive(s)) return null;
  const list = upcoming(s, now - 35 * DAY_MS, 2000).filter((t) => t <= now);
  return list.length ? list[list.length - 1] : null;
}

/**
 * Should a run start now? Yes when a scheduled time has passed since the last scheduled run started. A run that was
 * missed (server asleep) is made up once, not once per missed slot, and only if it's less than a day late.
 */
export function isDue(s: Schedule, lastAt: string | number | null | undefined, now: number = Date.now()) {
  const prev = previous(s, now);
  if (prev == null || now - prev > DAY_MS) return false;
  const last = lastAt == null ? null : typeof lastAt === 'number' ? lastAt : Date.parse(String(lastAt).includes('T') || String(lastAt).endsWith('Z') ? String(lastAt) : `${String(lastAt).replace(' ', 'T')}Z`);
  return last == null || Number.isNaN(last) || last < prev;
}

export const nextRunAt = (s: Schedule, now: number = Date.now()) => {
  const [t] = upcoming(s, now, 1);
  return t == null ? null : new Date(t).toISOString();
};

/** "Every 4 hours", "Weekdays at 9:00 AM", "Monthly on the last day at 6:30 PM (America/New_York)". */
export function describe(s: Schedule, locale?: string) {
  if (!s?.freq || s.freq === 'off') return 'Off';
  const tz = zoneOf(s);
  const at = new Date(Date.UTC(2000, 0, 1, Number(s.hour ?? 9), Number(s.minute ?? 0))).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  const days = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  const base = s.freq === 'hours' ? `Every ${s.every || 4} hour${Number(s.every) === 1 ? '' : 's'}`
    : s.freq === 'daily' ? `Daily at ${at}`
    : s.freq === 'weekdays' ? `Weekdays at ${at}`
    : s.freq === 'days' ? `${(s.days || []).slice().sort().map((d) => days[d]).join(', ') || 'No days picked'} at ${at}`
    : s.freq === 'weekly' ? `${days[Number(s.dow ?? 1)]} at ${at}`
    : `Monthly on ${Number(s.dom ?? 1) <= 0 ? 'the last day' : `day ${s.dom}`} at ${at}`;
  return `${s.paused ? 'Paused: ' : ''}${base} (${tz})`;
}
