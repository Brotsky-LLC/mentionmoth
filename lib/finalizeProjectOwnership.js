/**
 * Explicit phase two. Do not call on startup: an operator needs to give each
 * historical project a destination before this incompatible schema change.
 */
async function finalizeProjectOwnership(client, { apply = false } = {}) {
  const pending = async () => Number((await client.query(
    'SELECT count(*) AS pending FROM projects WHERE owned_organization_id IS NULL'
  )).rows[0].pending);
  const enforced = async () => !!(await client.query(`
    SELECT attnotnull FROM pg_attribute
    WHERE attrelid='projects'::regclass AND attname='owned_organization_id' AND NOT attisdropped
  `)).rows[0]?.attnotnull;

  if (!apply) return { pending: await pending(), enforced: await enforced() };
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout = '3s'");
    await client.query("SET LOCAL statement_timeout = '30s'");
    await client.query('LOCK TABLE projects IN ACCESS EXCLUSIVE MODE');
    const count = await pending();
    if (count) throw new Error(`${count} unassigned project(s). Assign them in Admin before enforcing ownership. No changes made.`);
    if (!await enforced()) await client.query('ALTER TABLE projects ALTER COLUMN owned_organization_id SET NOT NULL');
    await client.query('COMMIT');
    return { pending: 0, enforced: true };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

module.exports = { finalizeProjectOwnership };
