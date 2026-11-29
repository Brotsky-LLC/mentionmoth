// SQLite storage using Node's built-in node:sqlite (Node >= 22.13). No native deps.
// Schema is created on first run and migrated additively (existing data is never dropped).
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'tracker.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  brand_terms TEXT DEFAULT '[]',
  competitor_terms TEXT DEFAULT '[]',
  system_prompt TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  tags TEXT DEFAULT '',
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tracked_models (
  id TEXT PRIMARY KEY,
  name TEXT,
  prompt_price REAL DEFAULT 0,
  completion_price REAL DEFAULT 0,
  enabled INTEGER DEFAULT 1,
  added_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  status TEXT DEFAULT 'running',
  web_search INTEGER DEFAULT 0,
  trigger TEXT DEFAULT 'manual',
  total INTEGER DEFAULT 0,
  completed INTEGER DEFAULT 0,
  failed INTEGER DEFAULT 0,
  cost REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL,
  status TEXT DEFAULT 'pending',
  content TEXT,
  error TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  cost REAL,
  latency_ms INTEGER,
  brand_mentioned INTEGER,
  brand_position INTEGER,
  competitors TEXT,
  citations TEXT,
  brand_cited INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

-- AI-generated content cached per project (briefs, why-not-us, digests…)
CREATE TABLE IF NOT EXISTS insights (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  ref TEXT DEFAULT '',
  content TEXT,
  model TEXT,
  cost REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
-- Prioritized to-do list (#34)
CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  detail TEXT DEFAULT '',
  kind TEXT DEFAULT '',
  impact TEXT DEFAULT 'medium',
  question_id INTEGER,
  status TEXT DEFAULT 'open',
  created_at TEXT DEFAULT (datetime('now'))
);
-- In-app notifications / alert log (#44)
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  level TEXT DEFAULT 'info',
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  link TEXT DEFAULT '',
  read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
-- Models seen in the OpenRouter catalog, for new-release alerts (#36)
CREATE TABLE IF NOT EXISTS catalog_seen (
  id TEXT PRIMARY KEY,
  first_seen TEXT DEFAULT (datetime('now')),
  acknowledged INTEGER DEFAULT 0
);
`);

// ---- additive migrations ----
function addColumns(table, cols) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  for (const [name, def] of cols) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
}
addColumns('projects', [
  ['target_domain', "TEXT DEFAULT ''"],        // e.g. prlane.com — used for "your page" citations
  ['facts', "TEXT DEFAULT ''"],                // product fact sheet for fact-checking (#31)
  ['exclude_terms', "TEXT DEFAULT '[]'"],      // phrases that should NOT count as a brand mention (#41)
  ['personas', "TEXT DEFAULT '[]'"],           // [{name, prompt}] (#39)
  ['schedule', "TEXT DEFAULT '{}'"],           // {freq, dow, hour, web, samples} (#43)
  ['alerts', "TEXT DEFAULT '{}'"],             // {drop_pts, new_competitor, inaccuracy} (#44)
  ['budget_run', 'REAL DEFAULT 0'],            // USD, 0 = no cap (#47)
  ['budget_month', 'REAL DEFAULT 0'],
  ['last_scheduled_at', 'TEXT'],
  ['openrouter_api_key', 'TEXT'],              // optional per-project override of the global key
  ['linear_api_key', 'TEXT'],                  // optional per-project Linear key
  ['linear_team', 'TEXT'],
]);
addColumns('questions', [
  ['target_url', "TEXT DEFAULT ''"],           // page that should answer this question (#21)
  ['parent_id', 'INTEGER'],                    // set for AI rephrasings (#27)
  ['ignored', 'INTEGER DEFAULT 0'],            // still runs, but excluded from metrics/reports (e.g. branded questions)
]);
addColumns('tracked_models', [
  ['web_mode', "TEXT DEFAULT 'tool'"],         // tool | native | none (#40)
]);
addColumns('runs', [
  ['settings', "TEXT DEFAULT '{}'"],           // temperature, max_tokens, samples, personas, filters (#42)
  ['summary', 'TEXT'],                         // AI run summary (#32)
  ['budget_stopped', 'INTEGER DEFAULT 0'],
]);
addColumns('responses', [
  ['sample_idx', 'INTEGER DEFAULT 0'],         // #37
  ['persona', "TEXT DEFAULT ''"],              // #39
  ['resolved_model', 'TEXT'],                  // actual model behind an alias (#38)
  ['generation_id', 'TEXT'],                   // OpenRouter request id (#22)
  ['judged', 'INTEGER DEFAULT 0'],             // #25
  ['judge', 'TEXT'],                           // JSON from AI scoring
  ['recommended', 'INTEGER'],
  ['sentiment', 'TEXT'],
  ['inaccurate', 'INTEGER DEFAULT 0'],
  ['tools_mentioned', 'TEXT'],                 // #28
  ['answer_urls', 'TEXT'],                     // [{url, ok, status}] (#20)
  ['judge_cost', 'REAL DEFAULT 0'],
]);

db.exec(`
CREATE INDEX IF NOT EXISTS idx_resp_project ON responses(project_id, question_id, model_id);
CREATE INDEX IF NOT EXISTS idx_resp_run ON responses(run_id);
CREATE INDEX IF NOT EXISTS idx_insights ON insights(project_id, kind, ref);
`);

// Any run left "running" from a previous process can't finish — mark it.
db.prepare(`UPDATE runs SET status='interrupted', finished_at=datetime('now') WHERE status='running'`).run();
db.prepare(`UPDATE responses SET status='error', error='Interrupted (server restarted)' WHERE status='pending'`).run();

db.getSetting = (key) => db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ?? null;
db.setSetting = (key, value) => {
  if (value == null || value === '') db.prepare('DELETE FROM settings WHERE key=?').run(key);
  else db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')`).run(key, String(value));
};
db.json = (s, fallback) => { try { return s == null || s === '' ? fallback : JSON.parse(s); } catch { return fallback; } };
db.notify = (projectId, level, title, body = '', link = '') =>
  db.prepare('INSERT INTO notifications (project_id, level, title, body, link) VALUES (?,?,?,?,?)').run(projectId, level, title, body, link);

module.exports = db;
