# Project organization rollout

1. Deploy the application first, including migration 23. New hosted web projects require a selected MentionMoth organization and current membership. Duplicate and Settings import use the source project's organization; generic import accepts a membership-checked destination. The unauthenticated local development path requires both a loopback request and a loopback Postgres URL; it uses a local workspace.
2. In **Admin → MentionMoth organizations**, find the destination and choose **Assign projects**. Select only the matching legacy projects, review the destination, and confirm. The assignment preserves project IDs, history, reports, archived status, and settings. It does not move projects that already have an organization, switch billing or settings, or revoke existing project-specific share links or credentials. Each successful change records the project, destination, verified admin identity, and time.
3. Replace any MCP create credential that predates this change. Creation grants require an explicit MentionMoth-owned organization UUID; old unbound credentials no longer advertise project creation. Existing project-specific read/edit grants continue unchanged. Legacy SQLite import requires `SQLITE_IMPORT_ORGANIZATION_ID` pointing to an existing organization; automatic legacy import is skipped without it.
4. Verify the new application is the only writer and ensure no unassigned projects remain (including archived projects). With the intended database connection explicitly set, first run a dry run:
   ```sh
   node scripts/finalize-project-ownership.cjs
   ```
   If the result is `pending: 0`, and the release operator has approved enforcing the change, run:
   ```sh
   node scripts/finalize-project-ownership.cjs --apply
   ```
   This short, bounded operation rechecks for orphans under the table lock and makes the ownership column `NOT NULL`. It does not assign anyone’s projects. If rows remain or the lock times out, it does not alter the schema. Re-run without flags to verify `enforced: true`. This phase is deliberately not an automatic deployment migration.

Migration 25 adds owner-to-owner transfer of previously assigned projects in Project settings. Hosted browser project detail,
child resources, collections, and new realtime capabilities are membership-scoped. This does not alter explicit platform-admin
exports or global early-access installation settings. Schedule options remain but the schedule is paused, new deliveries do
not use the legacy shared webhooks, and earlier public links, MCP grants, and per-project secrets do not carry over.
Provider-usage and original ownership history remain unchanged. No billing or credits are reassigned.
