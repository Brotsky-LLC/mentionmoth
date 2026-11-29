// Playwright webServer: boots the fake OpenRouter + the app on a fresh temp DB.
// Never touches data/tracker.db or the real OpenRouter API.
const { spawn, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const PORT = process.env.E2E_PORT || '3838';
const MOCK_PORT = process.env.E2E_MOCK_PORT || '4998';

if (!fs.existsSync(path.join(root, 'dist', 'index.html')) || process.env.E2E_BUILD) {
  execSync('npm run -s build:web', { cwd: root, stdio: 'inherit' });
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aqt-e2e-'));
const env = {
  ...process.env,
  MOCK_PORT,
  PORT,
  DB_PATH: path.join(dir, 'e2e.db'),
  OPENROUTER_BASE_URL: `http://127.0.0.1:${MOCK_PORT}/api/v1`,
  OPENROUTER_API_KEY: 'test-key',
  DISABLE_SCHEDULER: '1',
  SITE_FETCH_BASE: `http://127.0.0.1:${MOCK_PORT}/site`,
};
const kids = [
  spawn(process.execPath, [path.join(root, 'tests', 'mock-openrouter.js')], { env, stdio: 'inherit' }),
  spawn(process.execPath, ['--no-warnings', path.join(root, 'server.js')], { env, stdio: 'inherit', cwd: root }),
];
const stop = () => { for (const k of kids) k.kill(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const k of kids) k.on('exit', (code) => { if (code) { console.error('e2e server process exited', code); stop(); } });
