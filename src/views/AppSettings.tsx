import { useEffect, useState, type ReactNode } from 'react';
import { api, useApi } from '../lib/api';
import { useApp } from '../lib/app';
import { money } from '../lib/format';
import { AI_FEATURE_MIN_QUARTERS } from '../../lib/checkCreditQuote';
import { ModelPicker } from '../components/ModelPicker';
import { Button, Card, CardHead, Check, Field, Input, PageHead, Pill, Select, Tabs, useAction, useToast } from '../components/ui';
import { OrganizationTeamSettings } from '../components/OrganizationTeamSettings';
import { settingsTab } from '../lib/organizationNavigation';
import { billingClient } from '../extensions';
import { openRouterKeyCard } from '../lib/openrouterKeyCard';

/** A tab beside General and Team: Models, and pages the billing provider adds (Plans & usage). */
export type SettingsPage = { key: string; label: string; href: string; render: () => ReactNode };

export function AppSettings({ firstRun, tab, pages = [] }: { firstRun?: boolean; tab?: string; pages?: SettingsPage[] }) {
  const { status, reloadStatus, canViewProviderCosts, organization } = useApp();
  const [key, setKey] = useState('');
  const toast = useToast();
  const { busy, run } = useAction();
  const saveKey = (value: string) => run('key', () => api('/settings/key', { method: 'PUT', body: { openrouter_api_key: value } }), value ? 'Key saved' : 'Key removed')
    .then((r) => { if (r) { setKey(''); reloadStatus(); if (value && firstRun) location.hash = '#/models'; } });

  const org = status?.free_quota;
  const keyCard = openRouterKeyCard(status);
  const canManageKey = status?.can_manage_key !== false;
  const page = firstRun ? undefined : pages.find((p) => p.key === tab);
  const active = page ? page.key : settingsTab(firstRun ? undefined : tab, !!organization);
  // Settings: General, Team (in an organization), Models, and the billing provider's Plans & usage.
  const tabs = !firstRun ? <Tabs active={active} items={[
    { key: 'general', label: 'General', href: '#/settings' },
    ...(organization ? [{ key: 'team', label: 'Team', href: '#/settings/team' }] : []),
    ...pages.map(({ key, label, href }) => ({ key, label, href })),
  ]} /> : null;
  if (page) return (
    <>
      <PageHead title="Settings" />
      {tabs}
      {page.render()}
    </>
  );
  if (active === 'team' && organization) return (
    <>
      <PageHead title="Settings" sub={<>See who belongs to {organization.name} and invite new teammates.</>} />
      {tabs}
      <OrganizationTeamSettings organization={organization} />
    </>
  );
  return (
    <>
      <PageHead title={firstRun ? 'Connect OpenRouter' : 'Settings'} sub={keyCard ? <>One OpenRouter key gives the tracker every model on OpenRouter. Create one at <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">openrouter.ai/keys</a>.</> : undefined} />
      {tabs}
      <div className="grid max-w-[1100px] gap-4 xl:grid-cols-2">
        {keyCard && <Card>
          <CardHead title={org ? 'Organization OpenRouter key' : 'OpenRouter API key (global)'} sub={status?.key_configured ? <Pill tone={status.key?.error ? 'err' : 'ok'}>{status.key?.error ? 'error' : 'connected'}</Pill> : null} />
          <p className="mb-2 text-sm text-muted-foreground">{status?.key_configured ? <>{org ? 'A dedicated organization key is connected.' : <>Current key: <span className="font-mono">{status.key_hint}</span>{status.key_source === 'env' ? ' (from .env)' : ''}. Paste a new one to replace it.</>}</> : org ? 'Connect your own OpenRouter key. It is stored encrypted and is never displayed.' : 'Stored in this app’s local database. It’s never shown again in full.'}</p>
          {canManageKey ? <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (key.trim()) saveKey(key.trim()); }}>
            <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-or-v1-…" autoComplete="off" autoFocus={firstRun} />
            <Button variant="primary" type="submit" loading={busy === 'key'}>Save</Button>
            {(status?.key_source === 'app' || status?.key_source === 'organization') && <Button variant="danger" type="button" onClick={() => confirm('Remove the saved key?') && saveKey('')}>Remove</Button>}
          </form> : <p className="text-sm text-muted-foreground">An organization admin manages this key.</p>}
          {org ? <p className="mt-3 text-xs text-muted-foreground">All projects use your organization’s key. OpenRouter usage is charged to that key.</p>
            : <p className="mt-3 text-muted-foreground text-xs">Projects can use their own key instead — set it in the project's Settings → API keys.</p>}
          {canViewProviderCosts && status?.key?.usage != null && <p className="mt-3 text-xs text-muted-foreground">Usage on this key: {money(status.key.usage)}{status.key.limit ? ` of ${money(status.key.limit)}` : ''}</p>}
        </Card>}
        {!keyCard && firstRun && <p className="text-sm text-muted-foreground">OpenRouter isn’t connected for this workspace yet. A MentionMoth admin needs to set it up.</p>}
        {org && status?.can_manage_free_quota && <p className="self-center text-sm text-muted-foreground"><a href="/admin#free-run-allowance">Manage the free run allowance in Admin</a></p>}
        {!firstRun && <MoreSettings toast={toast} />}
        {/* Settings blocks added by the billing provider (src/extensions). */}
        {!firstRun && billingClient().settingsSections?.map((section) => <div key={section.id} className="contents">{section.render()}</div>)}
      </div>
    </>
  );
}

function MoreSettings({ toast }: { toast: ReturnType<typeof useToast> }) {
  const { data, reload } = useApi<any>('/settings');
  const opts = useApi<any>('/ai-model-options');
  const [v, setV] = useState<any>(null);
  const { busy, run } = useAction();
  useEffect(() => { if (data) setV({ ...data, linear_api_key: data.linear_api_key || '' }); }, [data]);
  if (!v) return null;
  const save = (patch: any, msg = 'Saved') => run('s', () => api('/settings', { method: 'PUT', body: patch }), msg).then(() => reload(true));
  return (
    <>
      <Card>
        <CardHead title="AI features" sub="Check-credit pricing preview" />
        <Check className="mb-2" label="Score every new answer with AI (recommended)" checked={v.judge_enabled !== '0'} onChange={(e) => { setV({ ...v, judge_enabled: e.target.checked ? '1' : '0' }); save({ judge_enabled: e.target.checked ? '1' : '0' }); }} />
        <Check className="mb-3" label="Write an AI summary after each run" checked={v.auto_summary !== '0'} onChange={(e) => { setV({ ...v, auto_summary: e.target.checked ? '1' : '0' }); save({ auto_summary: e.target.checked ? '1' : '0' }); }} />
        <ul className="mb-3 grid gap-2 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
          <li><strong className="text-foreground">Answer scoring:</strong> from {AI_FEATURE_MIN_QUARTERS.scoring / 4} check credits per answer scored.</li>
          <li><strong className="text-foreground">Run summaries:</strong> from {AI_FEATURE_MIN_QUARTERS.summary / 4} check credit per summary.</li>
        </ul>
        <p className="mb-3 text-xs text-muted-foreground">Larger requests and more expensive models can use more. Run estimates include these features when enabled. No credits are deducted yet.</p>
        <Field label="Scoring model" hint="cheap & fast; reads every answer">
          <ModelPicker label="Scoring model" groups={opts.data?.groups || []} disabled={!opts.data} value={v.judge_model} onChange={(id) => { setV({ ...v, judge_model: id }); save({ judge_model: id }, 'Scoring model saved'); }} />
        </Field>
        <Field label="Assistant model" hint="briefs, chat, summaries, plans">
          <ModelPicker label="Assistant model" groups={opts.data?.groups || []} disabled={!opts.data} value={v.assistant_model} onChange={(id) => { setV({ ...v, assistant_model: id }); save({ assistant_model: id }, 'Assistant model saved'); }} />
        </Field>
        <p className="text-xs text-muted-foreground">{opts.data?.error ? `Couldn't load the OpenRouter catalog (${opts.data.error}).` : '“Always newest” models follow each provider’s latest release automatically.'}</p>
      </Card>
      <Card>
        <CardHead title="Web search" sub={<Pill tone="ok">{v.web_search_engine === 'tavily' ? 'Tavily' : 'OpenRouter'}</Pill>} />
        <p className="mb-3 text-sm text-muted-foreground">The search engine used when a run has web search on. Models that search natively (like Perplexity) keep using their own search.</p>
        <Field label="Search engine">
          <Select aria-label="Web search engine" value={v.web_search_provider} onChange={(e) => { setV({ ...v, web_search_provider: e.target.value }); save({ web_search_provider: e.target.value }, 'Web search engine saved'); }}>
            <option value="openrouter">OpenRouter web search (default)</option>
            <option value="tavily" disabled={!v.tavily_available}>Tavily</option>
          </Select>
        </Field>
        <p className="text-xs text-muted-foreground">{v.tavily_available
          ? <>With Tavily, the app runs each search the model asks for through <a href="https://tavily.com" target="_blank" rel="noreferrer">Tavily</a> and records its results as citations. Each search uses Tavily credits on the server’s key.</>
          : <>To use <a href="https://tavily.com" target="_blank" rel="noreferrer">Tavily</a>, set <span className="font-mono">TAVILY_API_KEY</span> on the server and restart.</>}</p>
      </Card>
      <Card>
        <CardHead title="Alerts delivery" sub="rules live in each project's Settings" />
        <Field label="Slack incoming webhook URL"><Input value={v.slack_webhook_url || ''} onChange={(e) => setV({ ...v, slack_webhook_url: e.target.value })} placeholder="https://hooks.slack.com/services/…" /></Field>
        <Field label="Generic webhook URL" hint="JSON POST"><Input value={v.webhook_url || ''} onChange={(e) => setV({ ...v, webhook_url: e.target.value })} placeholder="https://…" /></Field>
        <Field label="App URL in alerts" hint="where alert links point"><Input value={v.app_url || ''} onChange={(e) => setV({ ...v, app_url: e.target.value })} placeholder={location.origin} /></Field>
        <div className="flex gap-2">
          <Button onClick={() => save({ slack_webhook_url: v.slack_webhook_url || null, webhook_url: v.webhook_url || null, app_url: v.app_url || null })} loading={busy === 's'}>Save</Button>
          <Button variant="ghost" onClick={() => api('/settings/test-webhook', { body: {} }).then(() => toast({ title: 'Test alert sent' }))}>Send test</Button>
        </div>
      </Card>
      <Card>
        <CardHead title="Linear (global)" sub="for “Prompt this spot” → Create Linear ticket; projects can override" />
        <Field label="Linear API key"><Input type="password" value={v.linear_api_key} onChange={(e) => setV({ ...v, linear_api_key: e.target.value })} placeholder="lin_api_…" autoComplete="off" /></Field>
        <Field label="Team key" hint="e.g. ENG"><Input value={v.linear_team || ''} onChange={(e) => setV({ ...v, linear_team: e.target.value })} /></Field>
        <Button onClick={() => save({ linear_api_key: v.linear_api_key || null, linear_team: v.linear_team || null })} loading={busy === 's'}>Save</Button>
      </Card>
      {/* Start at login only applies to the Mac app; hosted (app.mentionmoth.com) schedules run from Vercel Cron. */}
      {v.autostart.supported && (
        <Card>
          <CardHead title="Start at login" sub={v.autostart.supported ? (v.autostart.enabled ? <Pill tone="ok">on</Pill> : <Pill>off</Pill>) : <Pill>macOS only</Pill>} />
          <p className="mb-3 text-sm text-muted-foreground">Runs the tracker in the background whenever you log in (macOS launchd), so scheduled runs happen without a Terminal window. Logs go to <span className="font-mono">data/server.log</span>.</p>
          {v.autostart.supported && (
            <Button loading={busy === 'auto'} onClick={() => run('auto', () => api('/settings/autostart', { method: 'PUT', body: { enabled: !v.autostart.enabled } }),
              v.autostart.enabled ? 'Start at login turned off' : 'Start at login turned on — you can close the Terminal window; the background copy takes over').then(() => reload(true))}>
              {v.autostart.enabled ? 'Turn off' : 'Turn on'}
            </Button>
          )}
        </Card>
      )}
    </>
  );
}
