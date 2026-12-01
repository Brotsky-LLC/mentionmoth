# AEGIS live subscription pilot (not enabled)

This code verifies the dedicated MentionMoth **live** account and app-owned AEGIS membership. Only the exact AEGIS UUID with slug `aegis`, a saved `live` billing mode, and an owner can start a checkout. This does not enable Brotsky, which uses a separate sandbox.

**Do not set live checkout flags or mark subscriptions as available yet.** The paid-provider admission interlock is intentionally hard false. The existing live webhook remains a receipt-only endpoint and cannot grant credits or override project capacity. No Stripe session, payment, existing customer or subscription is created by deploying this change.

## Before enabling live checkout

1. The live Stripe product descriptions are aligned: Starter $39/month, 3 projects, 400 check credits; Team $99/month, 10 projects, 1,000 check credits. Versioned prices are already in the code and must stay live, USD, monthly, and untransformed. Before activation, add matching product entitlement metadata (`mm_projects`, `mm_monthly_check_credits`), not the amounts. Agency is held until its included credits are approved; add-ons are out of scope.
2. Reconcile Checkout, subscriptions, and paid renewal invoices against the canonical Stripe account and exact locally recorded attempt, independently of redirect. The draft includes a local, idempotent grant recorder, but it is not connected to any webhook. Wire it only after canonical Stripe invoice and subscription retrieval; preserve manual entitlements where appropriate, handle duplicate/out-of-order events, failures, cancellation, expiry, and renewal. Register and verify the relevant events on the dedicated live endpoint. Never write live records from sandbox events.
3. Enforce provider reservations and settlement for paid orgs before enabling the shared server key. Ship spending caps, exact balance, cross-org scope, reservation/refund behavior and failure controls. Verify no provider call bypasses admission.
4. Run an end-to-end test of the analogous sandbox lane and a non-charging live price/owner preflight. Only then enable the interlock and configure the production-live allowlist; leave other orgs and sandbox unaffected. The owner must complete the Stripe-hosted flow themselves.
