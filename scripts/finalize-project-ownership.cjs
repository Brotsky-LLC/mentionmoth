const { finalizeProjectOwnership } = require('../lib/finalizeProjectOwnership');

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--apply')) throw new Error('Usage: node scripts/finalize-project-ownership.cjs [--apply]');
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL explicitly. No default database is used by this script.');
  const db = require('../lib/db');
  try {
    const client = await db.directClient();
    try {
      console.log(JSON.stringify(await finalizeProjectOwnership(client, { apply: args[0] === '--apply' })));
    } finally {
      await client.end();
    }
  } finally {
    await db.close();
  }
}
main().catch((err) => { console.error(err.message); process.exitCode = 1; });
