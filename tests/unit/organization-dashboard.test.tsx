import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { organizationSetup, organizationTotals, projectStage, type HomeProject } from '../../src/lib/organizationDashboard';
import { OrganizationDirectory } from '../../src/components/OrganizationDirectory';

const kpis = (over: Partial<NonNullable<HomeProject['kpis']>> = {}) => ({ visibility: 0.5, recommended_rate: 0.25, avg_position: 2, cells: 8, inaccurate_cells: 0, ...over });
const base = { id: 'prj_A', name: 'Pied Piper' };

test('each project stage names the one link that moves it forward, inside its organization', () => {
  expect(projectStage('hooli', { ...base, active_questions: 0, models: 2 })).toMatchObject({ key: 'questions', href: '/app?org=hooli#/p/prj_A/questions' });
  expect(projectStage('hooli', { ...base, active_questions: 3, models: 0 })).toMatchObject({ key: 'models', href: '/app?org=hooli#/models' });
  expect(projectStage('hooli', { ...base, active_questions: 3, models: 2, kpis: kpis({ cells: 0 }) })).toMatchObject({ key: 'first-run', action: 'Run questions' });
  expect(projectStage('hooli', { ...base, active_questions: 3, models: 2, kpis: kpis({ cells: 0 }),
    last_run: { id: 'run_1', status: 'running', created_at: '2026-12-01 00:00:00' } })).toMatchObject({ key: 'running', href: '/app?org=hooli#/p/prj_A/runs/run_1' });
  expect(projectStage('hooli', { ...base, active_questions: 3, models: 2, kpis: kpis({ inaccurate_cells: 2 }) }))
    .toMatchObject({ key: 'attention', href: '/app?org=hooli#/p/prj_A/reports/accuracy' });
  expect(projectStage('hooli', { ...base, active_questions: 3, models: 2, kpis: kpis(),
    last_run: { id: 'run_2', status: 'done', created_at: '2026-12-01 00:00:00', failed: 1 } })).toMatchObject({ key: 'attention', href: '/app?org=hooli#/p/prj_A/runs/run_2' });
  expect(projectStage('hooli', { ...base, active_questions: 3, models: 2, kpis: kpis() })).toMatchObject({ key: 'tracking', tone: 'ok' });
  expect(projectStage('hooli', { ...base, archived_at: '2026-12-01' }).key).toBe('archived');
});

test('organization setup walks project → questions and models → first run, then completes', () => {
  const team = '/app/organizations/team?org=hooli';
  const loading = organizationSetup('hooli', null, team);
  expect(loading.next?.key).toBe('project');
  expect(loading.complete).toBe(false);

  const empty = organizationSetup('hooli', [], team);
  expect(empty).toMatchObject({ completed: 1, total: 4, next: { key: 'project', href: '/app?org=hooli#/new' } });

  const unconfigured = organizationSetup('hooli', [{ ...base, active_questions: 0, models: 0 }], team);
  expect(unconfigured).toMatchObject({ completed: 2, next: { key: 'setup', href: '/app?org=hooli#/p/prj_A/questions' } });

  const ready = organizationSetup('hooli', [{ ...base, active_questions: 4, models: 2, kpis: kpis({ cells: 0 }) }], team);
  expect(ready).toMatchObject({ completed: 3, next: { key: 'report', href: '/app?org=hooli#/p/prj_A' } });

  const done = organizationSetup('hooli', [{ ...base, archived_at: '2026-11-01', kpis: kpis() }, { ...base, id: 'prj_B', active_questions: 4, models: 2, kpis: kpis() }], team);
  expect(done).toMatchObject({ completed: 4, next: null, complete: true });
  expect(done.steps.find((s) => s.key === 'team')).toMatchObject({ optional: true, href: team });
});

test('organization totals average visibility only over measured, active projects', () => {
  const totals = organizationTotals('hooli', [
    { ...base, active_questions: 3, models: 2, kpis: kpis({ visibility: 0.6 }), open_actions: 2 },
    { ...base, id: 'prj_B', active_questions: 3, models: 2, kpis: kpis({ visibility: 0.2, inaccurate_cells: 1 }), open_actions: 1 },
    { ...base, id: 'prj_C', active_questions: 0, models: 0 },
    { ...base, id: 'prj_D', archived_at: '2026-11-01', kpis: kpis({ visibility: 1 }), open_actions: 9 },
  ]);
  expect(totals).toMatchObject({ active: 3, measured: 2, attention: 2, openActions: 3 });
  expect(totals.avgVisibility).toBeCloseTo(0.4);
  expect(organizationTotals('hooli', []).avgVisibility).toBeNull();
});

test('a first organization opens straight onto the create form with the three-step journey', () => {
  const html = renderToStaticMarkup(<OrganizationDirectory organizations={[]} projects={[]} verified trackerAccess />);
  expect(html).toContain('Welcome to MentionMoth');
  expect(html).toContain('aria-label="Getting started"');
  expect(html).toContain('aria-label="Create your first organization"');
  expect(html).toContain('Organization name');
  expect(html).not.toContain('aria-expanded');
  const unverified = renderToStaticMarkup(<OrganizationDirectory organizations={[]} projects={[]} verified={false} trackerAccess />);
  expect(unverified).not.toContain('Welcome to MentionMoth');
});

test('the organization list shows initials, role and active project counts', () => {
  const html = renderToStaticMarkup(<OrganizationDirectory verified trackerAccess projects={[]}
    organizations={[{ name: 'Pied Piper', slug: 'pied-piper', role: 'owner', projectCount: 3 }, { name: 'Hooli', slug: 'hooli', role: 'member', projectCount: 1 }]} />);
  expect(html).toContain('>PP</span>');
  expect(html).toContain('3 projects');
  expect(html).toContain('1 project<');
  expect(html).toContain('Create organization');
});

test('the organization dashboard leads with setup, project actions and the team', () => {
  const org = { name: 'Pied Piper', slug: 'pied-piper', role: 'owner' as const };
  const html = renderToStaticMarkup(<OrganizationDirectory organizations={[org]} active={org} verified trackerAccess backLink
    projects={[{ id: 'prj_A', name: 'Middle-out', target_domain: 'piedpiper.com' }, { id: 'prj_Old', name: 'Old site', archived_at: '2026-11-01' }]} />);
  expect(html).toContain('Your role: <span class="capitalize">owner</span>');
  expect(html).toContain('1 active project');
  expect(html).toContain('href="/app?org=pied-piper#/new"');
  expect(html).toContain('href="/app/organizations/team?org=pied-piper"');
  expect(html).not.toContain('Manage invitation links');
  expect(html).not.toContain('id="team"');
  expect(html).toContain('Archived (1)');
  expect(html).toContain('All organizations');
  const readOnly = renderToStaticMarkup(<OrganizationDirectory organizations={[org]} active={org} verified trackerAccess={false}
    projects={[{ id: 'prj_A', name: 'Middle-out' }]} />);
  expect(readOnly).not.toContain('#/new');
});
