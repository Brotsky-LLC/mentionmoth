// Only the live lane uses these tables. Stripe sandbox has separate identity,
// attempts, subscription status and receipts and cannot update these rows.
module.exports = `
CREATE TABLE stripe_owned_live_checkout_attempts (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES owned_organizations(id),
  plan text NOT NULL CHECK (plan IN ('starter','team')),
  price_id text NOT NULL,
  expires_at bigint NOT NULL,
  checkout_id text UNIQUE,
  state text NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved','open','complete','expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id)
);
CREATE UNIQUE INDEX stripe_owned_live_one_pending_checkout ON stripe_owned_live_checkout_attempts(organization_id)
  WHERE state IN ('reserved','open');
CREATE TABLE stripe_owned_live_subscriptions (
  organization_id uuid PRIMARY KEY REFERENCES owned_organizations(id),
  attempt_id uuid NOT NULL,
  stripe_subscription_id text NOT NULL UNIQUE,
  stripe_customer_id text NOT NULL UNIQUE,
  FOREIGN KEY (organization_id,attempt_id) REFERENCES stripe_owned_live_checkout_attempts(organization_id,id)
);`;
