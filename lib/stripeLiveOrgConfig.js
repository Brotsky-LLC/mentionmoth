const liveAccount = 'acct_1UhMhOIPcJvKqBAj';
const appOrigin = 'https://app.mentionmoth.com';
const pilotSlug = 'aegis';
// Stamped on live Checkout sessions and subscriptions so webhooks can ignore other account traffic.
const checkoutMarker = 'mentionmoth-owned-live-v1';
const validOrgId = (id) => typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

// Stripe Product/Price IDs are not secrets. The operator verified these against
// the separate MentionMoth live account. Agency has no approved credit grant.
const livePlans = Object.freeze({
  starter: Object.freeze({ price: 'price_1UhYv6IPcJvKqBAjdk1eA0lV', product: 'prod_VioNivx8QPZsLP', cents: 3900, credits: 400, projects: 3 }),
  team: Object.freeze({ price: 'price_1UhYv3IPcJvKqBAjBxD8PfOW', product: 'prod_VioNngFb0WqlMY', cents: 9900, credits: 1000, projects: 10 }),
  agency: Object.freeze({ price: 'price_1UhbhZIPcJvKqBAjwHEjGvcM', product: 'prod_Vj3plFFkpS3HYw', cents: 24900, credits: null, projects: null }),
});

function liveConfiguration(env = process.env) {
  if (env.MM_STRIPE_LIVE_SUBSCRIPTIONS !== 'true' || env.VERCEL_ENV !== 'production') return null;
  const orgId = env.MM_STRIPE_LIVE_AEGIS_ORG_ID;
  const key = env.STRIPE_LIVE_SECRET_KEY;
  const secret = env.STRIPE_LIVE_WEBHOOK_SECRET;
  if (!validOrgId(orgId) || !/^(?:sk|rk)_live_[A-Za-z0-9_]{8,}$/.test(key || '') ||
      !/^whsec_[A-Za-z0-9_]{8,}$/.test(secret || '') || secret === env.STRIPE_SANDBOX_WEBHOOK_SECRET) return null;
  const portal = /^bpc_[A-Za-z0-9]+$/.test(env.STRIPE_LIVE_PORTAL_CONFIG_ID || '') ? env.STRIPE_LIVE_PORTAL_CONFIG_ID : null;
  return { orgId, key, secret, origin: appOrigin, portal };
}

// Production switch for new live Checkout sessions (status, webhooks and the billing
// portal work without it). Off unless explicitly set in the deployment.
function liveCheckoutOpen(env = process.env) {
  return env.MM_STRIPE_LIVE_CHECKOUT_OPEN === 'true';
}

function livePlanPriceMatches(plan, price) {
  const expected = Object.hasOwn(livePlans, plan) && livePlans[plan];
  const product = price?.product;
  // Enforce both the canonical price and its advertised entitlements before
  // Checkout. No string parsing or fallback to a default price from Stripe.
  return Boolean(expected && expected.credits != null && price?.id === expected.price &&
    price.active === true && price.livemode === true && price.currency === 'usd' && price.unit_amount === expected.cents &&
    price.type === 'recurring' && price.recurring?.interval === 'month' &&
    price.recurring.interval_count === 1 && price.recurring.usage_type === 'licensed' &&
    price.billing_scheme === 'per_unit' && !price.transform_quantity && !price.custom_unit_amount &&
    product?.id === expected.product && product.active === true && product.livemode === true &&
    product.metadata?.mm_projects === String(expected.projects) &&
    product.metadata?.mm_monthly_check_credits === String(expected.credits));
}
// Subscribable plans only: Agency has no approved credit grant yet.
function livePlanForPrice(priceId) {
  return Object.keys(livePlans).find((plan) => livePlans[plan].credits != null && livePlans[plan].price === priceId) || null;
}

module.exports = { checkoutMarker, liveAccount, appOrigin, pilotSlug, validOrgId, livePlans, liveConfiguration, liveCheckoutOpen, livePlanPriceMatches, livePlanForPrice };
