# Billing extension point

The app does not contain payment code. Anything billing needs goes through one provider, which the
app loads at startup if it is installed:

- **Installed:** the npm package `mm-billing`, kept in the private repository
  Brotsky-LLC/mentionmoth-billing and placed at `packages/mm-billing` (an npm workspace).
- **Not installed** (self-hosted, or `MM_BILLING_PROVIDER=none`): the self-hosted default. Every plan
  has unlimited projects, there are no billing pages, routes, credits, or upgrade links.

Nothing in the app imports Stripe. Everything Stripe-specific (Checkout, webhooks, the portal, price
IDs, plan limits, credit grants, billing tables and their tests) lives in the private package.

## Server: `createBillingProvider(host)`

`mm-billing` exports `createBillingProvider(host)`. `lib/extensions/billing.js` calls it once per
process. It returns:

| Field | What the app does with it |
| --- | --- |
| `id` | Names the provider. Its migrations are tracked under this id. |
| `entitlements.projectLimit(plan)` | Project slots for each organization plan (`free`, `starter`, `team`, `agency`). `null` means unlimited. Enforced on create, duplicate, import, MCP create, admin assignment and transfers (`lib/projectPlan.js`). |
| `entitlements.monthlyCredits(plan)` | Optional. Monthly check credits for a plan. |
| `features()` | Named on/off switches sent to the browser in `/api/status` as `features`. |
| `routes` | Handlers mounted under `/api/billing/<path>`, keyed by path then HTTP method. |
| `adminRoutes` | Handlers mounted under `/api/admin/billing/<path>`. A `:name` segment matches one path segment. |
| `migrations` | SQL run after the app's own migrations, tracked in `extension_migrations`. |

Each handler is `(request, { params, currentAccess, organizationSession }) => Response`. Paths the
provider doesn't define answer 404.

The `host` object is everything the provider may use from the app: `db`, `freeQuota`, and
`admin` (`assertAdmin`, `AdminError`). Keep it small: it is the contract the private package is
written against.

`mm-billing/manifest` is a dependency-free file the app can read anywhere, including `proxy.ts`
and small browser components:

- `publicPaths`: the exact webhook paths that skip the sign-in gate. Only `/api/billing/...` paths
  are accepted, and each one must check its own request signature.
- `upgradeSection`: the organization page (`#/<section>`) that "Compare upgrade options" links to
  when an organization reaches a limit. Without it the link is hidden.

### Migrations that moved out of the app

App migrations 13, 17, 19 and 27–29 created billing tables. Their version numbers stay reserved in
`lib/schema.js`. The provider lists the same SQL with `adoptsCoreVersion`: a database that already
ran that app version records the provider migration without running it again, and a new database
runs it. Existing data is untouched.

## Browser: `mm-billing/client`

The default export is a `BillingClientExtension` (`src/extensions/types.ts`):

| Field | Where it shows up |
| --- | --- |
| `pages` | Links in the sidebar's Workspace menu and the page at `#/<section>`. A page can wait for a `feature` switch from `/api/status` and can stay open before an OpenRouter key exists (`allowWithoutKey`). Core sections can't be replaced. |
| `adminSections` | Blocks on `/admin`. |
| `settingsSections` | Blocks at the end of Settings. |
| `creditBalanceSection` | The page the sidebar credit balance links to, shown when the `creditBalance` feature is on. |

Client code imports the app's UI kit and hooks from `@mentionmoth/host` (`src/host.ts`), never by
relative path, so it works the same from `node_modules`.

## Wiring

- `package.json` `workspaces: ["packages/*"]` links `packages/mm-billing` as `node_modules/mm-billing`.
  The lockfiles list it; `bun install` and `npm ci` skip it when the folder is missing.
- `next.config.ts` points `mm-billing`, `mm-billing/client` and `mm-billing/manifest` at empty
  stand-ins when the package can't be resolved, so a build without it still compiles.
- `bun test` also runs `packages/*/tests/unit`; Playwright also runs `packages/*/tests/e2e`.
  `npm run test:e2e:self-hosted` starts a second app with `MM_BILLING_PROVIDER=none` and runs
  `tests/e2e/self-hosted.spec.ts` against it.

## Getting the private package

`packages/mm-billing/` is gitignored. `scripts/fetch-billing.mjs` fills it before dependencies are
installed (Vercel runs it through `installCommand` in `vercel.json`, which pins the bun version that wrote `bun.lock`; an older bun ignores the lockfile and skips linking the package):

- `MM_BILLING_GITHUB_TOKEN` set: shallow-fetches `MM_BILLING_REF` (default `main`) of
  Brotsky-LLC/mentionmoth-billing. If that fails, the install fails, so a billing deploy never
  silently goes out without billing.
- Not set: does nothing, and the app builds self-hosted.
- `packages/mm-billing` is already a git checkout (local development): left alone.

The token needs read access to that one repository: a fine-grained GitHub personal access token
(Resource owner Brotsky-LLC, only that repository, Repository permissions → Contents: Read-only).
Add it in Vercel as a Sensitive environment variable for Production and Preview.

When the package is missing, `lib/extensions/standIns.js` points its entry points at empty
stand-ins for Next.js (`next.config.ts`), `bun test` (`tests/unit/setup.mjs`) and the Playwright
fixture builds (`tests/e2e/fixtureBuild.ts`), so the public repository builds and tests on its own.

Locally, clone the private repository into `packages/mm-billing` and run `bun install`. Its tests
use the app's test helpers by relative path, so they run from there.
