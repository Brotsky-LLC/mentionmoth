// App UI layer built on coss ui (vendored in src/coss, from cosscom/ui).
// Pages import these thin adapters so the whole app speaks one component language.
import { Children, isValidElement, useCallback, type ReactNode } from 'react';
import { Button as CossButton } from '@coss/ui/components/button';
import { Badge } from '@coss/ui/components/badge';
import { Card as CossCard } from '@coss/ui/components/card';
import { Input as CossInput } from '@coss/ui/components/input';
import { Textarea as CossTextarea } from '@coss/ui/components/textarea';
import { Label } from '@coss/ui/components/label';
import { Checkbox } from '@coss/ui/components/checkbox';
import { Select as CossSelect, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@coss/ui/components/select';
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@coss/ui/components/dialog';
import { Tabs as CossTabs, TabsList, TabsTab } from '@coss/ui/components/tabs';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@coss/ui/components/breadcrumb';
import { Mote, type MotePose } from './mote/Mote';
import { Empty as CossEmpty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@coss/ui/components/empty';
import { Alert, AlertDescription } from '@coss/ui/components/alert';
import { Spinner as CossSpinner } from '@coss/ui/components/spinner';
import { ToastProvider as CossToastProvider, toastManager } from '@coss/ui/components/toast';
import { TooltipProvider } from '@coss/ui/components/tooltip';
import { cn } from '../lib/cn';
import { useState } from 'react';

// ---------- buttons ----------
type Variant = 'default' | 'primary' | 'ghost' | 'danger' | 'ai';
const variantMap: Record<Variant, 'outline' | 'default' | 'ghost' | 'destructive-outline'> = {
  default: 'outline', primary: 'default', ghost: 'ghost', danger: 'destructive-outline', ai: 'outline',
};
const aiClass = cn(
  'border-ai/20 bg-ai-soft text-ai hover:bg-ai-soft/70',
  'dark:border-violet-500 dark:bg-violet-950 dark:text-violet-200',
  'dark:hover:border-violet-400 dark:hover:bg-violet-900 dark:data-pressed:bg-violet-900 dark:focus-visible:ring-violet-300',
);

type BtnProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
  variant?: Variant; size?: 'sm' | 'md'; loading?: boolean; icon?: ReactNode; type?: 'button' | 'submit' | 'reset';
};
export function Button({ variant = 'default', size = 'md', loading, icon, className, children, ...rest }: BtnProps) {
  return (
    <CossButton {...(rest as any)} variant={variantMap[variant]} size={size === 'sm' ? 'sm' : 'default'} loading={loading}
      className={cn(variant === 'ai' && aiClass, className)}>
      {icon}{children}
    </CossButton>
  );
}
export function LinkButton({ href, className, children, variant = 'default', ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: Variant }) {
  return <CossButton variant={variantMap[variant]} className={cn('no-underline', variant === 'ai' && aiClass, className)} render={<a href={href} {...rest} />}>{children}</CossButton>;
}

// ---------- inputs ----------
export const Input = ({ className, size, ...p }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> & { size?: 'sm' | 'default' | 'lg' }) => (
  <CossInput {...(p as any)} size={size} className={className} />
);
export const Textarea = ({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <CossTextarea {...(p as any)} className={className} />;

/**
 * Select with a native-like API (<option> children, onChange(e)), rendered with coss Select.
 */
export function Select({ value, onChange, children, className, title, 'aria-label': ariaLabel, size }: {
  value?: string | number; onChange?: (e: { target: { value: string } }) => void; children: ReactNode; className?: string; title?: string; 'aria-label'?: string; size?: 'sm' | 'default';
}) {
  const items: { value: string; label: ReactNode; disabled?: boolean }[] = [];
  Children.forEach(children, (c: any) => {
    if (!isValidElement(c)) return;
    const props: any = c.props;
    const v = props.value !== undefined ? String(props.value) : typeof props.children === 'string' ? props.children : String(props.children ?? '');
    items.push({ value: v, label: props.children, disabled: props.disabled });
  });
  const val = value === undefined ? undefined : String(value);
  return (
    <CossSelect items={items.map((i) => ({ value: i.value, label: i.label }))} value={val} onValueChange={(v: any) => onChange?.({ target: { value: v == null ? '' : String(v) } })}>
      <SelectTrigger size={size} className={cn('w-auto min-w-32', className)} title={title} aria-label={ariaLabel}><SelectValue /></SelectTrigger>
      <SelectPopup>{items.map((i) => <SelectItem key={i.value} value={i.value} disabled={i.disabled}>{i.label}</SelectItem>)}</SelectPopup>
    </CossSelect>
  );
}

export function Field({ label, hint, action, children, className }: { label: ReactNode; hint?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-4 flex flex-col gap-2', className)}>
      {action ? (
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <Label>{label}</Label>
            {hint && <span className="text-muted-foreground text-xs">{hint}</span>}
          </div>
          <span className="shrink-0">{action}</span>
        </div>
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <Label>{label}</Label>
          {hint && <span className="text-muted-foreground text-xs">{hint}</span>}
        </div>
      )}
      {children}
    </div>
  );
}

export function Check({ label, className, checked, onChange, disabled }: { label: ReactNode; className?: string; checked?: boolean; onChange?: (e: { target: { checked: boolean } }) => void; disabled?: boolean }) {
  return (
    <Label className={cn('cursor-pointer font-normal', className)}>
      <Checkbox checked={!!checked} disabled={disabled} onCheckedChange={(v) => onChange?.({ target: { checked: !!v } })} />
      <span>{label}</span>
    </Label>
  );
}

// ---------- layout ----------
export const Card = ({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <CossCard {...(p as any)} className={cn('block p-5', className)}>{children}</CossCard>
);
export function CardHead({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3.5 flex items-baseline justify-between gap-3">
      <h2 className="font-heading font-semibold text-base leading-none">{title}</h2>
      <div className="flex items-center gap-2 text-muted-foreground text-xs">{sub}{right}</div>
    </div>
  );
}
export function Kpi({ label, value, sub, tone, href }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'up' | 'down' | null; href?: string }) {
  const body = (
    <>
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className="mt-1 font-heading font-semibold text-2xl tabular-nums tracking-tight">{value}</div>
      {sub && <div className={cn('mt-0.5 text-muted-foreground text-xs', tone === 'up' && 'text-success-foreground', tone === 'down' && 'text-destructive-foreground')}>{sub}</div>}
    </>
  );
  return href
    ? <CossCard className="p-4 no-underline transition-colors hover:bg-accent/40" render={<a href={href} />}>{body}</CossCard>
    : <CossCard className="p-4">{body}</CossCard>;
}

type Tone = 'default' | 'ok' | 'warn' | 'err' | 'info' | 'ai';
const toneMap: Record<Tone, 'secondary' | 'success' | 'warning' | 'error' | 'info' | 'outline'> = {
  default: 'secondary', ok: 'success', warn: 'warning', err: 'error', info: 'info', ai: 'outline',
};
export function Pill({ children, tone = 'default', className, title }: { children: ReactNode; tone?: Tone; className?: string; title?: string }) {
  return <Badge variant={toneMap[tone]} title={title} className={cn('gap-1', tone === 'ai' && 'border-ai/20 bg-ai-soft text-ai', className)}>{children}</Badge>;
}

export function Crumbs({ items }: { items: { label: ReactNode; href?: string }[] }) {
  return (
    <Breadcrumb className="mb-2">
      <BreadcrumbList>
        {items.map((c, i) => (
          <span key={i} className="contents">
            {i > 0 && <BreadcrumbSeparator />}
            <BreadcrumbItem>{c.href ? <BreadcrumbLink render={<a href={c.href} />}>{c.label}</BreadcrumbLink> : <BreadcrumbPage>{c.label}</BreadcrumbPage>}</BreadcrumbItem>
          </span>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export function PageHead({ title, icon, sub, actions, crumbs }: {
  title: ReactNode;
  icon?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  crumbs?: { label: string; href?: string }[];
}) {
  return (
    <div className="mb-6">
      {crumbs && crumbs.length > 0 && <Crumbs items={crumbs} />}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            {icon}
            <h1 className="min-w-0 break-words font-heading font-semibold text-2xl tracking-tight">{title}</h1>
          </div>
          {sub && <div className="mt-1 max-w-[75ch] text-muted-foreground">{sub}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/** Route-driven tabs (each tab is a link, so every tab has a permalink). */
export function Tabs({ items, active }: { items: { key: string; label: ReactNode; href: string }[]; active: string }) {
  return (
    <CossTabs value={active} className="mb-6">
      <TabsList variant="underline" className="w-full justify-start overflow-x-auto border-b">
        {items.map((t) => <TabsTab key={t.key} value={t.key} className="grow-0 no-underline" nativeButton={false} render={<a href={t.href} />}>{t.label}</TabsTab>)}
      </TabsList>
    </CossTabs>
  );
}

export const Spinner = ({ className }: { className?: string }) => <CossSpinner className={cn('text-muted-foreground', className)} />;
export const Loading = ({ label = 'Loading…' }: { label?: string }) => <div className="flex items-center gap-2 py-12 text-muted-foreground"><Spinner /> {label}</div>;
/** Empty state. Opt into an illustration specific to this screen; no generic repeated default. */
export function Empty({ title, children, action, media, mote }: { title: string; children?: ReactNode; action?: ReactNode; media?: ReactNode; mote?: MotePose | false }) {
  const art = media ?? (mote ? <Mote pose={mote} size={96} motion={mote === 'sleep' ? ['breathe'] : ['bob', 'blink']} /> : null);
  return (
    <CossEmpty>
      <EmptyHeader>{art && <EmptyMedia>{art}</EmptyMedia>}<EmptyTitle>{title}</EmptyTitle>{children && <EmptyDescription>{children}</EmptyDescription>}</EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </CossEmpty>
  );
}
export const ErrorBox = ({ error }: { error: string }) => <Alert variant="error"><AlertDescription>{error}</AlertDescription></Alert>;
export const Notice = ({ tone = 'warning', children, className }: { tone?: 'warning' | 'info' | 'success' | 'error'; children: ReactNode; className?: string }) => (
  <Alert variant={tone} className={className}><AlertDescription className="flex flex-wrap items-center gap-2 text-foreground">{children}</AlertDescription></Alert>
);

// ---------- dialog ----------
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogPopup className={wide ? 'sm:max-w-3xl' : 'sm:max-w-xl'}>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <DialogPanel>{children}</DialogPanel>
        {footer && <DialogFooter className="items-center">{footer}</DialogFooter>}
      </DialogPopup>
    </Dialog>
  );
}

// ---------- toasts (coss toast manager) ----------
type ToastInput = { title: string; description?: string; variant?: 'default' | 'destructive' };
export function ToastProvider({ children }: { children: ReactNode }) {
  return <CossToastProvider position="bottom-center"><TooltipProvider>{children}</TooltipProvider></CossToastProvider>;
}
export function useToast() {
  return useCallback((t: ToastInput) => {
    toastManager.add({ title: t.title, description: t.description, type: t.variant === 'destructive' ? 'error' : 'success' });
  }, []);
}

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
