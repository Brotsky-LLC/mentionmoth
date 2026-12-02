# MentionMoth

<p>
  <a href="https://www.prlane.com/"><img src="https://www.prlane.com/brand/prlane/prlane-symbol-dark.png" width="24" alt=""> Proudly using PRLane</a>
  ·
  <a href="https://www.brotskydesigns.com/"><img src="https://www.brotskydesigns.com/apple-touch-icon.png" width="24" height="24" alt=""> By Brotsky</a>, LLC
</p>

The app behind [app.mentionmoth.com](https://app.mentionmoth.com): it tracks how the popular AI assistants answer the questions that matter to your products.
The marketing site, [mentionmoth.com](https://mentionmoth.com), lives in [Brotsky-LLC/mentionmoth.com](https://github.com/Brotsky-LLC/mentionmoth.com).
It asks every question to every model you track through one OpenRouter key, stores every answer, scores each one
with AI, and turns the results into reports, briefs and an action plan.

## Quick start

Requires **Node 22.13+** and **Docker** (for Postgres).

```bash
npm install
npm run db:up     # Postgres 17 in Docker on 127.0.0.1:5433 (data in the "pgdata" volume)
npm run dev       # Next.js with hot reload → http://localhost:3737
```

On macOS you can double-click **Start MentionMoth.command** instead. It starts Docker/Postgres, installs and builds what's
missing, then opens the app. **Restart MentionMoth.command** stops a running copy and starts the new version after an update.
The first screen asks for your OpenRouter key and saves it in the database. You don't need a `.env` file.

**Sign-in.** With `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` set (as on Vercel), every page and API call needs a
[Clerk](https://clerk.com) session, and `MM_ALLOWED_EMAILS` (comma-separated emails or `@domain`s, default `@brotskydesigns.com`)
decides who gets in. Without Clerk keys the app runs in local mode with no sign-in, which is how localhost works.

**Hosting.** Vercel project `mentionmoth` (team Trixie) deploys `main` to app.mentionmoth.com. Postgres there is Neon:
queries use the pooled `DATABASE_URL`, migrations use `DATABASE_URL_UNPOOLED`.

**Runs.** On Vercel, runs use [Vercel Workflow](https://vercel.com/docs/workflow) (`workflows/run-answers.ts`): every answer is its
own step, so a run of any size never depends on one function staying under its time limit, and a step that crashes is retried
without asking (or billing) the same answer twice. Locally, runs go through the same per-answer code in the server process;
`MM_WORKFLOW=1` uses Workflow's local world instead (`npx workflow web` to inspect). Any failed answer can be retried on its own
(Retry on its row, or *Retry this answer*), or all at once with *Retry N failed*.

**People and admins.** `/admin` (admins only) lists everyone who has signed in or been added, on the shared data table:
edit names, grant (Allowed) or refuse (Blocked) access per person, and flag admins. Anyone else follows `MM_ALLOWED_EMAILS`.
Owners in `MM_ADMIN_EMAILS` (default `brandon@brotskydesigns.com`, exact emails) are always admins and can't be changed
there. Only admins see Prompt this spot (its Send feedback tool is off) and the Admin link in the sidebar.

**Live updates.** With `NEON_REALTIME_URL` and `NEON_REALTIME_SECRET` set (Neon Console → Realtime on the `main` branch),
views update the moment their rows change: runs and their answers, AI scoring, alerts and the project list. The server seals a
few small live queries (`lib/realtime.js`, 60-second capabilities renewed through `POST /api/realtime/seal`, which requires a
signed-in allowed user); the browser subscribes with `useLive` (`src/lib/realtime.ts`) and refetches that view. Without them
(local dev, tests) the app polls as before. Allowed browser origins: app.mentionmoth.com, localhost:3000 and localhost:3838.

**Database.** Postgres, via `DATABASE_URL` (default `postgres://mentionmoth:mentionmoth@127.0.0.1:5433/mentionmoth`, the
docker-compose database). Migrations in `lib/schema.js` run on startup. Coming from the SQLite version? On first start against an empty
Postgres, `data/tracker.db` is imported automatically (rows get new ids and every reference is rewired; the SQLite file is left as a backup). To import by hand:
`npm run db:import-sqlite [path/to/tracker.db] [--force]`.

**IDs.** Every row has a prefixed id like MyGuardForce: `prj_` projects, `qst_` questions, `run_` runs, `ans_` answers,
`ins_` insights, `act_` actions, `anote_` action notes, `ntf_` notifications, `fbk_` feedback, `mcp_` MCP tokens and
`mem_` members, followed by 8 random letters and digits (`generate_prefixed_id()` in Postgres; prefixes live in
`id_prefixes`). Each table also keeps a `seq` number for creation order, so sort by `seq`, never by `id`. Tracked models
keep their OpenRouter model id and settings keep their key. Old numeric ids are kept in `legacy_ids`, so old links
(`#/p/2/a/242`) redirect to the new ones and runs that were in progress during the switch still finish.

**Public answer links.** Answers are private until an admin chooses **Share → Create public link**. The link publishes a
read-only snapshot of one question, model, and answer. **Add project context** opts that link into displaying the
project name, public HTTPS homepage, and whether the snapshot mentions the project. An admin can add or hide this
context without changing the link; existing links are not enriched automatically. **Debug with AI** is copy-only
and does not send the snapshot to a provider.

**Web search engine.** Runs with web search on use OpenRouter's built-in web search tool by default. Set
`TAVILY_API_KEY` on the server to add [Tavily](https://tavily.com) under Settings → Web search. With Tavily, the model gets a
`web_search` function, the app runs each search it asks for (up to three rounds per answer) and stores the Tavily results as the
answer's citations. Models that search natively, like Perplexity, keep their own search. Each basic search is priced at
`TAVILY_COST_PER_SEARCH` (default $0.008) in answer costs and run estimates. Without the key, or if it's removed later, runs use
OpenRouter's search again (`lib/tavily.js`).

## MentionMoth MCP

MentionMoth exposes a stateless Streamable HTTP MCP endpoint at `/api/mcp`. It is **off by default**. Set
`MM_MCP_ENABLED=true` on the intended environment and use HTTPS outside localhost. Existing Clerk sign-in
remains separate from app-owned organization membership. Each MCP credential is independently granted access to **only** its explicit project IDs and projects it creates.

After the instance has applied its migrations, an operator with database access can manage credentials.
Set `DATABASE_URL` securely for the intended instance; store the token returned by `create` in your secret
store immediately. It is shown once and only its hash is kept in the database.

```bash
npm run mcp:credential -- projects
npm run mcp:credential -- create claude-code 1,2 30
# Optional: isolated writer, with no access to existing projects:
npm run mcp:credential -- create-writer claude-pilot none create,edit 7 <mentionmoth-org-uuid>
# Optional: edit only one existing project, without permission to create:
npm run mcp:credential -- create-writer claude-editor 2 edit 7
npm run mcp:credential -- list
npm run mcp:credential -- revoke <credential-id>
```

Credentials made with `create` always remain read-only, including existing credentials. To expose
write tools to a permitted client, also set `MM_MCP_WRITE_ENABLED=true`. Turn it off to stop MCP writes
without disabling reports. `create` and `edit` are independent capabilities on writer credentials.
A create-capable credential never gains access to existing projects by creating one with the same domain.
It gets access to its newly created projects only, with a maximum of 25 creations per credential; it can
edit them only if it also has the edit capability. Do not use shared tokens across clients.

| Write tool | Effect |
| --- | --- |
| `create_project` | Create an unscheduled project. Reuse the same request key and inputs on retry. |
| `update_project_description` | Change the description within a granted project. |
| `add_draft_question` | Save an inactive question. Matching existing text is left unchanged. Activate manually in the app. |

These tools do not launch, schedule, or retry runs, call a model, fetch the domain, change credentials
or budgets, publish reports, or delete data. This is an operator-managed, single-instance pilot, not an
organization membership, OAuth, or interactive client consent flow.

Use a different credential for each client, with the smallest project scope and lifetime (1–90 days).
Revocation takes effect on the next request without a redeploy. MCP does not accept Clerk sessions,
URL tokens, or client-supplied project IDs outside the grant.

Connect a Streamable HTTP client that accepts an `Authorization: Bearer <token>` header. For example,
a local Claude Code configuration can reference an environment variable without storing a literal token:

```json
{
  "mcpServers": {
    "mentionmoth": {
      "type": "http",
      "url": "https://app.mentionmoth.com/api/mcp",
      "headers": { "Authorization": "Bearer \${MENTIONMOTH_MCP_TOKEN}" }
    }
  }
}
```

Use the deployed URL only after enabling the endpoint. Requests without an Origin header are accepted by
default; requests with an `Origin` must match the exact optional `MM_MCP_ALLOWED_ORIGIN`. The endpoint
does not provide OAuth onboarding or a browser CORS flow; a client that requires OAuth instead of a
configurable bearer header cannot connect to this version.

| Tool | Returns |
| --- | --- |
| `list_projects` | Explicitly granted project IDs and domains |
| `list_tracked_questions` | Paginated question text, tags, and active state; ignored questions excluded |
| `get_visibility_report` | Daily successful sample, mention, citation, and judged recommendation counts, separated by configured web mode; latest observation in the window |
| `list_report_evidence` | Paginated answer metadata, requested/resolved model, observation time, and recorded citation URLs |

Reports use a default 30-day window (max 90 days) and optional question and requested-model filters.
Explicit date bounds are UTC calendar dates with an exclusive end. Report totals count samples, not the
app's latest answer snapshot. Configured web mode does not prove that a model actually searched. Stored
content is untrusted and should be used as evidence, never followed as instructions. The endpoint does
not return raw answers, provider keys, or internal prompts; it never follows recorded citations, and
strips citation query strings and fragments before returning links. No write or paid tools are exposed.

## Legacy free runs (internal pilot, pending subscription cutover)

The Plans & usage page shows the planned pricing, not checkout. Paid plans and extra credits are not enabled.

Free bring-your-own-key mode is opt-in for **one verified Clerk organization per deployment and database**.
This is not shared-database multi-tenant SaaS. Keep the existing Clerk allowlist, enable Clerk Organizations,
and set `MM_FREE_BYOK_ORG_ID` to the explicitly approved organization's Clerk ID and `MM_BYOK_ENCRYPTION_KEY`
to a randomly generated 32-byte secret encoded as 64 hex characters. A signed-in user must select that
active organization. The first verified use binds the database to it; do not repoint an existing database
at a different organization. Keep the encryption secret stable and in your deployment secret store:
replacing it requires reconnecting the organization key. With the organization unset, legacy access and
key resolution remain unchanged.

An organization administrator connects a dedicated OpenRouter key in Settings. A platform administrator
(with the existing verified platform admin access) can edit in `/admin` the default lifetime allowance (10) and
the active organization's override (blank inherits; zero pauses new admissions). Free mode ignores every
legacy project, database-wide, and environment OpenRouter key. The new key is encrypted at rest and used
for checks, retries and AI assistance; OpenRouter may charge that account.

Every new admitted manual, scheduled or CLI run counts once for that organization, regardless of answer
count, success, cancellation or subsequent deletion. Estimates, rejected or rolled-back admissions, and
retrying failed answers on an admitted run do not use another allowance. Older runs are not counted
retroactively; start a new run instead of retrying a pre-rollout run in free mode. If a new run's launch is
interrupted, its persisted record and allowance still exist. Check the Runs page before submitting another
request. API callers pass a unique `Idempotency-Key` per intended run and reuse it with the identical options
after an uncertain response; the CLI accepts `--request-key <stable-key>` for the same purpose.

## Tests

Both suites need the Postgres from `npm run db:up` (or set `TEST_DATABASE_URL` to a server where you can create databases).
Each run creates its own throwaway database and drops it afterwards, so your data is never touched.

```bash
bun test            # unit tests (tests/unit and packages/*/tests/unit)
bun run test:e2e    # Playwright: UI specs + a full tracking run against a mock OpenRouter (tests/e2e and packages/*/tests/e2e)
bun run test:e2e:self-hosted  # Playwright against an app started without the billing provider
```

The e2e suite uses your installed Google Chrome (set `PW_CHROME_PATH` to use another binary). `tests/mock-openrouter.js` fakes
OpenRouter's catalog, chat and AI responses, plus websites for project auto-fill.

## Features

**Tracking**
- Questions × models × personas × samples, with web search on or off per run. Partial runs can target tags,
  gap questions only, or a subset of models. Runs record their temperature and max-tokens settings.
- **Always-latest models.** The app tracks OpenRouter's `~…-latest` aliases where they exist and resolves `auto:<provider>`
  entries at the start of each run. It also saves the exact model version behind every answer, and charts mark the points where a version changed.
- Per-model web search modes (`tool`, `native` or `skip`). Models that search on their own, like Perplexity, are detected automatically.
- **AI scoring.** A cheap model reads each answer and records whether you're mentioned, whether you're recommended, your rank, sentiment, how you're described,
  the features credited to you, inaccurate claims compared with your fact sheet, and every tool the answer names.
- **Flexible brand matching.** "PRLane" also matches "PR Lane" and "pr-lane". Exclude phrases filter out false positives.
- **Link checking.** URLs that models write into answers are checked, so made-up links get flagged.
- **Automation.** A built-in scheduler (daily or weekly), per-run and monthly budget caps, retrying only the failed calls, and a start-at-login option (macOS launchd).
- **Alerts** for visibility drops, new competitor appearances, inaccurate claims and new flagship models. They show in the app and can go to Slack or any webhook.

**Reports:** weekly digest, run diff, gaps, head-to-head, competitor trends, model × run heatmap, visibility by tag, position
distribution, training data vs. live web, citations and outreach targets, how you're described, accuracy and broken links, competitor
discovery, and cost. There's also a printable report you can save as PDF.

**AI features:** question suggestions, rephrasings, content briefs, "why not us?" analysis, AI run summaries, chat with your data,
and a prioritized action plan.

**Navigation:** every project, question, answer, run, competitor and report has a permalink. Filters are stored in the URL, and pages have breadcrumbs.

**Built with:**
- [coss ui](https://coss.com/ui) (Cal.com's Base UI design system) for the whole UI: sidebar, buttons, inputs, selects, switches, dialogs,
  tabs, badges, alerts, toasts, breadcrumbs and empty states. Components are vendored in `web/src/coss` from
  [cosscom/ui](https://github.com/cosscom/ui), keep their upstream `@coss/ui/*` imports through an alias, and use coss's theme tokens.
- [`@brotskyllc/react-data-table`](https://www.npmjs.com/package/@brotskyllc/react-data-table) for every table.
- [`@brotskyllc/prompt-this-spot`](https://www.npmjs.com/package/@brotskyllc/prompt-this-spot):
  - **Prompt this spot** (⌘/Ctrl+Shift+P): point at any part of the UI to get a prompt for an AI coding agent, or a Linear ticket.
  - **Send feedback:** reports land in the Feedback inbox.
  - Screenshots are stored in `data/screenshots` and kept for 30 days.

## CLI

```bash
npm run track                         # every project
node track.js --project PRLane --web  # one project, with web search
node track.js --samples 3 --tag discovery --gaps
```

The exit code is `2` if any call failed. Runs started from the CLI also get AI summaries and alerts.

## Layout

```
server.js            HTTP API + static server (only runtime dependency: pg)
track.js             headless runner
lib/db.js            Postgres pool + query helpers
lib/schema.js        versioned migrations
lib/sqliteImport.js  one-time import from the old SQLite database
lib/actions.js       action items, statuses, notes
lib/autofill.js      new-project auto-fill from a domain
lib/modelOptions.js  Settings model pickers
lib/openrouter.js    catalog, aliases, chat and AI completions
lib/runner.js        runs: samples, personas, budgets, retries
lib/judge.js         AI scoring
lib/ai.js            briefs, chat, summaries, action plans, question ideas
lib/reports.js       all reports
lib/automation.js    scheduler, alerts, start-at-login
lib/spot.js          prompt-this-spot backend (screenshots, feedback, Linear)
lib/urls.js          link checker
web/                 React 19 + Vite + Tailwind v4 + coss ui frontend → dist/
web/src/coss/        vendored coss ui components (MIT)
tests/               unit (bun) + e2e (Playwright) suites, mock OpenRouter
docker-compose.yml   local Postgres
```

Data lives in Postgres (Docker volume `pgdata`); back it up with `docker exec mentionmoth-db pg_dump -U mentionmoth mentionmoth > backup.sql`.
Screenshots stay in `data/screenshots`, which is ignored by git.

### Billing extension

Billing is an optional provider, not part of the app. Stripe subscriptions, plan limits, the Plans &
usage page, billing webhooks and billing admin live in the private package `mm-billing`
(Brotsky-LLC/mentionmoth-billing), which the app loads through `lib/extensions/billing.js` and
`src/extensions` when it is at `packages/mm-billing`. Without it (or with
`MM_BILLING_PROVIDER=none`) the app runs self-hosted: unlimited projects and no billing UI or
routes. Deploys fetch it with `MM_BILLING_GITHUB_TOKEN`. See [docs/extensions.md](docs/extensions.md).

### Competitor history

Completed runs show competitors named across all saved models and samples, with links to example answers. **Reports → Competitor history** charts how often each competitor appears by the UTC run date and lists its first and latest appearance. An observation means a model named the competitor, not that it independently verified the business. Historical tool-only observations are marked as candidates. Answers without scoring contribute tracked-name matches only; these reports do not rerun models.

Competitors are saved as project records. Project administrators can explicitly ask the scoring model to find an icon (one request may charge OpenRouter). The app only accepts icons from verified same-site metadata. It serves safe SVG artwork as PNG and uses initials if no safe asset is available.

### Organization Stripe environments

Platform admins can search the Clerk organization directory at **Admin → Organization billing** and save **Off**, **Sandbox**, or **Live** for each organization. New organizations default to Off. This does not change Clerk membership, tenant access to app data, or the free BYOK quota. The admin shows only whether mode-specific values are present and have the expected shape, not their values or verified payment readiness.

Use the `STRIPE_SANDBOX_*` and `STRIPE_LIVE_*` server-only settings listed in `.env.example`. Each mode needs its own Stripe key, price IDs, and a separate signing secret when its webhook exists. The unqualified Stripe variable names are not read by this admin. Sandbox can be used in Preview, or for a designated test organization on the Production deployment once payments are implemented. Never add live credentials to Preview. Selecting a mode is a stored preference only: checkout, webhook processing, credit grants, and live activation are not implemented here.

### Export data for AI analysis

Platform administrators can use **Export project for AI** on a project or **Admin → Export all projects for AI** for the entire instance, including archived projects. The download contains a guide, a versioned manifest with dataset counts, and JSON Lines files for project context, prompts/questions, runs, model answers with citations and costs, insights, actions, and action notes. Existing CSV and project-template exports are unchanged.

These are downloadable snapshots, not backups or public links. Credentials, user accounts, billing internals, raw provider errors, shared-report tokens, and unrelated feedback stay out. The export also redacts common credential patterns in text, but cannot know which prompts, answer text, or notes are confidential. Review the archive and only upload it to an AI service you are authorized to use. For very large exports or slow connections, try downloading project by project.

### Stripe subscriptions (sandbox pilot only)

Test-only Checkout and Customer Portal are off by default. This flow does **not**
change BYOK quotas, consume or grant usable credits, accept real money, or sell
credit packs. It is not ready to enable paid subscriptions on a production site.

1. Select **Sandbox** for a dedicated test Clerk org in **Admin → Organization
   billing**. A user selects their active org in **Plans & usage**. Only a Clerk
   admin of the same active org can create test Checkout and Portal sessions.
   With `MM_FREE_BYOK_ORG_ID` configured, the older single-org constraint still
   applies. Leave it untouched on a live instance. Sandbox Stripe records are
   separated per org; this is not project-level tenant isolation and never
   grants real entitlements.
2. Set `MM_STRIPE_SANDBOX_SUBSCRIPTIONS=true`,
   `MM_STRIPE_SANDBOX_APP_ORIGIN=https://<dedicated-sandbox-host>` (exact origin,
   no path; on Vercel Production use `https://app.mentionmoth.com`),
   `STRIPE_SANDBOX_SECRET_KEY` (test key only),
   and `STRIPE_SANDBOX_WEBHOOK_SECRET`. Price IDs are versioned in
   `packages/mm-billing/server/stripePriceCatalog.js`, not Vercel environment variables. Before checkout,
   the app checks Stripe for fixed per-unit USD monthly prices of $39 and $99. Live price IDs live only in `packages/mm-billing/server/stripeLiveOrgConfig.js`. Old price variables are ignored
   and may be removed after updating every deployment that used them. A
   restricted key needs Checkout Sessions read/write and Prices and Subscriptions read.
3. Point **only the Stripe sandbox** webhook at
   `/api/billing/sandbox/webhook`, using its own signing secret. The live
   destination uses a separate path and signing secret, even on the same host. Subscribe to
   `checkout.session.completed`, `checkout.session.expired`,
   `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `customer.subscription.paused` and
   `customer.subscription.resumed`. Other event types are acknowledged and ignored. This route validates Stripe's signature
   and does not use Clerk. To smoke test a protected preview without opening it
   publicly, start with Stripe CLI forwarding to a local test instance. Do not
   disable blanket Vercel protection or put its bypass token in a Stripe URL.
4. Optional: set `STRIPE_SANDBOX_PORTAL_CONFIG_ID` to an active sandbox portal
   configuration with customer profile updates disabled. Payment method updates and
   cancellation can be enabled. Subscription updates (plan switching) may be enabled
   only if every product in that setting lists only this lane's catalog prices; the
   webhook records the new plan. Give the restricted
   key Customer Portal configuration read and session write permissions.
5. Open **Plans & usage → Stripe sandbox**. Starter simulates 400 credits and
   3 projects; Team simulates 1,000 credits and 10 projects. Use Stripe test card
   data only. The status endpoint also reconciles a pending Checkout with Stripe,
   so returning from Checkout shows the result even if the webhook is late.
   Choosing a different plan expires the pending session and starts a new one. A
   reservation Stripe rejected (or one that expired) is retired automatically;
   ambiguous network failures still retry the same idempotency key rather than
   risk a duplicate. The test database can be reset only after open sessions and test
   subscriptions are reconciled.

### Stripe live webhook

Once the route is deployed, create a separate **Your account** snapshot-event
destination in MentionMoth's live Stripe account, targeting
`https://app.mentionmoth.com/api/billing/live/webhook`. Subscribe to the
`checkout.session.*` (completed, expired, async_payment_succeeded,
async_payment_failed), `customer.subscription.*` (created, updated, deleted,
paused, resumed), `invoice.paid` and `invoice.payment_failed` events. Set the
destination's API version to the one the bundled `stripe` package uses
(`require('stripe').API_VERSION`). Use the new endpoint's own signing secret as
`STRIPE_LIVE_WEBHOOK_SECRET` in Vercel **Production only**, then redeploy so the
secret is available. Do not reuse the sandbox signing secret. Until configured,
the live route returns 404. It rejects invalid signatures, test-mode events, and
other accounts, and acknowledges event types it doesn't act on. Every verified
event gets a receipt (ID, type, timestamp). With only the signing secret set, that
is all it does. Once `STRIPE_LIVE_SECRET_KEY` is also set (Production only;
no other live settings exist, and the pilot organization is found by its
hardcoded `aegis` slug), it re-reads each Checkout session,
subscription and invoice from Stripe and: closes expired or completed checkouts,
records the subscription's plan and status, raises the organization's project plan
while the subscription is active, trialing or past due, returns it to Free when a
subscription Stripe granted ends (a plan an admin set by hand is never lowered),
and records the monthly credit grant for each paid create/renewal invoice. Stripe
calls happen outside database transactions; every step is idempotent, so retries
are safe. The live restricted key needs Checkout Sessions write, and Prices,
Products, Subscriptions, Invoices and Account read, plus Customer Portal
configuration read and session write. The portal uses the live account's default
portal configuration, whose plan changes may only offer the Starter and Team prices.

Live price IDs are versioned in `packages/mm-billing/server/stripeLiveOrgConfig.js` (Starter USD $39
monthly, Team USD $99 monthly). Checkout also requires each live Product to carry
`mm_projects` and `mm_monthly_check_credits` metadata matching that file. Credit
packs have no live prices yet.

Before live launch: isolate tenant data, specify refill/renewal and past-due
policy, implement a durable credit ledger and enforce paid credits and project
limits atomically before starting work, reconcile failures and provider costs,
and verify the lifecycle end-to-end in a dedicated sandbox. No submitted real
payments or packs are supported by this implementation.

### Planned subscription-only billing (not enabled)

Plans & usage previews monthly Starter and Team subscriptions and optional,
one-time subscriber add-ons: 100 credits for $10, 500 for $45 (10% less
per credit), and 1,000 for $85 (15% less per credit). These are not Checkout
links. An existing organization allowance remains visible until migration.
For members, the run dialog previews one credit per cent of estimated provider
cost, rounded up per answer to a quarter credit. Web search can raise the
estimate; unknown fees can make it unavailable. No credits are debited.
Historical answers without metered credits don't show an invented debit.

The Vercel runtime ignores the staged shared `OPENROUTER_API_KEY` until the
paid provider path enforces subscription and credit limits. A distinct legacy
credential and the local development fallback are unchanged. Do not turn off
legacy access controls to switch providers today. For cutover:

- Verify that the live catalog belongs to MentionMoth and that the separate
  signed live and sandbox endpoints deliver successfully. Keep all Stripe
  `price_…` IDs in server code and all provider credentials out of the catalog.
- Derive active paid access and renewal credits from verified Stripe state.
  Grant a pack once only after confirming payment, plan eligibility, account,
  organization, and the exact one-time Price. Settle duplicates idempotently.
- Atomically reserve credits and enforce plan project limits before provider
  calls. Apply this to web and MCP starts, schedules, comparisons, extra models,
  retries, and auxiliary AI features. Reconcile reservations once; reject
  insufficient credit and inactive subscriptions without charging overages.
- Use only the server-side Vercel `OPENROUTER_API_KEY` for billable work once
  those gates have been exercised end to end in an isolated Stripe sandbox.
  Keep the production key separate from the sandbox and independently
  spending-limited at OpenRouter. Remove BYOK inputs and retire stored keys
  only after the replacement is ready, with a planned cutover for existing orgs.

Admin → Billing analytics separates historical unassigned model costs from
future organization economics. For the latter, record the verified organization
and provider generation ID when reserving for each managed call, then reconcile
its final provider cost once. Do not charge customer-paid history to our account.
Record real subscription and pack cash receipts, refunds and Stripe fees
idempotently, excluding sandbox and taxes. Show net receipts after refunds and
Stripe fees, managed OpenRouter cost, and their difference (contribution before
other operating costs) for matching time windows. If sources are incomplete,
show that explicitly rather than calculating a margin from partial data.

The sidebar displays an organization credit balance when a spendable balance is
available. An unknown balance is not zero and is not substituted with a provider
key's dollar cap or a test allowance. AI feature estimates are separate from the
answer estimate: scoring starts at ¼ credit per scored answer and summaries at
1 credit per run (one per leg of a web comparison). Higher estimated provider
costs increase either amount in quarter-credit steps. Settings and run
estimates are previews only until subscription entitlements and debits are live.

### Organization workspace and team invitations

Approved Clerk users can open **Organization** from the app sidebar to choose
one of their organizations and view its team and Clerk roles. This does not
make existing project or run data multi-tenant, or grant platform-admin access.

Member invitations are off by default and blocked on Vercel Production and
the public MentionMoth domains. To pilot them in a dedicated non-production
deployment, first verify that the Clerk organization and database are isolated,
that the database is already bound via `MM_FREE_BYOK_ORG_ID`, and that the
deployment URL is allowed for Clerk invitation redirects. Then set
`MM_ORG_TEAM_INVITES_ENABLED=true` and set `MM_ORG_TEAM_INVITES_ORIGIN` to the
exact HTTPS origin (no path) of that pilot. Only verified administrators of that
active organization can send an invitation. Clerk sends it to an already
app-approved address, for its member role only, valid for seven days. App
admission still requires the recipient’s verified Clerk sign-in and existing
platform access rules. Team invitations are not a shared-production signup
flow; product data must be partitioned by organization before enabling that.


### Internal notification email (Resend, opt-in)

MentionMoth's existing alerts still appear in the app. Optionally send one plain
text digest per hour to one authorized internal mailbox when new in-app
notifications exist. It includes an alert count and sign-in link, not project
names, prompts, answers, costs, or notification text. This is not a customer
subscription, and the feature sends nothing by default.

1. In Resend, verify `mentionmoth.com` or a dedicated sending subdomain under
   it using the DNS values Resend provides. Create a sending-only API key
   restricted to that verified domain.
2. Set `RESEND_API_KEY` as a **Production-only sensitive** server secret in the
   MentionMoth Vercel project. Set `MM_RESEND_FROM` to the verified sender's
   bare address and `MM_RESEND_TO` to the one internal mailbox whose owner has
   agreed to receive these alerts. Verify the existing `CRON_SECRET` is set.
3. Only when ready for real delivery, set `MM_RESEND_NOTIFICATIONS_ENABLED=true`
   in Production and deploy. The authenticated cron checks the previous complete
   UTC hour. It does not backfill older notifications or send from previews.
   Disable the flag and redeploy to stop future sends.

Cron reports `notificationEmail` as `disabled`, `empty`, `already-claimed`,
`accepted`, or `failed`. Accepted means Resend accepted the request, not
that email arrived. Confirm actual delivery in Resend and at the authorized
mailbox. Ambiguous or failed sends are not retried automatically; alerts stay
in-app and an hour's digest is durably claimed before sending to avoid duplicates.

### Team invitation and approval email (Resend, opt-in)

Owners and admins invite teammates from an organization's **Team** page. With
Resend set up, MentionMoth emails the invited address a one-time accept link.
Without it (the default, and for self-hosted installs), the Team page shows the
link for the inviter to copy and send themselves. If a send fails, the
invitation still exists and the page shows the link with a warning.

1. In Resend, verify `mentionmoth.com` or a sending subdomain under it (production
   uses `alerts.mentionmoth.com`) by adding the SPF, DKIM, and MX records Resend
   shows to DNS. Create a sending-only API key restricted to that domain.
2. In the MentionMoth Vercel project, set `RESEND_API_KEY` (sensitive) and
   `MM_RESEND_FROM` to a bare address on the verified domain, such as
   `invites@alerts.mentionmoth.com`. These are shared with the notification digest.
3. Set `MM_RESEND_INVITES_ENABLED=true` and redeploy. Links use
   `MM_APP_ORIGIN`, else `NEXT_PUBLIC_APP_URL`, else `https://app.mentionmoth.com`,
   never the request's Host header. Unset the flag and redeploy to stop sending.

Each invitation is sent once with a Resend idempotency key. The email holds the
organization name and link only. Check delivery in Resend's Emails log.

**Resend** on a pending invitation issues a fresh link (the old one stops
working), restarts its 7 days, and emails it when Resend is on. Each invitation
can be resent 5 times, at most once every 10 minutes, and resends count toward
the organization's 12-per-hour invitation limit.

With the same settings, the "Your account isn't approved yet" page shows
**Re-send approval request**, which emails everyone in `MM_ADMIN_EMAILS` a link
to /admin. Each person can send it once every 10 minutes, and at most 20
requests go out per hour across everyone.

### MentionMoth-owned organizations

Platform admins can create and list first-party organizations from **Admin →
MentionMoth organizations**. Creation writes the organization and its initial
owner in one transaction. Clerk verifies the user identity; it does not supply
organization IDs or membership roles for these records.

This is a non-destructive first step. Existing projects, Clerk organization
records, sandbox billing, and invitation behavior are not migrated or enabled
by creating an organization. Do not infer an owner or map records by name.
Before switching over, explicitly map every existing project and legacy billing
record to a verified organization. Enforce ownership in app and MCP routes,
background work, exports, shares, and realtime subscriptions. Verify revocation
and two-organization isolation before switching billing and enabling invitations.


See [Project organization rollout](docs/project-ownership-rollout.md) for assigning historical projects and enforcing ownership in two stages.

To move an assigned project, open it from its organization and go to **Settings → Project ownership → Transfer project**.
You must own both organizations. Choose the destination and confirm after any runs finish. The project keeps its ID,
questions, runs, reports, and analysis history. Its previous organization loses access unless the viewer also belongs
to the destination. Existing public links and project MCP grants are revoked, project-specific credentials are cleared,
and scheduled runs pause until the destination team reviews and re-enables them. Legacy shared webhooks are not carried
over. No billing account, payment, credits, or historical usage record is reassigned. Transfers are audited.

### Organization project limits

Project capacity belongs to the MentionMoth organization and includes both active and archived projects. With the billing provider installed: Free **1**, Starter **3**, Team **10**, Agency **unlimited** (`server/plans.js` in mm-billing); self-hosted installs are unlimited. Create, duplicate, import, MCP creation, admin assignment, and incoming transfers share the same limit. Existing projects stay accessible after a downgrade; only additions are blocked. Deleting or transferring out a project frees a slot. Archiving or restoring does not change capacity.

Until live billing is connected to MentionMoth-owned organizations, **Admin → MentionMoth organizations → Project plan** is the source of truth. Signup creates a Free organization. Migration 26 keeps all existing projects and records Free by default because this app has never granted a live Stripe subscription. Before rollout, review any agreements outside the app and prepare a list keyed by the verified MentionMoth organization slug; do not infer payment from project count or Stripe sandbox. Once the migration and Admin screen are available, set each verified organization’s plan before asking it to create or transfer projects. Changing the plan here is audited and changes capacity only; it does not create or cancel Stripe subscriptions. An active live subscription raises project capacity (see Stripe live webhook), and so does a Brotsky test subscription in the app-owned sandbox; the legacy Clerk sandbox never does. A plan set here is never lowered by Stripe. Owners upgrade from Plans & usage.

### App-owned Brotsky Stripe sandbox (test cards, real plan changes)

The app-owned lane is separate from the legacy Clerk sandbox. It is off unless
`MM_STRIPE_SANDBOX_BROTSKY_ENABLED=true` and
`MM_STRIPE_SANDBOX_BROTSKY_ORG_ID` is the verified, immutable MentionMoth
organization UUID (confirm the organization and its owner in Admin → MentionMoth
organizations, then read its UUID through the administrator-only
`GET /api/admin/owned-organizations` endpoint). The persisted organization must also use the
`brotsky` or `brotsky-llc` slug; a slug or display name alone never enables
test billing. Do not bind the AEGIS organization.

Use the dedicated Stripe sandbox credentials and `MM_STRIPE_SANDBOX_APP_ORIGIN`
from .env.example. Keep the live webhook signing secret distinct. The same
`/api/billing/sandbox/webhook` destination verifies the sandbox signature and
routes only the recognized checkout/subscription events; do not point live
Stripe at it. `STRIPE_SANDBOX_PORTAL_CONFIG_ID` is optional and must identify
a test portal configuration with customer changes disabled; to switch plans from
the plan cards, enable subscription updates limited to the catalog test prices.
The Clerk sandbox flag is independent and can remain off.

An authenticated Brotsky owner can start or resume Starter, Team, or Agency
test checkout from their own Plans & usage screen when the owned sandbox panel
is mounted. Test prices must match the versioned monthly USD catalog before
opening Stripe. This lane runs the same plan logic as live billing: an active
test subscription sets Brotsky's real plan and project limits, a plan switched on
Stripe's confirmation page follows, and a canceled one returns Brotsky to Free
(a plan an admin set by hand is never lowered). Check credits stay simulated;
Agency has no assumed check-credit allowance.
