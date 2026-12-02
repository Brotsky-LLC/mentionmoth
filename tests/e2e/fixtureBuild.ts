// esbuild for the component fixtures. Without the optional mm-billing package, its entry points
// resolve to the self-hosted stand-ins (lib/extensions/standIns.js), as in next.config.ts.
import { build as esbuild, type BuildOptions } from 'esbuild';
import { createRequire } from 'node:module';
import path from 'node:path';

const { absoluteBillingStandIns } = createRequire(path.join(process.cwd(), 'package.json'))('./lib/extensions/standIns.js');

export function build<T extends BuildOptions>(options: T) {
  return esbuild({ ...options, alias: { ...absoluteBillingStandIns(), ...options.alias } });
}
