import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { build } from './fixtureBuild';

let script: string;
test.beforeAll(async () => {
  const result = await build({ entryPoints: ['tests/e2e/fixtures/organization-dashboard.tsx'], bundle: true, minify: true, write: false,
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' } });
  script = result.outputFiles[0]!.text;
});

const org = { name: 'Pied Piper', slug: 'pied-piper', role: 'owner' };

async function mount(page: Page, request: APIRequestContext, path: string, config: object) {
  // The local suite has no Clerk sign-in: serve the app stylesheet and mount the real directory with fixture memberships.
  const app = await (await request.get('/app')).text();
  const styles = app.match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
  expect(styles.length).toBeGreaterThan(0);
  const data = JSON.stringify(config).replaceAll('&', '&amp;').replaceAll("'", '&#39;').replaceAll('<', '&lt;');
  await page.route(url => url.pathname + url.search === path, route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' + styles.join('')
      + `<main class="p-4 sm:p-8"><div id="fixture" data-config='${data}'></div></main>` }));
  await page.goto(path);
  await page.addScriptTag({ content: script });
}

const kpis = (cells: number, extra = {}) => ({ visibility: cells ? 0.62 : null, recommended_rate: cells ? 0.31 : null, avg_position: cells ? 1.8 : null, cells, inaccurate_cells: 0, ...extra });

test('a new organization lands on a setup guide whose next step follows the first project', async ({ page, request }) => {
  let home: any[] = [];
  await page.route(url => url.pathname === '/api/home', route => route.fulfill({ json: { projects: home, unread: 0 } }));
  const projects = [{ id: 'prj_Middle', name: 'Middle-out', target_domain: 'piedpiper.example' }];
  home = [{ id: 'prj_Middle', name: 'Middle-out', questions: 0, active_questions: 0, models: 2, kpis: kpis(0), trend: [], last_run: null, open_actions: 0, schedule: {} }];
  await mount(page, request, '/app/organizations?org=pied-piper', { organizations: [org], active: org, projects });

  const guide = page.getByRole('region', { name: 'Get to your first report' });
  await expect(guide.getByText('2 of 4 steps done')).toBeVisible();
  await expect(guide.getByRole('link', { name: /Next: Add questions and models/ })).toHaveAttribute('href', '/app?org=pied-piper#/p/prj_Middle/questions');
  await expect(guide.locator('[data-step="project"]')).toHaveAttribute('data-state', 'done');
  await expect(guide.locator('[data-step="team"] a')).toHaveAttribute('href', '/app/organizations/team?org=pied-piper');
  const card = page.getByRole('list', { name: 'Organization projects' }).getByRole('listitem').first();
  await expect(card.getByTestId('project-stage')).toHaveText('Needs questions');
  await expect(card.getByText('0 questions · 2 models · no answers yet')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Organization summary' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Invite teammates' })).toHaveAttribute('href', '/app/organizations/team?org=pied-piper');
  await expect(page.getByRole('heading', { name: 'Invite your team' })).toHaveCount(0);

  // Configured but not yet run: the guide points at the project's run button.
  home = [{ ...home[0], questions: 3, active_questions: 3 }];
  await page.reload();
  await page.addScriptTag({ content: script });
  await expect(guide.getByRole('link', { name: /Next: Run your first check/ })).toHaveAttribute('href', '/app?org=pied-piper#/p/prj_Middle');
  await expect(card.getByRole('link', { name: 'Run questions for Middle-out' })).toBeVisible();
});

test('once answers exist the dashboard shows organization totals and per-project health', async ({ page, request }) => {
  const rows = [
    { id: 'prj_Middle', name: 'Middle-out', target_domain: 'piedpiper.example', active_questions: 6, models: 3,
      kpis: kpis(18), trend: [{ id: 'r1', visibility: 0.4 }, { id: 'r2', visibility: 0.62 }],
      last_run: { id: 'run_2', status: 'done', created_at: '2026-11-30 12:00:00', failed: 0 }, open_actions: 2, schedule: { freq: 'weekly' } },
    { id: 'prj_Box', name: 'The Box', target_domain: 'box.example', active_questions: 4, models: 3,
      kpis: kpis(12, { inaccurate_cells: 2, visibility: 0.2 }), trend: [],
      last_run: { id: 'run_9', status: 'done', created_at: '2026-11-29 12:00:00', failed: 0 }, open_actions: 1, schedule: {} },
  ];
  await page.route(url => url.pathname === '/api/home', route => {
    expect(new URL(route.request().url()).searchParams.get('ids')).toBe('prj_Middle,prj_Box');
    return route.fulfill({ json: { projects: rows, unread: 0 } });
  });
  await mount(page, request, '/app/organizations?org=pied-piper', { organizations: [org], active: org,
    projects: rows.map(({ id, name, target_domain }) => ({ id, name, target_domain })) });

  await expect(page.getByRole('region', { name: 'Get to your first report' })).toHaveCount(0);
  const summary = page.getByRole('region', { name: 'Organization summary' });
  await expect(summary.getByText('41%')).toBeVisible();
  await expect(summary.getByText('Need attention').locator('..')).toContainText('1');
  await expect(summary.getByText('Open actions').locator('..')).toContainText('3');
  const cards = page.getByRole('list', { name: 'Organization projects' });
  await expect(cards.getByTestId('project-stage')).toHaveText(['Tracking', 'Needs attention']);
  await expect(cards.getByRole('link', { name: 'Review inaccurate answers for The Box' }))
    .toHaveAttribute('href', '/app?org=pied-piper#/p/prj_Box/reports/accuracy');

  await page.setViewportSize({ width: 390, height: 844 });
  const [first, second] = await Promise.all(['Middle-out', 'The Box'].map(name => cards.getByRole('link', { name: new RegExp('^' + name) }).boundingBox()));
  expect(first!.x).toBe(second!.x);
  expect(first!.y).toBeLessThan(second!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a first organization goes from the welcome form straight to creating its first project', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mount(page, request, '/app/organizations', { organizations: [], projects: [] });
  await expect(page.getByRole('heading', { name: 'Welcome to MentionMoth' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Getting started' }).getByRole('listitem')).toHaveCount(3);
  const form = page.getByRole('form', { name: 'Create your first organization' });
  await form.getByRole('textbox', { name: 'Organization name' }).fill('Pied Piper');
  await expect(form.getByRole('textbox', { name: 'Organization URL slug' })).toHaveValue('pied-piper');
  await page.route('**/api/onboarding/organizations', route => {
    expect(route.request().postDataJSON()).toEqual({ name: 'Pied Piper', slug: 'pied-piper' });
    return route.fulfill({ json: { slug: 'pied-piper' } });
  });
  await form.getByRole('button', { name: 'Create organization' }).click();
  // Local mode has no memberships, so the app opens the new-project dialog without an org picker.
  await expect(page).toHaveURL(/\/app\?org=pied-piper#\//);
  await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible();
});
