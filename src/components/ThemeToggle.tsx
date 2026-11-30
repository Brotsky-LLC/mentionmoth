'use client';
// Light / Dark / System. Saved per browser (localStorage "mm-theme"); app/layout.tsx applies it before first paint.
import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '../lib/cn';

export type Theme = 'light' | 'dark' | 'system';
const KEY = 'mm-theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function readTheme(): Theme {
  try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'system'; } catch { return 'system'; }
}
export function applyTheme(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && media().matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

const OPTIONS: { value: Theme; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
];

export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>('system');
  useEffect(() => { setTheme(readTheme()); }, []);
  // "System" follows the OS when it changes.
  useEffect(() => {
    if (theme !== 'system') return;
    const m = media();
    const f = () => applyTheme('system');
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [theme]);
  const choose = (t: Theme) => {
    setTheme(t);
    try { t === 'system' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, t); } catch { /* private mode: still applies for this page */ }
    applyTheme(t);
  };
  return (
    <div role="radiogroup" aria-label="Theme" className={cn('inline-flex rounded-lg border border-border bg-background p-0.5', className)}>
      {OPTIONS.map(({ value, label, Icon }) => (
        <button key={value} type="button" role="radio" aria-checked={theme === value} aria-label={label} title={label}
          onClick={() => choose(value)}
          className={cn('inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground',
            theme === value && 'bg-secondary text-foreground shadow-xs')}>
          <Icon className="size-3.5" />
        </button>
      ))}
    </div>
  );
}
