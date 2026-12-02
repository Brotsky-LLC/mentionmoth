// Fetches the private billing provider (Brotsky-LLC/mentionmoth-billing) into packages/mm-billing
// before dependencies are installed. The folder is an npm workspace, so the install then links it
// as node_modules/mm-billing and lib/extensions/billing.js loads it.
//
// Runs only when MM_BILLING_GITHUB_TOKEN is set (Vercel). Without it nothing happens and the app
// builds self-hosted. MM_BILLING_REF picks a branch, tag or commit (default: main).
// The token is passed to git in a header for this one command, never written to disk or logged.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';

const token = process.env.MM_BILLING_GITHUB_TOKEN;
const ref = process.env.MM_BILLING_REF || 'main';
const repo = 'https://github.com/Brotsky-LLC/mentionmoth-billing.git';
const target = path.join(import.meta.dirname, '..', 'packages', 'mm-billing');

if (!token) {
  console.log('mm-billing: MM_BILLING_GITHUB_TOKEN is not set; building without the billing provider (self-hosted).');
  process.exit(0);
}
if (!/^[A-Za-z0-9_./-]{1,200}$/.test(ref) || ref.startsWith('-')) {
  console.error('mm-billing: MM_BILLING_REF must be a branch, tag or commit.');
  process.exit(1);
}

// A developer's own checkout (it has .git) is never replaced.
if (existsSync(path.join(target, '.git'))) {
  console.log('mm-billing: packages/mm-billing is a git checkout; leaving it as it is.');
  process.exit(0);
}

const auth = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`;
const git = (args, cwd) => execFileSync('git', ['-c', `http.extraHeader=${auth}`, ...args], { cwd, stdio: ['ignore', 'inherit', 'inherit'] });

try {
  rmSync(target, { recursive: true, force: true });
  git(['init', '-q', target]);
  git(['fetch', '-q', '--depth', '1', repo, ref], target);
  git(['checkout', '-q', 'FETCH_HEAD'], target);
  // Not a checkout anyone develops in; drop git metadata so nothing token-related lingers.
  rmSync(path.join(target, '.git'), { recursive: true, force: true });
} catch {
  // A deploy that is meant to bill must not silently fall back to self-hosted.
  console.error(`mm-billing: could not fetch ${ref} from Brotsky-LLC/mentionmoth-billing. Check MM_BILLING_GITHUB_TOKEN can read it.`);
  process.exit(1);
}
if (!existsSync(path.join(target, 'index.js'))) {
  console.error('mm-billing: the fetched repository has no index.js.');
  process.exit(1);
}
console.log(`mm-billing: fetched ${ref}.`);

// A node_modules restored from a build cache made before the package existed can look up to date
// to bun, which then never links the workspace. Start that install from scratch.
const modules = path.join(import.meta.dirname, '..', 'node_modules');
if (existsSync(modules) && !existsSync(path.join(modules, 'mm-billing'))) {
  rmSync(modules, { recursive: true, force: true });
  console.log('mm-billing: cleared a cached node_modules without mm-billing so the install links it.');
}
