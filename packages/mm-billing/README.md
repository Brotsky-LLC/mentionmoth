# mm-billing

MentionMoth's Stripe subscriptions, as the app's billing provider. The app loads this package
through its billing extension point; see `docs/extensions.md` in the app for the contract.

- `index.js`: `createBillingProvider(host)`: plan limits, feature switches, routes, migrations.
- `manifest.js`: webhook paths that skip sign-in (read by the app's `proxy.ts`).
- `client/`: Plans & usage, live and sandbox checkout, and the admin organization billing section.
- `server/`: Stripe Checkout, webhooks, the customer portal, price catalogs and billing tables.
- `tests/`: unit tests (`bun test` from the app root) and Playwright specs.

Develop and test it checked out at `packages/mm-billing` inside the app.
