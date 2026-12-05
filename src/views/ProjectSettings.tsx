import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Archive, ArchiveRestore, Copy, Download, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { cn } from '../lib/cn';
import { ApiError, api, useApi } from '../lib/api';
import { href } from '../lib/router';
import { ProjectTransferCard } from '../components/ProjectTransferCard';
import { ProjectLimitNotice } from '../components/ProjectLimitNotice';
import { projectLimitReached, type ProjectLimit, type ProjectUsage } from '../lib/projectPlan';
import { orgProjectHref, type OrganizationRole } from '../lib/organizationNavigation';
import { fmtDate, money } from '../lib/format';
import { useApp } from '../lib/app';
import { describe as describeSchedule, HOUR_STEPS, isActive, upcoming, type Schedule } from '../lib/schedule';
import { Button, Card, CardHead, Check, Field, Input, LinkButton, Loading, Modal, Select, Textarea, useAction, useToast } from '../components/ui';

const parseCompetitors = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  const [name, rest] = l.split(/:(.*)/s);
  return { name: name.trim(), terms: [name.trim(), ...(rest ? rest.split(',').map((t) => t.trim()).filter(Boolean) : [])] };
});
const formatCompetitors = (cs: any[]) => cs.map((c) => (c.terms.length <= 1 && c.terms[0] === c.name ? c.name : `${c.name}: ${c.terms.filter((t: string) => t !== c.name).join(', ')}`)).join('\n');
type Persona = { name: string; prompt: string };
const textKey = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function ProjectSettings({ id, onSaved }: { id: string; onSaved: () => void }) {
  const { data } = useApi<any>(`/projects/${id}/summary?persona=`);
  const [v, setV] = useState<any>(null);
  const [templateLimit, setTemplateLimit] = useState<ProjectLimit>();
  const { busy, run } = useAction();
  const { reloadProjects, canViewProviderCosts, projectOrganization, transferDestinations } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const templateUsage = templateLimit?.organizationSlug === projectOrganization?.slug && templateLimit ? templateLimit : projectOrganization?.usage;
  const templatesBlocked = projectLimitReached(templateUsage);
  async function templateAction(path: string, body: unknown) {
    try { return await api(path, { body }); }
    catch (error) {
      if (error instanceof ApiError && error.projectLimit) setTemplateLimit(error.projectLimit);
      throw error;
    }
  }
  useEffect(() => {
    if (!data) return;
    const p = data.project;
    setV({ ...p, extra: (p.extra_domains || []).join(', '), brand: p.brand_terms.join(', '), comps: formatCompetitors(p.competitor_terms), exclude: p.exclude_terms.join(', '),
      // New schedules use your browser's time zone; older ones without one keep running in UTC until you save.
      schedule: { freq: 'off', hour: 9, minute: 0, dow: 1, days: [1], every: 4, dom: 1, web: false, samples: 1, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...p.schedule }, alerts: { drop_pts: 10, new_competitor: true, inaccuracy: true, run_complete: false, ...p.alerts } });
  }, [data]);
  if (!v) return <Loading />;
  const up = (patch: any) => setV({ ...v, ...patch });
  const draft = { name: v.name, description: v.description, target_domain: v.target_domain, brand_terms: v.brand, exclude_terms: v.exclude,
    competitors: v.comps, system_prompt: v.system_prompt, facts: v.facts };
  const applyFacts = (value: string) => setV((current: any) => {
    const existing = new Set(String(current.facts || '').split('\n').map(textKey));
    const additions = value.split('\n').filter((line) => line.trim() && !existing.has(textKey(line)));
    return additions.length ? { ...current, facts: [current.facts, ...additions].filter(Boolean).join('\n') } : current;
  });
  const applyPersonas = (_: string, suggestion: Suggestion) => setV((current: any) => {
    const names = new Set(current.personas.map((p: Persona) => textKey(p.name)));
    const prompts = new Set(current.personas.map((p: Persona) => textKey(p.prompt)));
    const additions = (suggestion.personas || []).filter((p) => !names.has(textKey(p.name)) && !prompts.has(textKey(p.prompt)));
    return additions.length ? { ...current, personas: [...current.personas, ...additions] } : current;
  });

  const save = () => run('save', () => api<any>(`/projects/${id}`, { method: 'PUT', body: {
    name: v.name, description: v.description, target_domain: v.target_domain, extra_domains: String(v.extra || '').split(/[\s,]+/), system_prompt: v.system_prompt, facts: v.facts,
    brand_terms: v.brand.split(','), competitor_terms: parseCompetitors(v.comps), exclude_terms: v.exclude.split(','),
    personas: v.personas, schedule: v.schedule, alerts: v.alerts, budget_run: v.budget_run, budget_month: v.budget_month,
  } }), (r: any) => (r.rescored ? `Saved · re-scored ${r.rescored} stored answers` : 'Saved')).then((r) => { if (r) { onSaved(); reloadProjects(); } });

  return (
    <div className="grid max-w-[1100px] gap-4 xl:grid-cols-2">
      <Card>
        <CardHead title="Brand & competitors" sub="Suggest drafts a field from this project's data" />
        {(() => {
          const s = (field: SuggestKey, key: string, label: string) => ({ projectId: id, field, label, draft, current: v[key] ?? '', onApply: (value: string) => up({ [key]: value }) });
          return <>
            <Field label="Project name"><Input aria-label="Project name" value={v.name} onChange={(e) => up({ name: e.target.value })} /></Field>
            <SuggestField {...s('description', 'description', 'Description')}>{(a) => <Input {...a} value={v.description} onChange={(e) => up({ description: e.target.value })} />}</SuggestField>
            <Field label="Your domain" hint="your main site, for 'your page' citations, e.g. prlane.com"><Input aria-label="Your domain" value={v.target_domain} onChange={(e) => up({ target_domain: e.target.value })} placeholder="example.com" /></Field>
            <Field label="Other domains" hint="comma-separated; also count as your pages, e.g. docs.prlane.com, prlane.io"><Input aria-label="Other domains" value={v.extra ?? ''} onChange={(e) => up({ extra: e.target.value })} placeholder="example.io, help.example.com" /></Field>
            <SuggestField {...s('brand_terms', 'brand', 'Brand terms')} hint="comma-separated; spacing/hyphen variants match automatically">{(a) => <Input {...a} value={v.brand} onChange={(e) => up({ brand: e.target.value })} />}</SuggestField>
            <SuggestField {...s('exclude_terms', 'exclude', 'Exclude phrases')} hint="text that should NOT count as a mention">{(a) => <Input {...a} value={v.exclude} onChange={(e) => up({ exclude: e.target.value })} placeholder="e.g. pr lane change, fast lane" />}</SuggestField>
            <SuggestField {...s('competitors', 'comps', 'Competitors')} hint="one per line; aliases after a colon — Acme: Acme Corp, acme.com">{(a) => <Textarea {...a} rows={7} value={v.comps} onChange={(e) => up({ comps: e.target.value })} />}</SuggestField>
            <SuggestField {...s('system_prompt', 'system_prompt', 'System prompt')} hint="optional — leave blank to measure default behavior">{(a) => <Textarea {...a} rows={2} value={v.system_prompt} onChange={(e) => up({ system_prompt: e.target.value })} />}</SuggestField>
          </>;
        })()}
      </Card>

      <div className="flex flex-col gap-4">
        <ProjectKeys id={id} />
        <Card>
          <SuggestField projectId={id} field="facts" label="Product fact sheet" draft={draft} onApply={applyFacts} render={({ button, preview }) => <>
            <CardHead title="Product fact sheet" sub="Ground truth for AI fact-checking" right={button} />
            {preview}
          </>} />
          <Textarea aria-label="Product fact sheet" rows={8} value={v.facts} onChange={(e) => up({ facts: e.target.value })} placeholder={'- Pricing: free for open source; $X/user/month for teams\n- Works with GitHub (not GitLab)\n- Formerly called TaskVoice\n- Key features: …'} />
        </Card>

        <Card>
          <SuggestField projectId={id} field="personas" label="Personas" draft={{ ...draft, personas: v.personas }} onApply={applyPersonas} render={({ button, preview }) => <>
            <CardHead title="Personas" sub="ask the same questions as different people" right={<div className="flex flex-wrap items-center gap-2">
              {button}
              <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => up({ personas: [...v.personas, { name: '', prompt: '' }] })}>Add</Button>
            </div>} />
            {preview}
          </>} />
          {!v.personas.length && <p className="text-sm text-muted-foreground">e.g. “OSS maintainer — I maintain a popular open-source repo with 200 open PRs.”</p>}
          {v.personas.map((p: any, i: number) => (
            <div key={i} className="mb-2 flex gap-2">
              <Input aria-label={`Persona ${i + 1} name`} className="w-40" value={p.name} placeholder="Name" onChange={(e) => up({ personas: v.personas.map((x: any, j: number) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <Input aria-label={`Persona ${i + 1} prompt`} value={p.prompt} placeholder="About me: …" onChange={(e) => up({ personas: v.personas.map((x: any, j: number) => (j === i ? { ...x, prompt: e.target.value } : x)) })} />
              <Button size="sm" variant="ghost" onClick={() => up({ personas: v.personas.filter((_: any, j: number) => j !== i) })}><Trash2 className="size-3.5" /></Button>
            </div>
          ))}
        </Card>

        <ScheduleCard value={v.schedule} onChange={(schedule) => up({ schedule })} tags={data.tags || []}
          models={(data.models || []).map((m: any) => ({ id: m.id, name: m.name || m.id }))} />

        <Card>
          <CardHead title="Alerts" sub={<a href="#/settings">Slack / webhook setup</a>} />
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-sm">Alert when visibility drops by at least <Input type="number" className="w-16" value={v.alerts.drop_pts} onChange={(e) => up({ alerts: { ...v.alerts, drop_pts: Number(e.target.value) } })} /> points</div>
            <Check label="A competitor appears that wasn't in the previous run" checked={v.alerts.new_competitor} onChange={(e) => up({ alerts: { ...v.alerts, new_competitor: e.target.checked } })} />
            <Check label="An answer makes an inaccurate claim" checked={v.alerts.inaccuracy} onChange={(e) => up({ alerts: { ...v.alerts, inaccuracy: e.target.checked } })} />
            <Check label="Every run finishes (with AI summary)" checked={v.alerts.run_complete} onChange={(e) => up({ alerts: { ...v.alerts, run_complete: e.target.checked } })} />
          </div>
        </Card>

        {canViewProviderCosts && <Card>
          <CardHead title="Budgets" sub="USD; 0 = no cap" />
          <div className="flex gap-3">
            <Field label="Per run" className="mb-0"><Input type="number" step="0.5" min={0} value={v.budget_run} onChange={(e) => up({ budget_run: e.target.value })} className="w-28" /></Field>
            <Field label="Per month" className="mb-0"><Input type="number" step="1" min={0} value={v.budget_month} onChange={(e) => up({ budget_month: e.target.value })} className="w-28" /></Field>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Runs that would exceed a cap need an explicit override; a run stops itself if it passes the per-run cap.</p>
        </Card>}
      </div>

      {projectOrganization?.role === 'owner' && <ProjectTransferCard key={id} projectId={id} projectName={data.project.name}
        source={projectOrganization} destinations={transferDestinations ?? []} />}

      <DangerZone id={id} name={v.name} archivedAt={data?.project?.archived_at || null} onChanged={() => { onSaved(); reloadProjects(); }} />

      {projectOrganization && templateUsage && templatesBlocked &&
        <ProjectLimitNotice className="xl:col-span-2" organizationSlug={projectOrganization.slug} usage={templateUsage} role={projectOrganization.role} />}
      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-2xl border bg-card/95 p-3 shadow-sm backdrop-blur xl:col-span-2">
        <Button variant="primary" onClick={save} loading={busy === 'save'}>Save settings</Button>
        <span className="mx-2 h-5 w-px bg-border" />
        <Button icon={<Copy className="size-4" />} disabled={templatesBlocked} loading={busy === 'dup'} onClick={() => { const name = prompt('Name for the copy', `${v.name} (copy)`); if (name) run('dup', () => templateAction(`/projects/${id}/duplicate`, { name }), 'Project duplicated').then((p) => { if (p) { reloadProjects(); location.hash = href('p', p.id, 'settings'); } }); }}>Duplicate as template</Button>
        <LinkButton href={`/api/projects/${id}/export.json`}><Download className="size-4" /> Export project</LinkButton>
        <Button icon={<Upload className="size-4" />} disabled={templatesBlocked} onClick={() => fileRef.current?.click()}>Import project</Button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          const p = await run('imp', async () => {
            const exported = JSON.parse(await f.text());
            return templateAction('/projects/import', { ...exported, sourceProjectId: id });
          }, 'Project imported');
          if (p) { reloadProjects(); location.hash = href('p', p.id); }
        }} />
      </div>
    </div>
  );
}

type SuggestKey = 'description' | 'brand_terms' | 'exclude_terms' | 'competitors' | 'system_prompt' | 'facts' | 'personas';
type Suggestion = { value: string; added: string[]; why: string; personas?: Persona[] };

/** A settings field with an AI "Suggest" button. The suggestion is previewed under the field and only replaces it when you press Use. */
function SuggestField({ projectId, field, label, hint, draft, current, onApply, children, render }: {
  projectId: string; field: SuggestKey; label: string; hint?: string; draft: Record<string, unknown>; current?: string;
  onApply: (value: string, suggestion: Suggestion) => void; children?: (a: { 'aria-label': string }) => ReactNode;
  render?: (slots: { button: ReactNode; preview: ReactNode }) => ReactNode;
}) {
  const [sug, setSug] = useState<Suggestion | null>(null);
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  const ask = async () => {
    setLoading(true);
    try { setSug(await api<Suggestion>(`/projects/${projectId}/ai/suggest-field`, { body: { field, draft } })); }
    catch (e: any) { toast({ title: e.message, variant: 'destructive' }); }
    finally { setLoading(false); }
  };
  const same = sug != null && current != null && sug.value.trim() === current.trim();
  const button = (
    <Button size="sm" variant="ai" className="h-6 px-2 text-xs dark:border-violet-400/40 dark:bg-violet-950 dark:text-violet-200 dark:hover:bg-violet-900" icon={<Sparkles className="size-3" />} loading={loading} onClick={ask}
        aria-label={`Suggest ${label.toLowerCase()}`} title={`Suggest ${label.toLowerCase()} with AI`}>Suggest</Button>
  );
  const preview = sug && (
    <div data-testid={`suggestion-${field}`} className={cn('rounded-lg border border-ai/20 bg-ai-soft p-2.5 text-sm text-foreground dark:border-violet-400/40 dark:bg-violet-950', render && 'mb-3')}>
      {!sug.value ? <p className="text-muted-foreground dark:text-violet-300">No suggestion: nothing new to add from this project.{sug.why ? ` ${sug.why}` : ''}</p>
        : same ? <p className="text-muted-foreground dark:text-violet-300">Nothing to change: this already matches what the project data suggests.</p>
        : <>
          <div className="mb-1 text-xs font-medium text-ai dark:text-violet-200">{sug.added.length ? `Adds ${sug.added.join(', ')}` : 'Suggested'}</div>
          <div className="whitespace-pre-wrap break-words" data-testid={`suggestion-${field}-value`}>{sug.value}</div>
          {sug.why && <p className="mt-1 text-xs text-muted-foreground dark:text-violet-300">{sug.why}</p>}
        </>}
      <div className="mt-2 flex gap-2">
        {sug.value && !same && <Button size="sm" variant="primary" onClick={() => { onApply(sug.value, sug); setSug(null); }}>Use suggestion</Button>}
        <Button size="sm" variant="ghost" onClick={() => setSug(null)}>{sug.value && !same ? 'Dismiss' : 'Close'}</Button>
      </div>
    </div>
  );
  return render ? render({ button, preview }) : (
    <Field label={label} hint={hint} action={button}>
      {children?.({ 'aria-label': label })}
      {preview}
    </Field>
  );
}

// Per-project OpenRouter + Linear keys; blank = use the global keys from app Settings.
function ProjectKeys({ id }: { id: string }) {
  const { canViewProviderCosts } = useApp();
  const { data, reload } = useApi<any>(`/projects/${id}/keys`);
  const [orKey, setOrKey] = useState('');
  const [linKey, setLinKey] = useState('');
  const [team, setTeam] = useState<string | null>(null);
  const { busy, run } = useAction();
  if (!data) return <Card><Loading label="Loading keys…" /></Card>;
  const save = (body: any, msg: string) => run('k', () => api(`/projects/${id}/keys`, { method: 'PUT', body }), msg).then((r) => { if (r) { setOrKey(''); setLinKey(''); reload(true); } });
  const or = data.openrouter, lin = data.linear;
  return (
    <Card>
      <CardHead title="API keys" sub="optional — overrides the global keys for this project" />
      {or.organization_only ? <p className="mb-4 text-sm text-muted-foreground">OpenRouter uses the shared organization key in <a href="#/settings">Settings</a>.</p>
        : <Field label="OpenRouter key"  hint={or.own ? <>this project's key <span className="font-mono">{or.hint}</span></> : <>using the global key{or.hint ? <> <span className="font-mono">{or.hint}</span></> : ''}</>}>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (orKey.trim()) save({ openrouter_api_key: orKey.trim() }, 'Project OpenRouter key saved'); }}>
          <Input type="password" value={orKey} onChange={(e) => setOrKey(e.target.value)} placeholder={or.own ? 'Paste to replace…' : 'sk-or-v1-… (leave empty to use the global key)'} autoComplete="off" />
          <Button type="submit" loading={busy === 'k'} disabled={!orKey.trim()}>Save</Button>
          {or.own && <Button type="button" variant="danger" onClick={() => save({ openrouter_api_key: '' }, 'Now using the global OpenRouter key')}>Use global</Button>}
        </form>
      </Field>}
      {canViewProviderCosts && or.info && !or.info.error && or.info.usage != null && <p className="-mt-2 mb-4 text-muted-foreground text-xs">Usage on this key: {money(or.info.usage)}{or.info.limit ? ` of ${money(or.info.limit)}` : ''}</p>}
      {or.info?.error && <p className="-mt-2 mb-4 text-destructive-foreground text-xs">Key error: {or.info.error}</p>}
      <Field label="Linear key" hint={lin.own ? <>this project's key <span className="font-mono">{lin.hint}</span></> : lin.global_set ? 'using the global key' : 'not set (global or project)'}>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save({ ...(linKey.trim() ? { linear_api_key: linKey.trim() } : {}), linear_team: team ?? lin.team }, 'Project Linear settings saved'); }}>
          <Input type="password" value={linKey} onChange={(e) => setLinKey(e.target.value)} placeholder={lin.own ? 'Paste to replace…' : 'lin_api_… (optional)'} autoComplete="off" />
          <Input className="w-28" value={team ?? lin.team} onChange={(e) => setTeam(e.target.value)} placeholder={lin.global_team || 'Team'} aria-label="Linear team key" />
          <Button type="submit" loading={busy === 'k'}>Save</Button>
          {lin.own && <Button type="button" variant="danger" onClick={() => save({ linear_api_key: '', linear_team: '' }, 'Now using the global Linear settings')}>Use global</Button>}
        </form>
      </Field>
      <p className="text-muted-foreground text-xs">“Create Linear ticket” in Prompt this spot files to this project's team when you're on one of its pages.</p>
    </Card>
  );
}

type NewProject = { name: string; description: string; target_domain: string; brand: string; comps: string; facts: string };
type NewProjectField = keyof NewProject;
type ProjectSuggestion = {
  name: string; description: string; target_domain: string; brand_terms: string[];
  competitors: { name: string; terms?: string[] }[]; facts: string[];
  source: string | null; fetch_error: string | null;
};
type ProjectOrganization = { id: string; name: string; slug?: string; role?: OrganizationRole; usage?: ProjectUsage };
const EMPTY: NewProject = { name: '', description: '', target_domain: '', brand: '', comps: '', facts: '' };
export const competitorsText = (cs: { name: string; terms?: string[] }[]) => cs.map((c) => (c.terms?.length ? `${c.name}: ${c.terms.join(', ')}` : c.name)).join('\n');

export function defaultProjectOrganization(organizations: ProjectOrganization[], chosenId: string, initialSlug?: string) {
  if (initialSlug) return organizations.find((org) => org.slug === initialSlug);
  return organizations.find((org) => org.id === chosenId)
    ?? (organizations.length === 1 ? organizations[0] : undefined);
}

export function mergeProjectDraft(draft: NewProject, suggestions: NewProject, edited: ReadonlySet<NewProjectField>) {
  const next = { ...draft };
  for (const key of Object.keys(suggestions) as NewProjectField[]) {
    // The domain is normalized by Auto-fill, but only when it still matches the request.
    if (key === 'target_domain' || !edited.has(key)) next[key] = suggestions[key];
  }
  return next;
}

export function projectDomain(value: string): string | null {
  const input = value.trim();
  if (!input) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    if (url.username || url.password || /\s/.test(input) ||
      !/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

export function NewProjectModal({ open, onClose, onCreated, initialOrgSlug }: { open: boolean; onClose: () => void; onCreated: () => void; initialOrgSlug?: string }) {
  const [draft, setDraft] = useState<NewProject>(EMPTY);
  const [organizationId, setOrganizationId] = useState('');
  const orgs = useApi<ProjectOrganization[]>(open ? '/project-organizations' : null);
  const organizations = orgs.data ?? [];
  const organization = defaultProjectOrganization(organizations, organizationId, initialOrgSlug);
  const edited = useRef(new Set<NewProjectField>());
  const domainRevision = useRef(0);
  const pending = useRef(false);
  const [filled, setFilled] = useState<Pick<ProjectSuggestion, 'source' | 'fetch_error'> | null>(null);
  const [fillError, setFillError] = useState('');
  const [createError, setCreateError] = useState('');
  const [blocked, setBlocked] = useState<ProjectLimit>();
  const usage = blocked?.organizationSlug === organization?.slug && blocked ? blocked : organization?.usage;
  const atLimit = projectLimitReached(usage);
  const [busy, setBusy] = useState<'' | 'create' | 'fill'>('');
  const domain = projectDomain(draft.target_domain);
  const name = draft.name.trim();
  const brandTerms = [...new Set(draft.brand.split(',').map(v => v.trim()).filter(Boolean))];
  const competitors = parseCompetitors(draft.comps).filter(c => c.name);
  const close = () => { if (!pending.current) { setBlocked(undefined); onClose(); } };

  function change(field: NewProjectField, value: string) {
    edited.current.add(field);
    if (field === 'target_domain') {
      domainRevision.current++;
      setFilled(null);
      setFillError('');
    }
    setDraft(previous => ({ ...previous, [field]: value }));
    setCreateError('');
  }

  async function fill() {
    if (!draft.target_domain.trim() || pending.current || atLimit) return;
    if (!domain) {
      setFillError("That doesn't look like a domain. Enter a website like yourcompany.com, or leave it blank and continue manually.");
      return;
    }
    pending.current = true;
    setBusy('fill');
    setFilled(null);
    setFillError('');
    const requestedRevision = domainRevision.current;
    try {
      const r = await api<ProjectSuggestion>('/ai/project-autofill', { body: { domain } });
      if (requestedRevision !== domainRevision.current) {
        setFillError('The website changed. Run Auto-fill again for the new website, or continue manually.');
        return;
      }
      const suggestions = { name: r.name, description: r.description, target_domain: r.target_domain,
        brand: r.brand_terms.join(', '), comps: competitorsText(r.competitors), facts: r.facts.map(f => `- ${f}`).join('\n') };
      const currentEdits = new Set(edited.current);
      setDraft(current => mergeProjectDraft(current, suggestions, currentEdits));
      setFilled({ source: r.source, fetch_error: r.fetch_error });
    } catch {
      setFillError(requestedRevision === domainRevision.current
        ? 'Auto-fill couldn’t draft from this website. Your draft is still here. Enter the details manually or try again.'
        : 'The website changed. Run Auto-fill again for the new website, or continue manually.');
    } finally {
      pending.current = false;
      setBusy('');
    }
  }

  async function create() {
    if (!name || !organization || atLimit || domain === null || orgs.loading || orgs.error || pending.current) return;
    pending.current = true;
    setBusy('create');
    setCreateError('');
    try {
      const project = await api<{ id: string }>('/projects', { body: {
        organizationId: organization.id, name, description: draft.description, target_domain: domain,
        brand_terms: brandTerms, competitor_terms: competitors, ...(draft.facts.trim() ? { facts: draft.facts } : {}),
      } });
      onCreated();
      onClose();
      setDraft(EMPTY);
      edited.current.clear();
      setFilled(null);
      setFillError('');
      setOrganizationId('');
      if (organization.slug) window.location.assign(orgProjectHref(organization.slug, project.id, 'questions'));
      else location.hash = href('p', project.id, 'questions');
    } catch (error) {
      if (error instanceof ApiError && error.projectLimit) {
        setBlocked(error.projectLimit);
        void orgs.reload(true);
      } else setCreateError(error instanceof Error ? error.message : 'Could not create the project. Try again.');
    } finally {
      pending.current = false;
      setBusy('');
    }
  }

  return (
    <Modal open={open} onClose={close} title="New project" footer={<><Button type="button" onClick={close} disabled={!!busy}>Cancel</Button><Button type="button" variant="primary" onClick={create} loading={busy === 'create'} disabled={!name || !organization || atLimit || domain === null || !!orgs.error || orgs.loading || !!busy}>Create</Button></>}>
      <p className="mb-4 text-sm text-muted-foreground">Start with your website, or enter your project details manually. You’ll add questions and choose when to run after creating the project.</p>
      <Field label="Your domain" hint="optional">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void fill(); }}>
          <Input className="min-w-0 flex-1" value={draft.target_domain} onChange={(e) => change('target_domain', e.target.value)} placeholder="yourcompany.com" aria-label="Your domain" aria-describedby="new-project-domain-help" aria-invalid={domain === null} autoFocus />
          <Button type="submit" variant="ai" icon={<Sparkles className="size-4" />} loading={busy === 'fill'} disabled={!draft.target_domain.trim() || atLimit || !!busy}>Auto-fill</Button>
        </form>
        <p id="new-project-domain-help" className="mt-2 text-xs text-muted-foreground">Enter a website address for the brand you want to track. Optional AI Auto-fill drafts suggestions from public website information.</p>
      </Field>
      {domain === null && <p className="-mt-2 mb-4 text-xs text-destructive">Enter a valid website address or leave it blank.</p>}
      {fillError && <p className="mb-4 rounded-md border p-2 text-sm" role="alert">{fillError}</p>}
      {filled && (
        <p data-testid="autofill-note" className={cn('mb-4 text-xs', filled.source ? 'text-muted-foreground' : 'text-warning')} role="status">
          {filled.source ? <>Drafted from <a href={filled.source} target="_blank" rel="noreferrer">{filled.source.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a>. Review before creating.</>
            : <>Couldn't read the site{filled.fetch_error ? ` (${filled.fetch_error})` : ''}; the model used its own knowledge. Double-check the suggestions.</>}
        </p>
      )}
      <Field label="Project organization">
        {orgs.loading ? <p role="status" className="text-sm">Loading organizations…</p>
          : orgs.error ? <p role="alert" className="text-sm text-destructive">{orgs.error}</p>
            : initialOrgSlug ? (organization
              ? <p className="rounded-lg border bg-muted/25 px-3 py-2 text-sm">This project will be created in <strong>{organization.name}</strong>.</p>
              : <p role="alert" className="text-sm text-destructive">You no longer have access to create a project in this organization. <a href="/app">View all organizations</a></p>)
            : !organizations.length ? <p className="text-sm text-muted-foreground">Join a MentionMoth organization before creating a project. <a href="/app/organizations">Your organizations</a></p>
              : <select aria-label="Project organization" value={organization?.id ?? ''} onChange={(event) => { setOrganizationId(event.target.value); setBlocked(undefined); setCreateError(''); }}
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm">
                <option value="" disabled>Choose an organization</option>
                {organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
              </select>}
      </Field>
      {atLimit && usage && organization?.slug && <ProjectLimitNotice className="mb-4" usage={usage} organizationSlug={organization.slug} role={organization.role} />}
      <Field label="Name" hint="required"><Input value={draft.name} onChange={(e) => change('name', e.target.value)} placeholder="Your brand or product" aria-label="Name" /></Field>
      <Field label="Description" hint="optional"><Input value={draft.description} onChange={(e) => change('description', e.target.value)} aria-label="Description" /></Field>
      <Field label="Brand terms" hint="comma-separated; defaults to the name"><Input value={draft.brand} onChange={(e) => change('brand', e.target.value)} placeholder="Your brand, yourcompany.com" aria-label="Brand terms" /></Field>
      <Field label="Competitors" hint="one per line; add aliases after a colon"><Textarea rows={3} value={draft.comps} onChange={(e) => change('comps', e.target.value)} placeholder={'Competitor name: competitor.com'} aria-label="Competitors" /></Field>
      <Field label="Product facts" hint="optional; used to flag inaccurate answers"><Textarea rows={3} value={draft.facts} onChange={(e) => change('facts', e.target.value)} aria-label="Product facts" /></Field>
      <details className="rounded-lg border bg-muted/25 p-3 text-sm">
        <summary className="cursor-pointer font-medium">Preview this project</summary>
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 break-words">
          <dt className="text-muted-foreground">Organization</dt><dd>{organization?.name || 'Not selected'}</dd>
          <dt className="text-muted-foreground">Project name</dt><dd>{name || 'Not entered'}</dd>
          <dt className="text-muted-foreground">Website</dt><dd>{domain || (domain === null ? 'Invalid address' : 'Not entered')}</dd>
          <dt className="text-muted-foreground">Brand terms</dt><dd>{brandTerms.length ? brandTerms.join(', ') : name ? `${name} (from project name)` : 'Defaults to the project name'}</dd>
          <dt className="text-muted-foreground">Competitors</dt><dd>{competitors.map(c => c.name).join(', ') || 'None yet'}</dd>
          {draft.description.trim() && <><dt className="text-muted-foreground">Description</dt><dd>{draft.description.trim()}</dd></>}
          {draft.facts.trim() && <><dt className="text-muted-foreground">Product facts</dt><dd>{draft.facts.split('\n').filter(line => line.trim()).length} entered</dd></>}
        </dl>
      </details>
      {createError && <p className="mt-3 text-sm text-destructive" role="alert">{createError} Your draft is still here.</p>}
    </Modal>
  );
}

/** Archive (reversible: hidden from the sidebar, scheduled runs stop) and Delete (permanent), kept apart from everyday settings. */
function DangerZone({ id, name, archivedAt, onChanged }: { id: string; name: string; archivedAt: string | null; onChanged: () => void }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typed, setTyped] = useState('');
  const { busy, run } = useAction();
  const { reloadProjects } = useApp();
  return (
    <Card className="border-destructive/30 xl:col-span-2" data-testid="danger-zone">
      <CardHead title={<span className="text-destructive-foreground">Danger zone</span>} />
      <div className="divide-y divide-border">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
          <div className="min-w-0 text-sm">
            <div className="font-medium">{archivedAt ? 'Restore this project' : 'Archive this project'}</div>
            <div className="text-muted-foreground">{archivedAt
              ? `Archived ${fmtDate(archivedAt)}. Restoring puts it back in the sidebar; turn its schedule back on if you want scheduled runs.`
              : 'Hides it from the sidebar and stops scheduled runs. Questions, answers and reports are kept, and you can restore it any time.'}</div>
          </div>
          <Button icon={archivedAt ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />} loading={busy === 'archive'}
            onClick={() => run('archive', () => api(`/projects/${id}/${archivedAt ? 'unarchive' : 'archive'}`, { body: {} }), archivedAt ? `Restored ${name}` : `Archived ${name}`).then((ok) => { if (ok) onChanged(); })}>
            {archivedAt ? 'Restore project' : 'Archive project'}
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 last:pb-0">
          <div className="min-w-0 text-sm">
            <div className="font-medium">Delete this project</div>
            <div className="text-muted-foreground">Deletes its questions, answers, runs, reports and actions for good. This can't be undone.</div>
          </div>
          <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => { setTyped(''); setConfirmDelete(true); }}>Delete project</Button>
        </div>
      </div>
      {confirmDelete && (
        <Modal open onClose={() => setConfirmDelete(false)} title={`Delete ${name}?`}
          footer={<>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button variant="danger" disabled={typed.trim() !== name.trim()} loading={busy === 'delete'}
              onClick={() => run('delete', () => api(`/projects/${id}`, { method: 'DELETE' }), `Deleted ${name}`).then((ok) => { if (ok !== undefined) { reloadProjects(); location.hash = '#/'; } })}>Delete for good</Button>
          </>}>
          <p className="mb-3 text-sm">This deletes every question, answer, run, report and action in <strong>{name}</strong>. If you might want it later, archive it instead.</p>
          <Field label={`Type ${name} to confirm`}><Input aria-label="Project name to confirm" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
        </Modal>
      )}
    </Card>
  );
}

const ZONES = ['UTC', 'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'America/Sao_Paulo',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const chip = (on: boolean) => cn('rounded-full border px-2.5 py-0.5 text-xs', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-ring');

/** When scheduled runs happen and what they ask. The preview uses the same code the server uses (src/lib/schedule.ts). */
function ScheduleCard({ value: s, onChange, tags, models }: { value: Schedule; onChange: (s: Schedule) => void; tags: string[]; models: { id: string; name: string }[] }) {
  const set = (patch: Partial<Schedule>) => onChange({ ...s, ...patch });
  const toggle = <T,>(list: T[] | undefined, x: T) => ((list || []).includes(x) ? (list || []).filter((y) => y !== x) : [...(list || []), x]);
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = [...new Set([s.tz || 'UTC', browserZone, ...ZONES])];
  const next = upcoming(s, Date.now(), 5);
  const on = s.freq && s.freq !== 'off';
  const fmt = (t: number) => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: s.tz || 'UTC', timeZoneName: 'short' });
  return (
    <Card data-testid="schedule-card">
      <CardHead title="Schedule" sub={on ? describeSchedule(s) : 'Off'} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Runs" className="mb-0">
          <Select aria-label="Frequency" value={s.freq || 'off'} onChange={(e) => set({ freq: e.target.value as Schedule['freq'] })}>
            <option value="off">Off</option><option value="hours">Every few hours</option><option value="daily">Daily</option>
            <option value="weekdays">Weekdays (Mon–Fri)</option><option value="days">On chosen days</option>
            {s.freq === 'weekly' && <option value="weekly">Weekly</option>}<option value="monthly">Monthly</option>
          </Select>
        </Field>
        {s.freq === 'hours' && (
          <Field label="Every" className="mb-0"><Select aria-label="Every how many hours" value={s.every || 4} onChange={(e) => set({ every: Number(e.target.value) })}>
            {HOUR_STEPS.map((h) => <option key={h} value={h}>{h === 1 ? 'hour' : `${h} hours`}</option>)}</Select></Field>
        )}
        {s.freq === 'weekly' && <Field label="Day" className="mb-0"><Select value={s.dow ?? 1} onChange={(e) => set({ dow: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>}
        {s.freq === 'monthly' && (
          <Field label="Day of month" className="mb-0"><Select aria-label="Day of month" value={s.dom ?? 1} onChange={(e) => set({ dom: Number(e.target.value) })}>
            {Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}<option value={0}>Last day</option></Select></Field>
        )}
        {on && s.freq !== 'hours' && (
          <Field label="At" className="mb-0">
            <div className="flex gap-1">
              <Select aria-label="Hour" value={s.hour ?? 9} onChange={(e) => set({ hour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{new Date(Date.UTC(2000, 0, 1, h)).toLocaleTimeString([], { hour: 'numeric', timeZone: 'UTC' })}</option>)}</Select>
              <Select aria-label="Minute" value={s.minute ?? 0} onChange={(e) => set({ minute: Number(e.target.value) })}>{[0, 15, 30, 45].map((m) => <option key={m} value={m}>:{String(m).padStart(2, '0')}</option>)}</Select>
            </div>
          </Field>
        )}
        {s.freq === 'hours' && (
          <Field label="At minute" className="mb-0"><Select aria-label="Minute" value={s.minute ?? 0} onChange={(e) => set({ minute: Number(e.target.value) })}>{[0, 15, 30, 45].map((m) => <option key={m} value={m}>:{String(m).padStart(2, '0')}</option>)}</Select></Field>
        )}
        {on && <Field label="Time zone" className="mb-0"><Select aria-label="Time zone" value={s.tz || 'UTC'} onChange={(e) => set({ tz: e.target.value })}>{zones.map((z) => <option key={z} value={z}>{z}</option>)}</Select></Field>}
      </div>

      {s.freq === 'days' && (
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Days">
          {SHORT_DAYS.map((d, i) => <button key={d} type="button" aria-pressed={(s.days || []).includes(i)} className={chip((s.days || []).includes(i))} onClick={() => set({ days: toggle(s.days, i).sort() })}>{d}</button>)}
        </div>
      )}

      {on && (
        <div className="mt-4 grid gap-3 border-t border-border pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Web search" className="mb-0"><Select aria-label="Web search" value={s.web === 'both' ? 'both' : s.web ? 'on' : 'off'} onChange={(e) => set({ web: e.target.value === 'both' ? 'both' : e.target.value === 'on' })}>
              <option value="off">Off</option><option value="on">On</option><option value="both">Both (two runs)</option></Select></Field>
            <Field label="Samples" className="mb-0"><Select aria-label="Samples" value={s.samples || 1} onChange={(e) => set({ samples: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
            <Check label="Only questions where you're not mentioned yet" checked={!!s.gaps_only} onChange={(e) => set({ gaps_only: e.target.checked })} />
          </div>
          {tags.length > 0 && (
            <div>
              <div className="mb-1 text-xs text-muted-foreground">Tags {s.tags?.length ? '' : '(all questions)'}</div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Scheduled tags">{tags.map((t) => <button key={t} type="button" aria-pressed={!!s.tags?.includes(t)} className={chip(!!s.tags?.includes(t))} onClick={() => set({ tags: toggle(s.tags, t) })}>{t}</button>)}</div>
            </div>
          )}
          {models.length > 1 && (
            <div>
              <div className="mb-1 text-xs text-muted-foreground">Models {s.model_ids?.length ? '' : '(every tracked model)'}</div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Scheduled models">{models.map((m) => <button key={m.id} type="button" aria-pressed={!!s.model_ids?.includes(m.id)} className={chip(!!s.model_ids?.includes(m.id))} onClick={() => set({ model_ids: toggle(s.model_ids, m.id) })}>{m.name}</button>)}</div>
            </div>
          )}
          <Check label="Pause this schedule" checked={!!s.paused} onChange={(e) => set({ paused: e.target.checked })} />
          <div className="rounded-lg bg-muted/60 p-3 text-sm" data-testid="schedule-preview">
            <div className="mb-1 font-medium">{isActive(s) ? 'Next runs' : s.paused ? 'Paused: no runs until you resume' : 'Pick at least one day'}</div>
            {isActive(s) && <ul className="grid gap-0.5 text-muted-foreground tabular-nums">{next.map((t) => <li key={t}>{fmt(t)}{s.web === 'both' ? ' · with and without web search' : ''}</li>)}</ul>}
          </div>
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">Runs automatically on this schedule. (On your own computer, the app has to be running; turn on Start at login in Settings.)</p>
    </Card>
  );
}
