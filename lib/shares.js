// Shareable report links: anyone with the link can view a read-only report for one project, without signing in.
// Each link is its own unguessable token, so links can be revoked one at a time. The public page (app/r/[token])
// only ever receives reportData(): the numbers the report shows plus its evidence pages (each AI answer with
// its verdict and citations), never prompts, facts, personas or keys.
const { randomBytes } = require('node:crypto');
const db = require('./db');
const R = require('./reports');
const { parseJSON } = require('./analyze');

const bad = (status, message) => Object.assign(new Error(message), { status });
const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const newToken = () => randomBytes(24).toString('base64url'); // 192 bits, 32 characters
const iso = (ts) => (ts ? ts.replace(' ', 'T') + 'Z' : null);
const out = (r) => ({
  id: r.id, project_id: r.project_id, token: r.token, label: r.label || '', created_by: r.created_by || null,
  created_at: iso(r.created_at), expires_at: iso(r.expires_at), revoked_at: iso(r.revoked_at),
  last_viewed_at: iso(r.last_viewed_at), views: Number(r.views || 0),
  active: !r.revoked_at && (!r.expires_at || Date.parse(iso(r.expires_at)) > Date.now()),
});

/** Links for one project, newest first (revoked ones too, so it's clear what was turned off). */
async function list(projectId) {
  return (await db.prepare('SELECT * FROM report_shares WHERE project_id=? ORDER BY seq DESC').all(projectId)).map(out);
}

/** New link. days: optional lifetime (1–365); empty = never expires. */
async function create(projectId, { label, days } = {}, actor) {
  const p = await db.prepare('SELECT id FROM projects WHERE id=?').get(projectId);
  if (!p) throw bad(404, 'Project not found');
  const name = String(label ?? '').trim();
  if (name.length > 100) throw bad(400, 'Keep the label under 100 characters');
  let life = null;
  if (days != null && days !== '') {
    life = Number(days);
    if (!Number.isInteger(life) || life < 1 || life > 365) throw bad(400, 'Expiry must be 1 to 365 days, or never');
  }
  const row = await db.prepare(`INSERT INTO report_shares (project_id, token, label, created_by, expires_at)
    VALUES (?, ?, ?, ?, CASE WHEN ?::integer IS NULL THEN NULL ELSE now() + (?::integer * interval '1 day') END)`)
    .run(projectId, newToken(), name, actor || null, life, life);
  return out(await db.prepare('SELECT * FROM report_shares WHERE id=?').get(row.lastInsertRowid));
}

/** Turn a link off for good. Anyone who opens it afterwards gets "not found". */
async function revoke(projectId, id) {
  if (typeof id !== 'string' || !/^shr_[A-Za-z0-9]{8}$/.test(id)) throw bad(404, 'No such link');
  const { changes } = await db.prepare('UPDATE report_shares SET revoked_at=now() WHERE id=? AND project_id=? AND revoked_at IS NULL').run(id, projectId);
  if (!changes) {
    const row = await db.prepare('SELECT id FROM report_shares WHERE id=? AND project_id=?').get(id, projectId);
    if (!row) throw bad(404, 'No such link');
  }
  return out(await db.prepare('SELECT * FROM report_shares WHERE id=?').get(id));
}

/** The live link for this token, or null (unknown, revoked, expired, or a malformed token). */
async function resolve(token) {
  if (typeof token !== 'string' || !TOKEN.test(token)) return null;
  return (await db.prepare(`SELECT * FROM report_shares WHERE token=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`).get(token)) || null;
}

/**
 * What a report shows, and nothing else: page one's numbers, then the evidence (every answer behind them).
 * Always the latest data: a link keeps showing new runs until it's revoked.
 */
async function reportData(projectId) {
  const [s, d, g, c] = await Promise.all([
    R.summary(projectId, { persona: '' }), R.digest(projectId, 30), R.gaps(projectId, { persona: '' }), R.citations(projectId, { persona: '' }),
  ]);
  const k = s.kpis;
  return {
    generated_at: new Date().toISOString(),
    project: { name: s.project.name, target_domain: s.project.target_domain || '' },
    questions: s.questions.filter((q) => q.active).length,
    models: s.models.map((m) => m.name),
    kpis: { visibility: k.visibility ?? null, recommended_rate: k.recommended_rate ?? null, avg_position: k.avg_position ?? null, cited_rate: k.cited_rate ?? null },
    summary: d.empty ? null : d.summary || null,
    trend: s.trend.filter((t) => t.visibility != null).map((t) => ({ created_at: t.created_at, visibility: t.visibility })),
    per_model: s.perModel.filter((m) => m.cells).map((m) => ({ id: m.id, name: m.name, visibility: m.visibility ?? null })),
    share_of_voice: s.shareOfVoice.map((x) => ({ name: x.name, cells: x.cells, you: !!x.you })),
    gaps: g.slice(0, 8).map((x) => ({ question_id: x.question_id, question: x.question, competitors: x.competitors.slice(0, 3).map((y) => y.name) })),
    outreach: (c.outreach || []).slice(0, 10).map((x) => ({ domain: x.domain, answers_without_you: x.answers_without_you })),
    appendix: await answerAppendix(projectId, s),
    latest: d.empty ? null : { id: d.latest.id, number: d.latest.number ?? null, created_at: d.latest.created_at },
  };
}

/** One stored answer as an evidence page shows it: the text, what the analysis found, and its sources. */
function evidenceAnswer(row) {
  const num = (v) => (v == null ? null : Number(v));
  const list = (v) => { const x = parseJSON(v, []); return Array.isArray(x) ? x : []; };
  return {
    id: row.id, content: row.content, resolved_model: row.resolved_model ?? null, sample_idx: num(row.sample_idx),
    created_at: iso(row.created_at), run_number: num(row.run_number), web_search: num(row.web_search),
    brand_mentioned: !!Number(row.brand_mentioned), brand_position: num(row.brand_position) || null,
    // Only a judged answer has a recommendation verdict; null means the judge didn't look at it.
    recommended: Number(row.judged) ? !!Number(row.recommended) : null,
    brand_cited: !!Number(row.brand_cited), inaccurate: !!Number(row.inaccurate),
    competitors: list(row.competitors).filter((x) => typeof x === 'string'),
    citations: list(row.citations)
      .map((c) => (typeof c === 'string' ? { url: c, title: '' } : { url: String(c?.url || ''), title: String(c?.title || '') }))
      .filter((c) => /^https?:\/\//i.test(c.url)),
  };
}

/** The same default-persona snapshot as the report: each question/model cell's latest
 * successful run, including every stored sample from that cell. */
async function answerAppendix(projectId, { questions, models, cells }) {
  const visibleQuestions = questions.filter((q) => q.active && !q.ignored);
  const ids = visibleQuestions.flatMap((q) => models.flatMap((m) => cells[`${q.id}|${m.id}`]?.response_ids || []));
  const rows = ids.length ? await db.prepare(`SELECT r.id, r.content, r.resolved_model, r.sample_idx, r.created_at, ru.number run_number, ru.web_search,
      r.brand_mentioned, r.brand_position, r.recommended, r.judged, r.brand_cited, r.inaccurate, r.competitors, r.citations
    FROM responses r JOIN runs ru ON ru.id=r.run_id
    WHERE r.project_id=? AND r.status='ok' AND r.id=ANY(?::text[])`).all(projectId, ids) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    models,
    questions: visibleQuestions.map((q) => ({
      id: q.id, text: q.text,
      cells: models.map((m) => {
        const c = cells[`${q.id}|${m.id}`];
        if (!c) return null;
        return {
          mentions: c.mentions, samples: c.n, position: c.position, cited: c.cited, inaccurate: c.inaccurate,
          competitors: c.competitor_names,
          answers: c.response_ids.map((id) => (byId.has(id) ? evidenceAnswer(byId.get(id)) : { id, content: null })),
        };
      }),
    })),
  };
}

/** Public view: the report for a live token (counts the view), or null. */
async function publicReport(token) {
  const share = await resolve(token);
  if (!share) return null;
  await db.prepare('UPDATE report_shares SET views=views+1, last_viewed_at=now() WHERE id=?').run(share.id).catch(() => {});
  return reportData(share.project_id);
}

/**
 * The numbers for a link's social share card (app/r/[token]/opengraph-image.tsx), or null for a dead link.
 * Link unfurlers fetch this, not people, so it does not count a view. Only headline numbers: no questions or answers.
 */
async function shareCard(token) {
  const share = await resolve(token);
  if (!share) return null;
  const s = await R.summary(share.project_id, { persona: '' });
  const k = s.kpis;
  return {
    project: { name: s.project.name, target_domain: s.project.target_domain || '' },
    questions: s.questions.filter((q) => q.active).length,
    kpis: { visibility: k.visibility ?? null, recommended_rate: k.recommended_rate ?? null, cited_rate: k.cited_rate ?? null },
    per_model: s.perModel.filter((m) => m.cells).map((m) => ({ name: m.name, visibility: m.visibility ?? null })),
    updated_at: iso(String(s.trend.filter((t) => t.visibility != null).at(-1)?.created_at ?? '').replace(/Z$/, '')) || null,
  };
}

module.exports = { list, create, revoke, resolve, reportData, publicReport, shareCard, evidenceAnswer, TOKEN };
