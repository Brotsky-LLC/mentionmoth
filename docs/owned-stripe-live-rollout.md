# AEGIS live subscription pilot

This code verifies the dedicated MentionMoth **live** account and app-owned AEGIS membership. The pilot organization is found by its hardcoded slug `aegis`, and only its owner can start a checkout. This does not enable Brotsky, which uses a separate sandbox.

Live checkout is on in Production whenever `STRIPE_LIVE_SECRET_KEY` and `STRIPE_LIVE_WEBHOOK_SECRET` are set; there are no other live settings. Paying raises the organization's project plan; monthly check credits are recorded per paid invoice but provider requests do not yet spend them (`packages/mm-billing/server/paidCreditAdmission.js` stays false until reservations and settlement ship).

## Before enabling live checkout

1. The live Stripe product descriptions are aligned: Starter $39/month, 3 projects, 400 check credits; Team $99/month, 10 projects, 1,000 check credits. Versioned prices are already in the code and must stay live, USD, monthly, and untransformed. Before activation, add matching product entitlement metadata (`mm_projects`, `mm_monthly_check_credits`), not the amounts. Agency is held until its included credits are approved; add-ons are out of scope.
2. Done in code: Checkout, subscriptions and paid renewal invoices are reconciled from the canonical Stripe account (`packages/mm-billing/server/stripeLiveSubscriptions.js`), independently of redirect, including expiry, cancellation, plan changes in the portal and renewal grants. Manual plans are never lowered. Still to do in Stripe: register the events listed in the README on the dedicated live endpoint, make sure the live account's default portal configuration limits plan changes to the Starter and Team prices, and verify a delivery.
3. Enforce provider reservations and settlement for paid orgs before enabling the shared server key. Ship spending caps, exact balance, cross-org scope, reservation/refund behavior and failure controls. Verify no provider call bypasses admission.
4. Run an end-to-end test of the analogous sandbox lane and a non-charging live price/owner preflight. Only then enable the interlock and configure the production-live allowlist; leave other orgs and sandbox unaffected. The owner must complete the Stripe-hosted flow themselves.
