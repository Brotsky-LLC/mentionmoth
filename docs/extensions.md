# Billing extension point

The app does not contain payment code. Anything billing needs goes through one provider, which the
app loads at startup if it is installed:

- **Installed:** the npm package `mm-billing` (today the workspace folder `packages/mm-billing`).
- **Not installed** (self-hosted, or `MM_BILLING_PROVIDER=none`): the self-hosted default. Every plan
  has unlimited projects, there are no billing pages, routes, credits, or upgrade links.

Nothing in the app imports Stripe. Everything Stripe-specific (Checkout, webhooks, the portal, price
IDs, plan limits, credit grants, billing tables and their tests) lives in `packages/mm-billing`.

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
- `next.config.ts` points `mm-billing`, `mm-billing/client` and `mm-billing/manifest` at empty
  stand-ins when the package can't be resolved, so a build without it still compiles.
- `bun test` also runs `packages/*/tests/unit`; Playwright also runs `packages/*/tests/e2e`.
  `npm run test:e2e:self-hosted` starts a second app with `MM_BILLING_PROVIDER=none` and runs
  `tests/e2e/self-hosted.spec.ts` against it.

## Moving mm-billing to its own repository

Move `packages/mm-billing` as it is. Its code reaches the app only through `host`,
`@mentionmoth/host` and the route context, so nothing inside it changes. Its tests expect to run
from `packages/mm-billing` inside an app checkout (for the shared test database helpers), so the
private deployment can check it out there, for example as a git submodule, and the workspace
picks it up. The public repository then runs as the self-hosted default.
