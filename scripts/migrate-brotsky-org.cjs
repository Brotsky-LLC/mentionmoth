// Standalone data migration. By default only prints counts. Never use an implicit DB target.
const args = process.argv.slice(2);
if ((args.length > 0 && (args.length !== 1 || args[0] !== '--apply')) || !process.env.DATABASE_URL || !process.env.CLERK_SECRET_KEY) {
  console.error('Usage: DATABASE_URL=<target> CLERK_SECRET_KEY=<matching Clerk instance> node scripts/migrate-brotsky-org.cjs [--apply]');
  process.exit(1);
}
const { bootstrapBrotskyOrganization } = require('../lib/brotskyOrganizationBootstrap');
const db = require('../lib/db');
const apply = args.includes('--apply');

async function loadUser(id) {
  const res = await fetch('https://api.clerk.com/v1/users/' + encodeURIComponent(id), {
    headers: { Authorization: 'Bearer ' + process.env.CLERK_SECRET_KEY },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error('Could not verify the recorded owner in the configured Clerk instance.');
  const raw = await res.json();
  return {
    id: raw.id,
    emailAddresses: (raw.email_addresses ?? []).map((item) => ({ emailAddress: item.email_address, verification: item.verification })),
  };
}

bootstrapBrotskyOrganization({ loadUser, dryRun: !apply })
  .then((result) => console.log(JSON.stringify(result)))
  .catch((error) => {
    if (error.code) console.error('Database migration failed. Check the target and ensure the current schema is installed.');
    else console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.pool.end());
