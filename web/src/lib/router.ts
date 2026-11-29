import { useEffect, useState } from 'react';

// Hash router: every view has a permalink (#16), e.g. #/p/1/a/72, #/p/1/q/5, #/p/1/reports/gaps?web=on
export type Route = { path: string[]; query: URLSearchParams; raw: string };

function parse(): Route {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [p, q = ''] = raw.split('?');
  return { path: p.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q), raw };
}

export function useRoute(): Route {
  const [r, setR] = useState(parse);
  useEffect(() => {
    const on = () => { setR(parse()); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export const go = (to: string) => { location.hash = to.startsWith('#') ? to : `#${to}`; };

/** Update query params on the current route (filters, #23). */
export function setQuery(updates: Record<string, string | null | undefined>) {
  const { path, query } = parse();
  for (const [k, v] of Object.entries(updates)) (v == null || v === '') ? query.delete(k) : query.set(k, v);
  const s = query.toString();
  location.hash = `#/${path.map(encodeURIComponent).join('/')}${s ? `?${s}` : ''}`;
}

export const href = (...parts: (string | number)[]) => `#/${parts.map((p) => encodeURIComponent(String(p))).join('/')}`;
