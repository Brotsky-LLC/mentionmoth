import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2, X } from 'lucide-react';
import { cn } from '../lib/cn';

// ---------- buttons & inputs ----------
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'ghost' | 'danger' | 'ai'; size?: 'sm' | 'md'; loading?: boolean; icon?: ReactNode };
export function Button({ variant = 'default', size = 'md', loading, icon, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : 'h-8.5 px-3.5 text-[13.5px]',
        variant === 'default' && 'border-border bg-card hover:bg-muted',
        variant === 'primary' && 'border-primary bg-primary text-primary-foreground hover:bg-primary/90',
        variant === 'ghost' && 'border-transparent bg-transparent hover:bg-muted',
        variant === 'danger' && 'border-border bg-card text-destructive hover:bg-err-soft',
        variant === 'ai' && 'border-[#cbbcf5] bg-[#f3efff] text-[#4a3596] hover:bg-[#e9e2ff]',
        className,
      )}
    >
      {loading ? <Loader2 className="size-3.5 animate-spin" /> : icon}
      {children}
    </button>
  );
}
export const LinkButton = ({ href, className, children, variant = 'default', ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: 'default' | 'primary' | 'ghost' }) => (
  <a href={href} {...rest} className={cn('inline-flex h-8.5 items-center gap-1.5 whitespace-nowrap rounded-md border px-3.5 text-[13.5px] font-medium no-underline transition-colors',
    variant === 'primary' ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90' : variant === 'ghost' ? 'border-transparent hover:bg-muted' : 'border-border bg-card hover:bg-muted', className)}>{children}</a>
);

export const Input = ({ className, ...p }: React.InputHTMLAttributes<HTMLInputElement>) => (
  <input {...p} className={cn('h-8.5 w-full rounded-md border border-input bg-card px-2.5 text-[13.5px] outline-none focus:border-primary focus:ring-2 focus:ring-ring/30', className)} />
);
export const Textarea = ({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cn('w-full rounded-md border border-input bg-card px-2.5 py-2 text-[13.5px] outline-none focus:border-primary focus:ring-2 focus:ring-ring/30', className)} />
);
export const Select = ({ className, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={cn('h-8.5 rounded-md border border-input bg-card px-2 text-[13.5px] outline-none focus:border-primary', className)}>{children}</select>
);
export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('mb-3.5 flex flex-col gap-1.5', className)}>
      <span className="text-[13px] font-semibold">{label}{hint && <span className="ml-1.5 font-normal text-muted-foreground">{hint}</span>}</span>
      {children}
    </label>
  );
}
export const Check = ({ label, className, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) => (
  <label className={cn('flex cursor-pointer items-center gap-2 text-[13.5px]', className)}>
    <input type="checkbox" {...p} className="size-4 accent-[var(--primary)]" />
    <span>{label}</span>
  </label>
);

// ---------- layout bits ----------
export const Card = ({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('rounded-lg border border-border bg-card p-4', className)}>{children}</div>
);
export function CardHead({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
      <div className="flex items-center gap-2 text-[12px] text-muted-foreground">{sub}{right}</div>
    </div>
  );
}
export function Kpi({ label, value, sub, tone, href }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'up' | 'down' | null; href?: string }) {
  const body = (
    <>
      <div className="text-[12px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-[26px] font-semibold tracking-tight tabular-nums">{value}</div>
      {sub && <div className={cn('text-[12px] text-muted-foreground', tone === 'up' && 'text-hit', tone === 'down' && 'text-destructive')}>{sub}</div>}
    </>
  );
  return href ? <a href={href} className="block rounded-lg border border-border bg-card p-4 no-underline hover:border-ring">{body}</a> : <Card>{body}</Card>;
}
export function Pill({ children, tone = 'default', className, title }: { children: ReactNode; tone?: 'default' | 'ok' | 'warn' | 'err' | 'info' | 'ai'; className?: string; title?: string }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-px text-[11.5px] font-medium',
      tone === 'default' && 'bg-secondary text-muted-foreground', tone === 'ok' && 'bg-hit-soft text-hit', tone === 'warn' && 'bg-comp-soft text-comp',
      tone === 'err' && 'bg-err-soft text-destructive', tone === 'info' && 'bg-[#e2ebf7] text-[#2d5c99]', tone === 'ai' && 'bg-[#f3efff] text-[#4a3596]', className)}>{children}</span>
  );
}
export function PageHead({ title, sub, actions, crumbs }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; crumbs?: { label: string; href?: string }[] }) {
  return (
    <div className="mb-5">
      {crumbs && crumbs.length > 0 && (
        <nav className="mb-1.5 flex flex-wrap items-center gap-1 text-[12.5px] text-muted-foreground" aria-label="Breadcrumb">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <span className="opacity-50">/</span>}
              {c.href ? <a href={c.href} className="no-underline hover:text-foreground">{c.label}</a> : <span>{c.label}</span>}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0"><h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>{sub && <div className="mt-1 max-w-[75ch] text-muted-foreground">{sub}</div>}</div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
export function Tabs({ items, active }: { items: { key: string; label: ReactNode; href: string }[]; active: string }) {
  return (
    <nav className="mb-5 flex gap-0.5 overflow-x-auto border-b border-border">
      {items.map((t) => (
        <a key={t.key} href={t.href} className={cn('-mb-px whitespace-nowrap border-b-2 px-3.5 py-2 no-underline', active === t.key ? 'border-primary font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>{t.label}</a>
      ))}
    </nav>
  );
}
export const Spinner = ({ className }: { className?: string }) => <Loader2 className={cn('size-4 animate-spin text-muted-foreground', className)} />;
export const Loading = ({ label = 'Loading…' }: { label?: string }) => <div className="flex items-center gap-2 py-10 text-muted-foreground"><Spinner /> {label}</div>;
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-5 py-14 text-center text-muted-foreground">
      <h2 className="mb-1.5 text-[17px] font-semibold text-foreground">{title}</h2>
      {children && <div className="mx-auto mb-4 max-w-[56ch]">{children}</div>}
      {action}
    </div>
  );
}
export const ErrorBox = ({ error }: { error: string }) => <div className="rounded-lg border border-[#f0c8c2] bg-err-soft px-4 py-3 text-destructive">{error}</div>;

// ---------- modal ----------
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose}
      className={cn('m-auto rounded-xl border-0 p-0 shadow-2xl backdrop:bg-black/35', wide ? 'w-[min(860px,94vw)]' : 'w-[min(580px,94vw)]')}>
      {open && (
        <div className="flex max-h-[86vh] flex-col">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h2 className="text-[16px] font-semibold">{title}</h2>
            <button className="rounded p-1 hover:bg-muted" onClick={onClose} aria-label="Close"><X className="size-4" /></button>
          </div>
          <div className="overflow-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

// ---------- toasts ----------
type Toast = { id: number; title: string; description?: string; variant?: 'default' | 'destructive' };
const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { ...t, id }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.variant === 'destructive' ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="no-print pointer-events-none fixed bottom-5 left-1/2 z-[100] flex -translate-x-1/2 flex-col items-center gap-2">
        {items.map((t) => (
          <div key={t.id} className={cn('pointer-events-auto rounded-lg px-4 py-2.5 text-[13px] text-white shadow-lg animate-in fade-in-0 slide-in-from-bottom-2', t.variant === 'destructive' ? 'bg-destructive' : 'bg-[#1d2320]')}>
            <div className="font-medium">{t.title}</div>
            {t.description && <div className="opacity-80">{t.description}</div>}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Wraps an async action with loading state + error toast. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async <T,>(key: string, fn: () => Promise<T>, success?: string | ((r: T) => string)): Promise<T | undefined> => {
    setBusy(key);
    try {
      const r = await fn();
      if (success) toast({ title: typeof success === 'function' ? success(r) : success });
      return r;
    } catch (e: any) {
      toast({ title: e.message || 'Something went wrong', variant: 'destructive' });
      return undefined;
    } finally {
      setBusy(null);
    }
  }, [toast]);
  return { busy, run };
}
