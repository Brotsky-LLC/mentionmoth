// Preloaded by `bun test` (see bunfig.toml): every test run gets its own throwaway SQLite file,
// so tests never touch data/tracker.db.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aqt-unit-'));
process.env.DB_PATH = path.join(dir, 'test.db');
delete process.env.OPENROUTER_API_KEY;
