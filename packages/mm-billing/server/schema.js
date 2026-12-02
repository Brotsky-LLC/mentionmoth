// Billing tables. These shipped as app migrations 13, 17, 19 and 27-29; databases that already ran
// those versions adopt them here without running them again (lib/schema.js migrateExtensions).
// Add new billing migrations to the end of the list; never edit one that has shipped.
const TS = 'timestamptz DEFAULT now()';

module.exports = [
  // organization billing preference, separate from Clerk membership, BYOK quotas and payment activation.
  { adoptsCoreVersion: 13, sql: `CREATE TABLE IF NOT EXISTS org_billing_modes (
    org_id text PRIMARY KEY,
    mode text NOT NULL CHECK (mode IN ('disabled','sandbox','live')),
    updated_by text NOT NULL,
    updated_at ${TS}
  );` },
  // test-only Stripe subscriptions; never authority for paid usage.
  { adoptsCoreVersion: 17, sql: require('./stripeSandboxSchema') },
  // receipt-only live Stripe pilot, not used for checkout or entitlements.
  { adoptsCoreVersion: 19, sql: `CREATE TABLE stripe_live_webhook_receipts (
    event_id text PRIMARY KEY,
    event_type text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now()
  )` },
  // Agency sandbox records; the owned lane remains gated by immutable organization identity and a test key.
  { adoptsCoreVersion: 27, sql: `ALTER TABLE stripe_sandbox_attempts DROP CONSTRAINT stripe_sandbox_attempts_plan_check,
    ADD CONSTRAINT stripe_sandbox_attempts_plan_check CHECK (
      plan IN ('starter','team') OR (plan='agency' AND left(org_id,6)='owned_')
    );
    ALTER TABLE stripe_sandbox_accounts DROP CONSTRAINT stripe_sandbox_accounts_plan_check,
    ADD CONSTRAINT stripe_sandbox_accounts_plan_check CHECK (
      plan IN ('starter','team') OR (plan='agency' AND left(org_id,6)='owned_')
    );` },
  // server-owned live Checkout reservations; held until paid-credit admission is implemented.
  { adoptsCoreVersion: 28, sql: require('./stripeLiveOrgSchema') },
  // live subscriptions keep Stripe's status and plan so they can be renewed, changed, canceled and
  // started again. One current (non-terminal) subscription per organization; history is kept.
  { adoptsCoreVersion: 29, sql: `ALTER TABLE stripe_owned_live_subscriptions
      ADD COLUMN plan text CHECK (plan IN ('starter','team')),
      ADD COLUMN status text NOT NULL DEFAULT 'incomplete',
      ADD COLUMN cancel_at_period_end boolean NOT NULL DEFAULT false,
      ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
      DROP CONSTRAINT stripe_owned_live_subscriptions_pkey,
      DROP CONSTRAINT stripe_owned_live_subscriptions_stripe_customer_id_key,
      ADD PRIMARY KEY (stripe_subscription_id);
    CREATE UNIQUE INDEX stripe_owned_live_one_current_subscription ON stripe_owned_live_subscriptions(organization_id)
      WHERE status NOT IN ('canceled','incomplete_expired');
    CREATE INDEX idx_stripe_owned_live_subscriptions_org ON stripe_owned_live_subscriptions(organization_id, updated_at DESC);
    ALTER TABLE stripe_live_webhook_receipts ADD COLUMN processed_at timestamptz;` },
];
