# Brotsky, LLC legacy ownership bootstrap

This is an explicit, one-time data migration, not a startup action. Apply the
branch’s schema to an isolated test database first. The script checks the
recorded Clerk ID against the configured Clerk instance and requires the
verified `brandon@brotskydesigns.com` platform owner. It will not pick an
arbitrary first admin, similarly named user, or unverified email.

With a deliberate target `DATABASE_URL` and matching `CLERK_SECRET_KEY`
provided through a secure shell, preview counts:

```sh
node scripts/migrate-brotsky-org.cjs
```

Only after verifying the target, counts, and rollout prerequisites, apply:

```sh
node scripts/migrate-brotsky-org.cjs --apply
```

The transaction creates or reuses the organization, adds the verified owner,
assigns currently unowned project rows, and copies the legacy AI preferences,
model selection, and Slack/webhook and Linear settings into private org storage.
Project IDs, per-project settings, runs, reports, links, and histories are
unchanged. Already-owned projects and existing per-org setting values are not
overwritten. The platform model key, canonical URL, auth, billing, and other
global settings are left in place. No secret values are printed. A receipt
prevents later runs from sweeping new unowned projects into this organization.

The Organizations dashboard switches only the membership-scoped inventory.
Do not use it to onboard external tenants into the legacy tracker. Before
cutover, project endpoints, shares, exports, provider keys, workflows, and MCP
operations must enforce app-owned org scope. Settings readers and writers must
then move to the scoped records. Keep the legacy paths until verified.
