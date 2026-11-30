import { useEffect, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Copy, Download, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { cn } from '../lib/cn';
import { api, useApi } from '../lib/api';
import { href } from '../lib/router';
import { fmtDate, money } from '../lib/format';
import { useApp } from '../lib/app';
import { Button, Card, CardHead, Check, Field, Input, LinkButton, Loading, Modal, Select, Textarea, useAction, useToast } from '../components/ui';

const parseCompetitors = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  const [name, rest] = l.split(/:(.*)/s);
  return { name: name.trim(), terms: [name.trim(), ...(rest ? rest.split(',').map((t) => t.trim()).filter(Boolean) : [])] };
});
const formatCompetitors = (cs: any[]) => cs.map((c) => (c.terms.length <= 1 && c.terms[0] === c.name ? c.name : `${c.name}: ${c.terms.filter((t: string) => t !== c.name).join(', ')}`)).join('\n');
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function ProjectSettings({ id, onSaved }: { id: number; onSaved: () => void }) {
  const { data } = useApi<any>(`/projects/${id}/summary?persona=`);
  const [v, setV] = useState<any>(null);
  const { busy, run } = useAction();
  const { reloadProjects } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!data) return;
    const p = data.project;
    setV({ ...p, brand: p.brand_terms.join(', '), comps: formatCompetitors(p.competitor_terms), exclude: p.exclude_terms.join(', '),
      schedule: { freq: 'off', hour: 9, dow: 1, web: false, samples: 1, ...p.schedule }, alerts: { drop_pts: 10, new_competitor: true, inaccuracy: true, run_complete: false, ...p.alerts } });
  }, [data]);
  if (!v) return <Loading />;
  const up = (patch: any) => setV({ ...v, ...patch });

  const save = () => run('save', () => api<any>(`/projects/${id}`, { method: 'PUT', body: {
    name: v.name, description: v.description, target_domain: v.target_domain, system_prompt: v.system_prompt, facts: v.facts,
    brand_terms: v.brand.split(','), competitor_terms: parseCompetitors(v.comps), exclude_terms: v.exclude.split(','),
    personas: v.personas, schedule: v.schedule, alerts: v.alerts, budget_run: v.budget_run, budget_month: v.budget_month,
  } }), (r: any) => (r.rescored ? `Saved · re-scored ${r.rescored} stored answers` : 'Saved')).then((r) => { if (r) { onSaved(); reloadProjects(); } });

  return (
    <div className="grid max-w-[1100px] gap-4 xl:grid-cols-2">
      <Card>
        <CardHead title="Brand & competitors" />
        <Field label="Project name"><Input value={v.name} onChange={(e) => up({ name: e.target.value })} /></Field>
        <Field label="Description"><Input value={v.description} onChange={(e) => up({ description: e.target.value })} /></Field>
        <Field label="Your domain" hint="for 'your page' citations, e.g. prlane.com"><Input value={v.target_domain} onChange={(e) => up({ target_domain: e.target.value })} placeholder="example.com" /></Field>
        <Field label="Brand terms" hint="comma-separated; spacing/hyphen variants match automatically"><Input value={v.brand} onChange={(e) => up({ brand: e.target.value })} /></Field>
        <Field label="Exclude phrases" hint="text that should NOT count as a mention"><Input value={v.exclude} onChange={(e) => up({ exclude: e.target.value })} placeholder="e.g. pr lane change, fast lane" /></Field>
        <Field label="Competitors" hint="one per line; aliases after a colon — Acme: Acme Corp, acme.com"><Textarea rows={7} value={v.comps} onChange={(e) => up({ comps: e.target.value })} /></Field>
        <Field label="System prompt" hint="optional — leave blank to measure default behavior"><Textarea rows={2} value={v.system_prompt} onChange={(e) => up({ system_prompt: e.target.value })} /></Field>
      </Card>

      <div className="flex flex-col gap-4">
        <ProjectKeys id={id} />
        <Card>
          <CardHead title="Product fact sheet" sub="ground truth for AI fact-checking" />
          <Textarea rows={8} value={v.facts} onChange={(e) => up({ facts: e.target.value })} placeholder={'- Pricing: free for open source; $X/user/month for teams\n- Works with GitHub (not GitLab)\n- Formerly called TaskVoice\n- Key features: …'} />
        </Card>

        <Card>
          <CardHead title="Personas" sub="ask the same questions as different people" right={<Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => up({ personas: [...v.personas, { name: '', prompt: '' }] })}>Add</Button>} />
          {!v.personas.length && <p className="text-sm text-muted-foreground">e.g. “OSS maintainer — I maintain a popular open-source repo with 200 open PRs.”</p>}
          {v.personas.map((p: any, i: number) => (
            <div key={i} className="mb-2 flex gap-2">
              <Input className="w-40" value={p.name} placeholder="Name" onChange={(e) => up({ personas: v.personas.map((x: any, j: number) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <Input value={p.prompt} placeholder="About me: …" onChange={(e) => up({ personas: v.personas.map((x: any, j: number) => (j === i ? { ...x, prompt: e.target.value } : x)) })} />
              <Button size="sm" variant="ghost" onClick={() => up({ personas: v.personas.filter((_: any, j: number) => j !== i) })}><Trash2 className="size-3.5" /></Button>
            </div>
          ))}
        </Card>

        <Card>
          <CardHead title="Schedule" sub={data.next_run_at ? `next: ${fmtDate(data.next_run_at)}` : ''} />
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Frequency" className="mb-0"><Select value={v.schedule.freq} onChange={(e) => up({ schedule: { ...v.schedule, freq: e.target.value } })}><option value="off">Off</option><option value="daily">Daily</option><option value="weekly">Weekly</option></Select></Field>
            {v.schedule.freq === 'weekly' && <Field label="Day" className="mb-0"><Select value={v.schedule.dow} onChange={(e) => up({ schedule: { ...v.schedule, dow: Number(e.target.value) } })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>}
            {v.schedule.freq !== 'off' && <>
              <Field label="Hour" className="mb-0"><Select value={v.schedule.hour} onChange={(e) => up({ schedule: { ...v.schedule, hour: Number(e.target.value) } })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })}</option>)}</Select></Field>
              <Field label="Samples" className="mb-0"><Select value={v.schedule.samples} onChange={(e) => up({ schedule: { ...v.schedule, samples: Number(e.target.value) } })}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</Select></Field>
            </>}
          </div>
          {v.schedule.freq !== 'off' && <Check className="mt-3" label="Use web search" checked={!!v.schedule.web} onChange={(e) => up({ schedule: { ...v.schedule, web: e.target.checked } })} />}
          <p className="mt-2 text-xs text-muted-foreground">Runs automatically on this schedule. (On your own computer, the app has to be running; turn on Start at login in Settings.)</p>
        </Card>

        <Card>
          <CardHead title="Alerts" sub={<a href="#/settings">Slack / webhook setup</a>} />
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-sm">Alert when visibility drops by at least <Input type="number" className="w-16" value={v.alerts.drop_pts} onChange={(e) => up({ alerts: { ...v.alerts, drop_pts: Number(e.target.value) } })} /> points</div>
            <Check label="A competitor appears that wasn't in the previous run" checked={v.alerts.new_competitor} onChange={(e) => up({ alerts: { ...v.alerts, new_competitor: e.target.checked } })} />
            <Check label="An answer makes an inaccurate claim" checked={v.alerts.inaccuracy} onChange={(e) => up({ alerts: { ...v.alerts, inaccuracy: e.target.checked } })} />
            <Check label="Every run finishes (with AI summary)" checked={v.alerts.run_complete} onChange={(e) => up({ alerts: { ...v.alerts, run_complete: e.target.checked } })} />
          </div>
        </Card>

        <Card>
          <CardHead title="Budgets" sub="USD; 0 = no cap" />
          <div className="flex gap-3">
            <Field label="Per run" className="mb-0"><Input type="number" step="0.5" min={0} value={v.budget_run} onChange={(e) => up({ budget_run: e.target.value })} className="w-28" /></Field>
            <Field label="Per month" className="mb-0"><Input type="number" step="1" min={0} value={v.budget_month} onChange={(e) => up({ budget_month: e.target.value })} className="w-28" /></Field>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Runs that would exceed a cap need an explicit override; a run stops itself if it passes the per-run cap.</p>
        </Card>
      </div>

      <DangerZone id={id} name={v.name} archivedAt={data?.project?.archived_at || null} onChanged={() => { onSaved(); reloadProjects(); }} />

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-2xl border bg-card/95 p-3 shadow-sm backdrop-blur xl:col-span-2">
        <Button variant="primary" onClick={save} loading={busy === 'save'}>Save settings</Button>
        <span className="mx-2 h-5 w-px bg-border" />
        <Button icon={<Copy className="size-4" />} loading={busy === 'dup'} onClick={() => { const name = prompt('Name for the copy', `${v.name} (copy)`); if (name) run('dup', () => api<any>(`/projects/${id}/duplicate`, { body: { name } }), 'Project duplicated').then((p) => { if (p) { reloadProjects(); location.hash = href('p', p.id, 'settings'); } }); }}>Duplicate as template</Button>
        <LinkButton href={`/api/projects/${id}/export.json`}><Download className="size-4" /> Export project</LinkButton>
        <Button icon={<Upload className="size-4" />} onClick={() => fileRef.current?.click()}>Import project</Button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          const body = JSON.parse(await f.text());
          const p = await run('imp', () => api<any>('/projects/import', { body }), 'Project imported');
          if (p) { reloadProjects(); location.hash = href('p', p.id); }
        }} />
      </div>
    </div>
  );
}

// Per-project OpenRouter + Linear keys; blank = use the global keys from app Settings.
function ProjectKeys({ id }: { id: number }) {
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
      <Field label="OpenRouter key" hint={or.own ? <>this project's key <span className="font-mono">{or.hint}</span></> : <>using the global key{or.hint ? <> <span className="font-mono">{or.hint}</span></> : ''}</>}>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (orKey.trim()) save({ openrouter_api_key: orKey.trim() }, 'Project OpenRouter key saved'); }}>
          <Input type="password" value={orKey} onChange={(e) => setOrKey(e.target.value)} placeholder={or.own ? 'Paste to replace…' : 'sk-or-v1-… (leave empty to use the global key)'} autoComplete="off" />
          <Button type="submit" loading={busy === 'k'} disabled={!orKey.trim()}>Save</Button>
          {or.own && <Button type="button" variant="danger" onClick={() => save({ openrouter_api_key: '' }, 'Now using the global OpenRouter key')}>Use global</Button>}
        </form>
      </Field>
      {or.info && !or.info.error && or.info.usage != null && <p className="-mt-2 mb-4 text-muted-foreground text-xs">Usage on this key: {money(or.info.usage)}{or.info.limit ? ` of ${money(or.info.limit)}` : ''}</p>}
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
const EMPTY: NewProject = { name: '', description: '', target_domain: '', brand: '', comps: '', facts: '' };
export const competitorsText = (cs: { name: string; terms?: string[] }[]) => cs.map((c) => (c.terms?.length ? `${c.name}: ${c.terms.join(', ')}` : c.name)).join('\n');

export function NewProjectModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [v, setV] = useState<NewProject>(EMPTY);
  // what the last auto-fill wrote, so a second auto-fill can replace it without clobbering your own edits
  const [auto, setAuto] = useState<Partial<NewProject>>({});
  const [filled, setFilled] = useState<{ source: string | null; fetch_error: string | null } | null>(null);
  const toast = useToast();
  const [busy, setBusy] = useState<'' | 'create' | 'fill'>('');
  const reset = () => { setV(EMPTY); setAuto({}); setFilled(null); };
  const fill = async () => {
    if (!v.target_domain.trim()) return;
    setBusy('fill');
    try {
      const r: any = await api('/ai/project-autofill', { body: { domain: v.target_domain } });
      const next: Partial<NewProject> = { name: r.name, description: r.description, target_domain: r.target_domain,
        brand: r.brand_terms.join(', '), comps: competitorsText(r.competitors), facts: r.facts.map((f: string) => `- ${f}`).join('\n') };
      setV((cur) => {
        const out = { ...cur };
        for (const k of Object.keys(next) as (keyof NewProject)[]) if (k === 'target_domain' || !cur[k].trim() || cur[k] === auto[k]) out[k] = next[k] ?? '';
        return out;
      });
      setAuto(next);
      setFilled({ source: r.source, fetch_error: r.fetch_error });
    } catch (e: any) { toast({ title: e.message, variant: 'destructive' }); }
    finally { setBusy(''); }
  };
  const create = async () => {
    setBusy('create');
    try {
      const p: any = await api('/projects', { body: { name: v.name, description: v.description, target_domain: v.target_domain,
        brand_terms: v.brand ? v.brand.split(',') : [], competitor_terms: parseCompetitors(v.comps), ...(v.facts.trim() ? { facts: v.facts } : {}) } });
      onCreated(); onClose(); reset();
      location.hash = href('p', p.id, 'questions');
    } catch (e: any) { toast({ title: e.message, variant: 'destructive' }); }
    finally { setBusy(''); }
  };
  return (
    <Modal open={open} onClose={onClose} title="New project" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={create} loading={busy === 'create'} disabled={!v.name.trim() || busy === 'fill'}>Create</Button></>}>
      <Field label="Your domain" hint="type it and let AI fill in the rest">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); fill(); }}>
          <Input className="flex-1" value={v.target_domain} onChange={(e) => setV({ ...v, target_domain: e.target.value })} placeholder="prlane.com" aria-label="Your domain" autoFocus />
          <Button type="submit" variant="ai" icon={<Sparkles className="size-4" />} loading={busy === 'fill'} disabled={!v.target_domain.trim()}>Auto-fill</Button>
        </form>
      </Field>
      {filled && (
        <p data-testid="autofill-note" className={cn('-mt-2 mb-4 text-xs', filled.source ? 'text-muted-foreground' : 'text-warning')}>
          {filled.source ? <>Drafted from <a href={filled.source} target="_blank" rel="noreferrer">{filled.source.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a>. Review before creating.</>
            : <>Couldn't read the site ({filled.fetch_error}); these come from the model's own knowledge. Double-check them.</>}
        </p>
      )}
      <Field label="Name"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. PRLane.com" aria-label="Name" /></Field>
      <Field label="Description" hint="optional"><Input value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} aria-label="Description" /></Field>
      <Field label="Brand terms" hint="comma-separated; defaults to the name"><Input value={v.brand} onChange={(e) => setV({ ...v, brand: e.target.value })} placeholder="PRLane, prlane.com" aria-label="Brand terms" /></Field>
      <Field label="Competitors" hint="one per line, aliases after a colon"><Textarea rows={5} value={v.comps} onChange={(e) => setV({ ...v, comps: e.target.value })} placeholder={'Graphite: graphite.dev\nMergify'} aria-label="Competitors" /></Field>
      {(v.facts || auto.facts !== undefined) && (
        <Field label="Product facts" hint="used to flag inaccurate answers; editable later in Settings"><Textarea rows={4} value={v.facts} onChange={(e) => setV({ ...v, facts: e.target.value })} aria-label="Product facts" /></Field>
      )}
      <p className="text-xs text-muted-foreground">Tip: you can also import a project exported from another tracker under project Settings.</p>
    </Modal>
  );
}

/** Archive (reversible: hidden from the sidebar, scheduled runs stop) and Delete (permanent), kept apart from everyday settings. */
function DangerZone({ id, name, archivedAt, onChanged }: { id: number; name: string; archivedAt: string | null; onChanged: () => void }) {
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
