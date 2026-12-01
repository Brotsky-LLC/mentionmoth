'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { Button, Input } from './ui';
import { orgAppHref } from '../lib/organizationNavigation';
import { nameMax, slugMax, suggestOrganizationSlug, validateOrganizationInput } from '../../lib/onboardingOrganizationInput';

type Feedback = { field: 'name' | 'slug' | null; message: string };

export function OnboardingCreateOrganization({ first = false }: { first?: boolean }) {
  const id = useId();
  // A first organization skips the toggle: the form is the whole page's job.
  const [open, setOpen] = useState(first);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [manualSlug, setManualSlug] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const buttonText = first ? 'Create your first organization' : 'Create organization';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const checked = validateOrganizationInput({ name, slug });
    if (!checked.ok) {
      setFeedback({ field: checked.field === 'name' || checked.field === 'slug' ? checked.field : null, message: checked.message ?? 'Check your organization details.' });
      return;
    }
    submitting.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await fetch('/api/onboarding/organizations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: checked.name, slug: checked.slug }),
      });
      const payload = await result.json().catch(() => ({}));
      if (result.ok && typeof payload.slug === 'string') {
        // Straight on to the first project: the org dashboard opens with the new-project dialog.
        window.location.assign(orgAppHref(payload.slug, 'new'));
        return;
      }
      setFeedback({
        field: payload.field === 'name' || payload.field === 'slug' ? payload.field : null,
        message: typeof payload.error === 'string' && payload.error ? payload.error : (result.status === 401 ? 'Sign in again, then retry to keep going.' : 'Could not create the organization. Your draft is still available.'),
      });
    } catch {
      setFeedback({ field: null, message: 'Could not reach MentionMoth. Check your connection and try again. Your draft is still available.' });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <div className={first ? undefined : 'mt-4'}>
    {!first && <Button variant="primary" type="button" id={id + '-toggle'} aria-expanded={open} aria-controls={id + '-form'}
      onClick={() => { if (!busy) setOpen(!open); }} disabled={busy} icon={<Plus className="size-4" />}>{buttonText}</Button>}
    {open && <form id={id + '-form'} aria-label={first ? 'Create your first organization' : 'Create organization'} onSubmit={submit}
      className={first ? 'max-w-md space-y-3' : 'mt-3 max-w-md space-y-3 rounded-lg border bg-card p-4'}>
      <p className="text-sm text-muted-foreground">You’ll be the owner. Next you’ll add your first project. Creating an organization won’t move existing projects, invite anyone, or change billing.</p>
      {([
        { field: 'name', label: 'Organization name', value: name, max: nameMax, onChange(next: string) {
          setName(next);
          if (!manualSlug) setSlug(suggestOrganizationSlug(next));
          setFeedback(null);
        } },
        { field: 'slug', label: 'Organization URL slug', value: slug, max: slugMax, onChange(next: string) {
          setManualSlug(true);
          setSlug(next);
          setFeedback(null);
        } },
      ] as const).map(({ field, label, value, max, onChange }) => <div key={field}>
        <label className="mb-1 block text-sm font-medium" htmlFor={id + '-' + field}>{label}</label>
        <Input id={id + '-' + field} name={field} required value={value} maxLength={max}
          autoFocus={field === 'name'} autoComplete="off" spellCheck={field !== 'slug'} disabled={busy}
          aria-invalid={feedback?.field === field || undefined}
          aria-describedby={feedback?.field === field ? id + '-error' : field === 'slug' ? id + '-slug-help' : undefined}
          onChange={event => onChange(event.currentTarget.value)} />
        {field === 'slug' && <p id={id + '-slug-help'} className="mt-1 text-xs text-muted-foreground">Pick a short address using letters, numbers, and hyphens.</p>}
        {feedback?.field === field && <p id={id + '-error'} role="alert" className="mt-1 text-sm text-destructive">{feedback.message}</p>}
      </div>)}
      {feedback?.field === null && <p role="alert" className="text-sm text-destructive">{feedback.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" type="submit" loading={busy} disabled={busy}>{first ? 'Create organization' : 'Create'}</Button>
        {!first && <Button type="button" disabled={busy} onClick={() => { setOpen(false); document.getElementById(id + '-toggle')?.focus(); }}>Cancel</Button>}
      </div>
    </form>}
  </div>;
}
