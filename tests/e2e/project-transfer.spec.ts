import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { build } from './fixtureBuild';
import pg from 'pg';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { billingInstalled } = createRequire(join(process.cwd(), 'package.json'))('./lib/extensions/standIns.js');

test('transfer settings confirm a destination, keep history, and change organization access', async ({ page, request }) => {
  const name = process.env.E2E_DB_NAME || '';
  if (!/^aqt_e2e_\d+_[a-z0-9]+$/.test(name)) throw new Error('Refusing to seed a non-test database.');
  const url = new URL(process.env.TEST_DATABASE_URL || 'postgres://mentionmoth:mentionmoth@127.0.0.1:5433/postgres');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Use a local E2E database.');
  url.pathname = '/' + name;
  process.env.DATABASE_URL = url.href;
  process.env.DATABASE_URL_UNPOOLED = url.href;
  const db = new pg.Client({ connectionString: url.href });
  const { dispatch } = await import('../../lib/api.js');
  const { listOrganizationProjects } = await import('../../lib/organizationMembership.js');
  const owner = 'user_E2eTransferOwner';
  const oldMember = 'user_E2eOldMember';
  const newMember = 'user_E2eNewMember';
  const source = { id: randomUUID(), name: 'Old Company', slug: 'old-company-' + randomUUID(), role: 'owner' };
  const destination = { id: randomUUID(), name: 'New Company', slug: 'new-company-' + randomUUID(), role: 'owner' };
  const full = { id: randomUUID(), name: 'Full Company', slug: 'full-company-' + randomUUID(), role: 'owner',
    usage: { plan: 'free', used: 0, limit: 1 } }; // Stale view: another member fills the slot before the owner clicks.
  let projectId: string | undefined;
  await db.connect();
  try {
    for (const org of [source, destination, full]) {
      await db.query('INSERT INTO owned_organizations(id,name,slug) VALUES ($1,$2,$3)', [org.id, org.name, org.slug]);
      await db.query("INSERT INTO owned_organization_members VALUES ($1,$2,'owner',now()),($1,$3,'member',now())",
        [org.id, owner, org.id === source.id ? oldMember : newMember]);
    }
    await db.query("INSERT INTO projects(name,owned_organization_id) VALUES ('Occupied slot',$1)", [full.id]);
    const created = await db.query(`INSERT INTO projects(name,owned_organization_id,schedule)
      VALUES ('Project to move',$1,'{"freq":"daily","hour":10}') RETURNING id`, [source.id]);
    projectId = String(created.rows[0].id);
    const question = await db.query("INSERT INTO questions(project_id,text) VALUES ($1,'Old question stays') RETURNING id", [projectId]);
    const qid = String(question.rows[0].id);
    const path = `/app?org=${source.slug}`;
    const destinationPath = `/app?org=${destination.slug}`;
    const endpoint = `/api/projects/${projectId}/transfer`;
    const { outputFiles } = await build({ entryPoints: ['tests/e2e/fixtures/project-transfer.tsx'], bundle: true, minify: true, write: false,
      define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' } });
    const app = await (await request.get('/app')).text();
    const styles = app.match(/<link[^>]*rel="stylesheet"[^>]*>/g) ?? [];
    expect(styles.length).toBeGreaterThan(0);
    const props = JSON.stringify({ projectId, projectName: 'Project to move', source, destinations: [destination, full] })
      .replaceAll('&', '&amp;').replaceAll("'", '&#39;').replaceAll('<', '&lt;');
    // Clerk's hosted sign-in is deliberately absent in E2E. Use the real
    // settings component and dispatcher with a fixed authenticated test actor.
    await page.route('**' + path, route => route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' +
        styles.join('') + `<div id="fixture" data-props='${props}'></div>` }));
    let writes = 0;
    await page.route('**' + endpoint, async route => {
      const sent = route.request();
      writes++;
      const response = await dispatch(new Request(sent.url(), {
        method: sent.method(), headers: await sent.allHeaders(), body: sent.postData(),
      }), { admin: false, projectUserId: async () => owner });
      await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
    });
    await page.route('**' + destinationPath, async route => {
      const projects = await listOrganizationProjects(newMember, destination.slug);
      expect(projects.map(p => p.id)).toEqual([projectId]);
      await route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<h1>New Company: Project to move</h1>' });
    });
    const readQuestion = (actor: string) => dispatch(new Request('https://fixture.test/api/questions/' + qid), {
      admin: false, projectUserId: async () => actor,
    });
    expect((await readQuestion(oldMember)).status).toBe(200);
    expect((await readQuestion(newMember)).status).toBe(404);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path + `#/p/${projectId}/settings`);
    await page.addScriptTag({ content: outputFiles[0]!.text });
    await page.getByRole('button', { name: 'Transfer project', exact: true }).click();
    let dialog = page.getByRole('dialog', { name: 'Transfer project ownership' });
    await expect(dialog.getByRole('button', { name: 'Confirm transfer' })).toBeDisabled();
    await expect(dialog.getByText(/Existing public links and AI tool access will be revoked/)).toBeVisible();
    await dialog.getByRole('combobox', { name: 'Destination organization' }).selectOption(destination.slug);
    await expect(dialog.getByRole('button', { name: 'Confirm transfer' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(writes).toBe(0);
    await page.getByRole('button', { name: 'Transfer project', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Transfer project ownership' });
    const picker = dialog.getByRole('combobox', { name: 'Destination organization' });
    const confirmation = dialog.getByRole('checkbox', { name: 'I understand and want to move this project' });
    // Plan limits come from the billing provider; a self-hosted build has none.
    if (billingInstalled()) {
      await picker.selectOption(full.slug);
      await confirmation.click();
      const blocked = page.waitForResponse(r => r.url().endsWith(endpoint) && r.request().method() === 'POST');
      await dialog.getByRole('button', { name: 'Confirm transfer' }).click();
      expect((await blocked).status()).toBe(409);
      await expect(dialog.getByText('Project limit reached')).toBeVisible();
      await expect(dialog.getByRole('link', { name: 'Compare upgrade options' })).toHaveAttribute('href', `/app?org=${full.slug}#/plans`);
      await expect(dialog.getByRole('button', { name: 'Confirm transfer' })).toBeDisabled();
      expect((await readQuestion(oldMember)).status).toBe(200);
    }

    await picker.selectOption(destination.slug);
    await confirmation.click();
    const transferred = page.waitForResponse(r => r.url().endsWith(endpoint) && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Confirm transfer' }).click();
    expect((await transferred).status()).toBe(200);
    await expect(page).toHaveURL(destinationPath + `#/p/${projectId}/settings`);
    await expect(page.getByRole('heading', { name: 'New Company: Project to move' })).toBeVisible();
    expect(writes).toBe(billingInstalled() ? 2 : 1);
    expect((await readQuestion(oldMember)).status).toBe(404);
    expect(await (await readQuestion(newMember)).json()).toMatchObject({ question: { text: 'Old question stays' } });
  } finally {
    if (projectId) {
      await db.query('DELETE FROM owned_project_transfers WHERE project_id=$1', [projectId]);
      await db.query('DELETE FROM projects WHERE id=$1', [projectId]);
    }
    await db.query('DELETE FROM projects WHERE owned_organization_id=$1', [full.id]);
    await db.query('DELETE FROM owned_organizations WHERE id=ANY($1::uuid[])', [[source.id, destination.id, full.id]]);
    await db.end();
  }
});
