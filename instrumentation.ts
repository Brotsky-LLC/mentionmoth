// Runs once when the Next.js server starts (dev and prod): database migrations, one-time SQLite import,
// marking interrupted runs, and the built-in scheduler.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const g = globalThis as any;
  if (g.__mmStarted) return; // hot reload re-runs this module
  g.__mmStarted = true;
  const { boot } = await import('./lib/boot');
  await boot();
}
