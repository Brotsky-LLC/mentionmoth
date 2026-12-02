const { db } = require('./host');
const { checkoutMarker, liveAccount, livePlans, livePlanForPrice, validOrgId } = require('./stripeLiveOrgConfig');

const stripeId = (v, prefix) => typeof v === 'string' && v.startsWith(prefix) && /^[a-zA-Z0-9_]+$/.test(v);
const idOf = (v) => typeof v === 'string' ? v : v?.id;
const invoiceSubscription = (invoice) => idOf(invoice?.parent?.subscription_details?.subscription ?? invoice?.subscription);

function validatePaidInvoice({ accountId, invoice, subscription, attempt, orgId }) {
  // The credit tier follows the subscription's current price, so a plan changed in the
  // billing portal renews at the new plan. The attempt only proves which checkout started it.
  const plan = livePlanForPrice(idOf(subscription?.items?.data?.[0]?.price));
  const tier = plan && livePlans[plan];
  if (accountId !== liveAccount || !validOrgId(orgId) || !validOrgId(attempt?.id) || !tier ||
      attempt.organization_id !== orgId || !Object.hasOwn(livePlans, attempt.plan)) return null;
  if (invoice?.livemode !== true || invoice.status !== 'paid' || !stripeId(invoice.id, 'in_') ||
      !['subscription_create', 'subscription_cycle'].includes(invoice.billing_reason) ||
      invoice.collection_method !== 'charge_automatically' || invoice.paid_out_of_band === true ||
      invoice.currency !== 'usd' || !Number.isSafeInteger(invoice.amount_paid) || invoice.amount_paid < tier.cents) return null;
  if (subscription?.livemode !== true || !stripeId(subscription.id, 'sub_') || invoiceSubscription(invoice) !== subscription.id ||
      !stripeId(idOf(subscription.customer), 'cus_') || idOf(invoice.customer) !== idOf(subscription.customer)) return null;
  const m = subscription.metadata;
  if (m?.mm_flow !== checkoutMarker || m.mm_owned_org !== orgId || m.mm_attempt !== attempt.id || m.mm_plan !== attempt.plan) return null;
  const item = subscription.items?.data?.[0];
  if (subscription.items?.has_more !== false || !Array.isArray(subscription.items.data) || subscription.items.data.length !== 1 ||
      item.quantity !== 1 || idOf(item.price) !== tier.price) return null;
  const line = Array.isArray(invoice.lines?.data) ? invoice.lines.data[0] : null;
  const lineSub = line?.parent?.subscription_item_details;
  const linePrice = line?.pricing?.price_details?.price ?? line?.price;
  const start = line?.period?.start, end = line?.period?.end;
  if (invoice.lines?.has_more !== false || line?.livemode !== true || invoice.lines.data.length !== 1 ||
      idOf(linePrice) !== tier.price || line.quantity !== 1 || line.amount !== tier.cents ||
      (lineSub ? line.parent.type !== 'subscription_item_details' || lineSub.proration !== false ||
        idOf(lineSub.subscription) !== subscription.id || lineSub.subscription_item !== item.id
        : line.type !== 'subscription' || line.proration !== false || idOf(line.subscription) !== subscription.id) ||
      !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 ||
      end - start < 27 * 86400 || end - start > 32 * 86400) return null;
  return { orgId, invoiceId: invoice.id, subscriptionId: subscription.id, customerId: idOf(invoice.customer),
    attemptId: attempt.id, start, end, credits: tier.credits, plan, status: typeof subscription.status === 'string' ? subscription.status : 'active' };
}

// Called by the live webhook after the invoice and subscription were retrieved
// from the canonical account and matched above. Records credits only; the project
// plan is synced separately from subscription status.
// Duplicate invoice IDs and duplicate subscription service periods are no-ops.
async function recordPaidInvoiceGrant(inputs) {
  const grant = validatePaidInvoice(inputs);
  if (!grant) return false;
  return db.tx(async () => {
    await db.prepare('SELECT id FROM owned_organizations WHERE id=? FOR NO KEY UPDATE').get(grant.orgId);
    const current = await db.prepare(`SELECT * FROM stripe_owned_live_checkout_attempts
      WHERE id=? AND organization_id=? AND state IN ('open','complete') FOR UPDATE`).get(grant.attemptId, grant.orgId);
    if (!current || !validatePaidInvoice({ ...inputs, attempt: current })) return false;
    await db.prepare(`INSERT INTO stripe_owned_live_subscriptions
      (organization_id,attempt_id,stripe_subscription_id,stripe_customer_id,plan,status) VALUES (?,?,?,?,?,?)
      ON CONFLICT DO NOTHING`).run(grant.orgId, grant.attemptId, grant.subscriptionId, grant.customerId, grant.plan, grant.status);
    const bound = await db.prepare('SELECT * FROM stripe_owned_live_subscriptions WHERE stripe_subscription_id=?').get(grant.subscriptionId);
    if (bound?.organization_id !== grant.orgId || bound.attempt_id !== grant.attemptId ||
        bound.stripe_customer_id !== grant.customerId) return false;
    const overlap = await db.prepare(`SELECT 1 FROM stripe_owned_live_invoice_grants
      WHERE organization_id=? AND period_start<? AND period_end>?`).get(grant.orgId, grant.end, grant.start);
    if (overlap) return false;
    const result = await db.prepare(`INSERT INTO stripe_owned_live_invoice_grants
      (invoice_id,organization_id,stripe_subscription_id,period_start,period_end,plan,check_credits)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`).run(grant.invoiceId, grant.orgId, grant.subscriptionId,
      grant.start, grant.end, grant.plan, grant.credits);
    if (result.changes) await db.prepare("UPDATE stripe_owned_live_checkout_attempts SET state='complete' WHERE id=?").run(grant.attemptId);
    return result.changes === 1;
  });
}
module.exports = { validatePaidInvoice, recordPaidInvoiceGrant };
