// One durable Checkout reservation per org and history of locally initiated attempts.
module.exports = `
CREATE TABLE stripe_sandbox_attempts (
  id uuid PRIMARY KEY,
  org_id text NOT NULL REFERENCES org_billing_modes(org_id),
  plan text NOT NULL CHECK(plan IN ('starter', 'team')),
  price_id text NOT NULL,
  return_url text NOT NULL,
  expires_at bigint NOT NULL,
  checkout_id text UNIQUE,
  state text NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','open','complete','expired')),
  UNIQUE(org_id, id)
);
CREATE TABLE stripe_sandbox_accounts (
  org_id text PRIMARY KEY REFERENCES org_billing_modes(org_id),
  attempt_id uuid,
  customer_id text UNIQUE,
  subscription_id text UNIQUE,
  plan text CHECK(plan IN ('starter', 'team')),
  subscription_status text,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  FOREIGN KEY (org_id, attempt_id) REFERENCES stripe_sandbox_attempts(org_id, id)
);
CREATE TABLE stripe_sandbox_events (
  id text PRIMARY KEY,
  processed_at timestamptz NOT NULL DEFAULT now()
);
`;
